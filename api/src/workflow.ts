import { Hono } from 'hono';
import { lerParametros } from './config';
import { pendenciasDado } from './dados';
import { pendenciasIndicador } from './indicadores';
import { pendenciasPlanilha } from './planilhas';
import { pendenciasDashboard } from './dashboards';
import { pendenciasSistema } from './sistemas';
import type { AppEnv, Usuario } from './tipos';
import { filtroAuditoria, vizinhosParaSnapshot } from './vinculos';
import { ErroValidacao, auditar, conflito, corpo, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Workflow de aprovação (#26, RF-WKF-001; AV-07 Devolvido; ADR 008). Indicador, Dado e Sistema (#19).
 * Regras decididas pela responsável pelo produto (04/12/2026):
 * - Curador e Dono são os responsáveis atribuídos ao próprio item (#25); Admin também pode agir.
 * - Rascunho/Devolvido → Submetido: só o Curador do item, sem pendências (AV-08).
 *   Além das pendências do item, a submissão exige um Dono atribuído (é quem aprova).
 * - Submetido → Em revisão (opcional), Devolvido ou Aprovado: só o Dono do item.
 * - Devolver exige comentário. Quem submeteu não aprova o mesmo item (segregação de funções).
 * - Aprovar já publica: grava Aprovado e Publicado no histórico e um snapshot em `revisao` (RN-WKF-003).
 * - Toda transição vai para workflow_evento e auditoria.
 * Revisões e auditoria (#27, RN-WKF-003), decididas em 07/12/2026:
 * - Publicado não se edita direto: o Curador ou o Dono do item (ou Admin) abre nova revisão; o item volta a
 *   Rascunho com revisão N+1 e segue o fluxo. A versão N publicada fica no snapshot imutável e pode ser consultada.
 * - Revisões publicadas e histórico do fluxo: qualquer usuário autenticado.
 * - Auditoria detalhada (antes/depois): responsáveis do item, Admin e Segurança/Privacidade.
 */

const TIPOS = { indicador: 'INDICADOR', dado: 'DADO', sistema: 'SISTEMA', planilha: 'PLANILHA', dashboard: 'RELATORIO' } as const;
type Tipo = (typeof TIPOS)[keyof typeof TIPOS];
type Item = { id: string; nome: string; status: string; revisao: number; ativo: number } & Record<string, unknown>;

const PENDENCIAS: Record<Tipo, (db: D1Database, id: string) => Promise<string[]>> = {
  INDICADOR: pendenciasIndicador,
  DADO: pendenciasDado,
  SISTEMA: pendenciasSistema,
  PLANILHA: pendenciasPlanilha,
  RELATORIO: pendenciasDashboard,
};

/** Transições: ação → status de origem aceitos, papel exigido e status final. */
const ACOES = {
  submeter: { de: ['RASCUNHO', 'DEVOLVIDO'], papeis: ['CURADOR'], para: 'SUBMETIDO', auditoria: 'SUBMISSAO' },
  'iniciar-revisao': { de: ['SUBMETIDO'], papeis: ['DONO'], para: 'EM_REVISAO', auditoria: 'ALTERACAO' },
  devolver: { de: ['SUBMETIDO', 'EM_REVISAO'], papeis: ['DONO'], para: 'DEVOLVIDO', auditoria: 'DEVOLUCAO' },
  aprovar: { de: ['SUBMETIDO', 'EM_REVISAO'], papeis: ['DONO'], para: 'PUBLICADO', auditoria: 'APROVACAO' },
  'nova-revisao': { de: ['PUBLICADO'], papeis: ['CURADOR', 'DONO'], para: 'RASCUNHO', auditoria: 'ALTERACAO' },
  // Revisão periódica sem mudança (Etapa 11): o Dono confirma que o item segue válido e a próxima revisão é recalculada.
  'confirmar-revisao': { de: ['PUBLICADO'], papeis: ['DONO'], para: 'PUBLICADO', auditoria: 'ALTERACAO' },
} as const;

/** Próxima revisão: hoje + periodicidade do item (ou a padrão de Configurações). */
const PROXIMA_REVISAO =
  "date('now', CASE COALESCE(freq_recertificacao, ?) WHEN 'TRIMESTRAL' THEN '+3 months' WHEN 'SEMESTRAL' THEN '+6 months' ELSE '+12 months' END)";
type Acao = keyof typeof ACOES;

/** Fila do usuário: itens aguardando sua aprovação (Dono) ou devolvidos para ajuste (Curador). Admin vê todos. */
export async function filaDoUsuario(db: D1Database, u: Usuario, limite = 500) {
  const admin = eAdmin(u);
  const responsavel = (tipo: Tipo, papel: string) =>
    admin ? '1' : tipo === 'INDICADOR' ? perfilNaAreaSql(`'${papel}'`) : `EXISTS (SELECT 1 FROM ativo_responsavel r WHERE r.tipo_ativo = '${tipo}' AND r.ativo_id = t.id AND r.pessoa_id = ?1 AND r.papel = '${papel}')`;
  const partes = Object.values(TIPOS).map(
    (tipo) => `
    SELECT '${tipo}' AS tipo_ativo, t.id, t.nome, a.nome AS area_nome, t.status, t.atualizado_em
    FROM ${tipo.toLowerCase()} t LEFT JOIN area a ON a.id = t.area_id
    WHERE t.ativo = 1 AND (
      (t.status IN ('SUBMETIDO','EM_REVISAO') AND ${responsavel(tipo, 'DONO')})
      OR (t.status = 'DEVOLVIDO' AND ${responsavel(tipo, 'CURADOR')})
    )`,
  );
  const st = db.prepare(`${partes.join(' UNION ALL ')} ORDER BY atualizado_em LIMIT ${limite}`);
  const { results } = await (admin ? st : st.bind(u.id)).all<{ tipo_ativo: string; id: string; nome: string; area_nome: string | null; status: string }>();
  return results;
}

/**
 * Avisos do sino (Etapa 11), conforme Configurações > Notificações:
 * fila de aprovação/devolução e revisões periódicas vencidas ou a vencer em até N dias (só para o Dono e o Curador do item).
 */
export async function notificacoesDoUsuario(db: D1Database, u: Usuario) {
  const cfg = await lerParametros(db);
  const fila = cfg.notificar_fila ? (await filaDoUsuario(db, u, 50)).map((f) => ({ motivo: f.status === 'DEVOLVIDO' ? 'DEVOLVIDO' : 'APROVACAO', ...f })) : [];
  let revisoes: { motivo: string; tipo_ativo: string; id: string; nome: string; proxima_revisao: string }[] = [];
  if (cfg.notificar_revisao) {
    const partes = Object.values(TIPOS).map(
      (tipo) => `
      SELECT CASE WHEN t.proxima_revisao < date('now') THEN 'REVISAO_VENCIDA' ELSE 'REVISAO_A_VENCER' END AS motivo,
             '${tipo}' AS tipo_ativo, t.id, t.nome, t.proxima_revisao
      FROM ${tipo.toLowerCase()} t
      WHERE t.ativo = 1 AND t.status = 'PUBLICADO' AND t.proxima_revisao IS NOT NULL AND t.proxima_revisao <= date('now', ?2)
        AND ${tipo === 'INDICADOR' ? perfilNaAreaSql("'DONO','CURADOR'") : `EXISTS (SELECT 1 FROM ativo_responsavel r WHERE r.tipo_ativo = '${tipo}' AND r.ativo_id = t.id AND r.pessoa_id = ?1 AND r.papel IN ('DONO','CURADOR'))`}`,
    );
    revisoes = (
      await db
        .prepare(`${partes.join(' UNION ALL ')} ORDER BY proxima_revisao LIMIT 50`)
        .bind(u.id, `+${cfg.lembrete_dias} days`)
        .all<(typeof revisoes)[number]>()
    ).results;
  }
  return { total: fila.length + revisoes.length, lembrete_dias: cfg.lembrete_dias, itens: [...revisoes, ...fila] };
}

const eAdmin = (u: Usuario) => u.perfis.some((p) => p.perfil === 'ADMIN');

function lerTipo(v: string): Tipo {
  const t = TIPOS[v as keyof typeof TIPOS];
  if (!t) throw naoEncontrado();
  return t;
}

/**
 * Informação (desde 14/12/2026) não tem responsáveis próprios: o papel vem do perfil da pessoa na área da informação
 * (Dono aprova, Curador submete e recebe devolvidas). Perfil sem área vale para todas. `t` é a informação; ?1 a pessoa.
 */
const perfilNaAreaSql = (perfis: string) =>
  `EXISTS (SELECT 1 FROM pessoa_perfil pp WHERE pp.pessoa_id = ?1 AND pp.perfil IN (${perfis}) AND (pp.area_id IS NULL OR pp.area_id = t.area_id))`;

/** A pessoa tem algum dos papéis no item (sem lista: qualquer papel). Na informação, pelo perfil na área. */
async function temPapel(db: D1Database, tipo: Tipo, id: string, pessoaId: string, papeis: readonly string[] = []) {
  if (tipo === 'INDICADOR') {
    const lista = papeis.length ? papeis : ['DONO', 'CURADOR'];
    return Boolean(
      await db
        .prepare(
          `SELECT 1 FROM indicador t JOIN pessoa_perfil pp ON pp.pessoa_id = ? AND pp.perfil IN (${lista.map(() => '?').join(', ')}) AND (pp.area_id IS NULL OR pp.area_id = t.area_id) WHERE t.id = ?`,
        )
        .bind(pessoaId, ...lista, id)
        .first(),
    );
  }
  const filtro = papeis.length ? ` AND papel IN (${papeis.map(() => '?').join(', ')})` : '';
  return Boolean(
    await db
      .prepare(`SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND pessoa_id = ?${filtro}`)
      .bind(tipo, id, pessoaId, ...papeis)
      .first(),
  );
}

async function exigirItem(db: D1Database, tipo: Tipo, id: string) {
  if (!(await db.prepare(`SELECT 1 FROM ${tipo.toLowerCase()} WHERE id = ?`).bind(id).first())) throw naoEncontrado();
}

/** Campos técnicos que não interessam na leitura da auditoria. */
const TECNICOS = new Set(['atualizado_em', 'atualizado_por', 'criado_em', 'criado_por']);

/** Lista de mudanças campo a campo; inclusão/exclusão listam os valores gravados/removidos. */
export function mudancas(antes: unknown, depois: unknown) {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
  const a = obj(antes);
  const d = obj(depois);
  return [...new Set([...Object.keys(a), ...Object.keys(d)])]
    .filter((k) => !TECNICOS.has(k) && JSON.stringify(a[k] ?? null) !== JSON.stringify(d[k] ?? null))
    .map((campo) => ({ campo, antes: a[campo] ?? null, depois: d[campo] ?? null }));
}

/** Snapshot do item publicado com seus vínculos (RN-WKF-003). */
async function snapshot(db: D1Database, tipo: Tipo, item: Item) {
  const todos = (sql: string) => db.prepare(sql).bind(item.id).all().then((r) => r.results);
  const responsaveis = await db
    .prepare('SELECT pessoa_id, equipe_id, papel FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? ORDER BY papel, pessoa_id, equipe_id')
    .bind(tipo, item.id)
    .all()
    .then((r) => r.results);
  const extra =
    tipo === 'INDICADOR'
      ? {
          dados: await todos('SELECT dado_id FROM indicador_dado WHERE indicador_id = ? ORDER BY dado_id'),
          consumidores: await todos('SELECT area_id, equipe_id, tipo_consumo, frequencia, finalidade, forma_consumo FROM indicador_consumidor WHERE indicador_id = ? ORDER BY area_id, equipe_id'),
        }
      : tipo === 'DADO'
        ? {
            indicadores: await todos('SELECT indicador_id FROM indicador_dado WHERE dado_id = ? ORDER BY indicador_id'),
            sistemas: await todos('SELECT sistema_id, papel, fonte_oficial FROM dado_sistema WHERE dado_id = ? ORDER BY sistema_id, papel'),
          }
        : tipo === 'SISTEMA'
          ? { dados: await todos('SELECT dado_id, papel, fonte_oficial FROM dado_sistema WHERE sistema_id = ? ORDER BY dado_id, papel') }
          : {};
  // Vínculos simples com planilhas (#23): na planilha, dados/indicadores/sistemas; nos demais, planilhas.
  const simples = await vizinhosParaSnapshot(db, tipo, item.id);
  return { item: { ...item, status: 'PUBLICADO' }, responsaveis, ...extra, ...simples };
}

export function rotasWorkflow() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  // Fila do usuário: itens aguardando sua aprovação (Dono) ou devolvidos para ajuste (Curador). Admin vê todos.
  r.get('/fila', async (c) => c.json(await filaDoUsuario(c.env.DB, c.get('usuario'))));
  r.get('/notificacoes', async (c) => c.json(await notificacoesDoUsuario(c.env.DB, c.get('usuario'))));

  r.get('/:tipo/:id/historico', async (c) => {
    const db = c.env.DB;
    const tipo = lerTipo(c.req.param('tipo'));
    await exigirItem(db, tipo, c.req.param('id'));
    const { results } = await db
      .prepare(
        `SELECT w.revisao, w.de_status, w.para_status, w.comentario, w.em, p.nome AS pessoa_nome
         FROM workflow_evento w JOIN pessoa p ON p.id = w.pessoa_id WHERE w.tipo_ativo = ? AND w.ativo_id = ? ORDER BY w.em, w.rowid`,
      )
      .bind(tipo, c.req.param('id'))
      .all();
    return c.json(results);
  });

  // Versões publicadas (snapshots imutáveis), da mais recente para a mais antiga.
  r.get('/:tipo/:id/revisoes', async (c) => {
    const db = c.env.DB;
    const tipo = lerTipo(c.req.param('tipo'));
    await exigirItem(db, tipo, c.req.param('id'));
    const { results } = await db
      .prepare(
        `SELECT r.numero, r.criado_em, p.nome AS pessoa_nome
         FROM revisao r LEFT JOIN pessoa p ON p.id = r.criado_por WHERE r.tipo_ativo = ? AND r.ativo_id = ? ORDER BY r.numero DESC`,
      )
      .bind(tipo, c.req.param('id'))
      .all();
    return c.json(results);
  });

  r.get('/:tipo/:id/revisoes/:numero', async (c) => {
    const db = c.env.DB;
    const tipo = lerTipo(c.req.param('tipo'));
    const rev = await db
      .prepare(
        `SELECT r.numero, r.criado_em, p.nome AS pessoa_nome, r.snapshot
         FROM revisao r LEFT JOIN pessoa p ON p.id = r.criado_por WHERE r.tipo_ativo = ? AND r.ativo_id = ? AND r.numero = ?`,
      )
      .bind(tipo, c.req.param('id'), Number(c.req.param('numero')))
      .first<{ snapshot: string }>();
    if (!rev) throw naoEncontrado();
    return c.json({ ...rev, snapshot: JSON.parse(rev.snapshot) });
  });

  // Auditoria do item e dos seus vínculos (responsáveis, dados, consumidores), mais recente primeiro.
  r.get('/:tipo/:id/auditoria', async (c) => {
    const db = c.env.DB;
    const u = c.get('usuario');
    const tipo = lerTipo(c.req.param('tipo'));
    const id = c.req.param('id');
    await exigirItem(db, tipo, id);
    const pode = u.perfis.some((p) => p.perfil === 'ADMIN' || p.perfil === 'SEGURANCA_PRIVACIDADE') || (await temPapel(db, tipo, id, u.id));
    if (!pode) throw negado();
    // Vínculo indicador↔dado é auditado no indicador e dado↔sistema no dado; o outro lado é achado pelo id gravado.
    const VINCULOS: Record<Tipo, string> = {
      INDICADOR: "OR (a.tipo_ativo IN ('INDICADOR_DADO', 'INDICADOR_CONSUMIDOR') AND a.ativo_id = ?2)",
      DADO: "OR (a.tipo_ativo = 'DADO_SISTEMA' AND a.ativo_id = ?2) OR (a.tipo_ativo = 'INDICADOR_DADO' AND json_extract(COALESCE(a.depois, a.antes), '$.dado_id') = ?2)",
      SISTEMA:
        "OR (a.tipo_ativo = 'SISTEMA_MODULO' AND a.ativo_id = ?2) OR (a.tipo_ativo = 'DADO_SISTEMA' AND json_extract(COALESCE(a.depois, a.antes), '$.sistema_id') = ?2)",
      PLANILHA: '',
      RELATORIO: '',
    };
    const vinculos = `${VINCULOS[tipo]} ${filtroAuditoria(tipo)}`;
    const { results } = await db
      .prepare(
        `SELECT a.em, a.acao, a.tipo_ativo AS objeto, p.nome AS pessoa_nome, a.antes, a.depois
         FROM auditoria a LEFT JOIN pessoa p ON p.id = a.pessoa_id
         WHERE (a.tipo_ativo = ?1 AND a.ativo_id = ?2) ${vinculos}
         ORDER BY a.em DESC, a.rowid DESC LIMIT 500`,
      )
      .bind(tipo, id)
      .all<{ antes: string | null; depois: string | null }>();
    const ler = (v: string | null) => (v ? JSON.parse(v) : null);
    return c.json(results.map(({ antes, depois, ...a }) => ({ ...a, mudancas: mudancas(ler(antes), ler(depois)) })));
  });

  r.post('/:tipo/:id/:acao', async (c) => {
    const db = c.env.DB;
    const u = c.get('usuario');
    const tipo = lerTipo(c.req.param('tipo'));
    const acao = c.req.param('acao') as Acao;
    const regra = Object.hasOwn(ACOES, acao) ? ACOES[acao] : undefined;
    if (!regra) throw naoEncontrado();
    const tabela = tipo.toLowerCase();
    const item = await db.prepare(`SELECT * FROM ${tabela} WHERE id = ?`).bind(c.req.param('id')).first<Item>();
    if (!item) throw naoEncontrado();
    if (!item.ativo) throw conflito('ativo_inativo');
    if (!eAdmin(u) && !(await temPapel(db, tipo, item.id, u.id, regra.papeis))) throw negado();
    if (!(regra.de as readonly string[]).includes(item.status)) throw conflito('transicao_invalida');

    const b = c.req.header('content-type')?.includes('json') ? await corpo(c.req.raw).catch(() => ({})) : {};
    const comentario = texto((b as Record<string, unknown>).comentario, 'comentario', { obrigatorio: acao === 'devolver', max: 2000 });

    if (acao === 'submeter') {
      const pendencias = await PENDENCIAS[tipo](db, item.id);
      // Quem aprova é o Dono do item: sem Dono, ninguém aprova. Na informação, o Dono da área (pendência dono_area).
      if (tipo !== 'INDICADOR' && !pendencias.includes('dono') && !(await db.prepare("SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND papel = 'DONO'").bind(tipo, item.id).first()))
        pendencias.push('dono');
      if (pendencias.length) return c.json({ erro: 'pendencias_na_submissao', pendencias }, 409);
    }
    if (acao === 'aprovar') {
      const sub = await db
        .prepare("SELECT pessoa_id FROM workflow_evento WHERE tipo_ativo = ? AND ativo_id = ? AND para_status = 'SUBMETIDO' ORDER BY em DESC, rowid DESC LIMIT 1")
        .bind(tipo, item.id)
        .first<{ pessoa_id: string }>();
      if (sub?.pessoa_id === u.id) throw new ErroValidacao(403, 'quem_submeteu_nao_aprova');
    }

    const evento = (de: string, para: string, coment: string | null) =>
      db
        .prepare('INSERT INTO workflow_evento (id, tipo_ativo, ativo_id, revisao, de_status, para_status, pessoa_id, comentario) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), tipo, item.id, item.revisao, de, para, u.id, coment);
    const ops: D1PreparedStatement[] = [];
    if (acao === 'nova-revisao') {
      // Versão N fica no snapshot; o item passa a ser o rascunho da revisão N+1.
      const nova = item.revisao + 1;
      await db.batch([
        db
          .prepare('INSERT INTO workflow_evento (id, tipo_ativo, ativo_id, revisao, de_status, para_status, pessoa_id, comentario) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), tipo, item.id, nova, 'PUBLICADO', 'RASCUNHO', u.id, comentario),
        db
          .prepare(
            `UPDATE ${tabela} SET status = 'RASCUNHO', revisao = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ? AND status = 'PUBLICADO'`,
          )
          .bind(nova, u.id, item.id),
        auditar(db, u.id, 'ALTERACAO', tipo, item.id, { status: 'PUBLICADO', revisao: item.revisao }, { status: 'RASCUNHO', revisao: nova, comentario }),
      ]);
      return c.json({ id: item.id, tipo_ativo: tipo, status: 'RASCUNHO', revisao: nova });
    }
    const padrao = (await lerParametros(db)).revisao_padrao;
    if (acao === 'confirmar-revisao') {
      await db.batch([
        evento('PUBLICADO', 'PUBLICADO', comentario ?? 'Revisão periódica confirmada sem alterações.'),
        db
          .prepare(
            `UPDATE ${tabela} SET ultima_revisao = strftime('%Y-%m-%dT%H:%M:%fZ','now'), proxima_revisao = ${PROXIMA_REVISAO}, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          )
          .bind(padrao, u.id, item.id),
        db
          .prepare(
            `INSERT INTO recertificacao (id, tipo_ativo, ativo_id, realizada_em, proxima_em, responsavel_id, resultado)
             SELECT ?, ?, id, strftime('%Y-%m-%dT%H:%M:%fZ','now'), ${PROXIMA_REVISAO}, ?, 'CONFIRMADO' FROM ${tabela} WHERE id = ?`,
          )
          .bind(crypto.randomUUID(), tipo, padrao, u.id, item.id),
        auditar(db, u.id, 'ALTERACAO', tipo, item.id, { proxima_revisao: item.proxima_revisao ?? null }, { revisao_confirmada: true, comentario }),
      ]);
      const novo = await db.prepare(`SELECT proxima_revisao FROM ${tabela} WHERE id = ?`).bind(item.id).first<{ proxima_revisao: string }>();
      return c.json({ id: item.id, tipo_ativo: tipo, status: 'PUBLICADO', revisao: item.revisao, proxima_revisao: novo?.proxima_revisao ?? null });
    }
    if (acao === 'aprovar') {
      ops.push(
        evento(item.status, 'APROVADO', comentario),
        evento('APROVADO', 'PUBLICADO', null),
        db
          .prepare('INSERT INTO revisao (id, tipo_ativo, ativo_id, numero, snapshot, criado_por) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(crypto.randomUUID(), tipo, item.id, item.revisao, JSON.stringify(await snapshot(db, tipo, item)), u.id),
        db
          .prepare(
            `UPDATE ${tabela} SET status = 'PUBLICADO', ultima_revisao = strftime('%Y-%m-%dT%H:%M:%fZ','now'), proxima_revisao = ${PROXIMA_REVISAO}, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
          )
          .bind(padrao, u.id, item.id),
        auditar(db, u.id, 'APROVACAO', tipo, item.id, { status: item.status }, { status: 'APROVADO', comentario }),
        auditar(db, u.id, 'PUBLICACAO', tipo, item.id, { status: 'APROVADO' }, { status: 'PUBLICADO', revisao: item.revisao }),
      );
    } else {
      ops.push(
        evento(item.status, regra.para, comentario),
        db
          .prepare(`UPDATE ${tabela} SET status = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
          .bind(regra.para, u.id, item.id),
        auditar(db, u.id, regra.auditoria, tipo, item.id, { status: item.status }, { status: regra.para, comentario }),
      );
    }
    await db.batch(ops);
    return c.json({ id: item.id, tipo_ativo: tipo, status: regra.para, revisao: item.revisao });
  });

  return r;
}
