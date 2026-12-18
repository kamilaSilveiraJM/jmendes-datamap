import { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Usuario } from './tipos';
import { filtroAuditoria } from './vinculos';
import { auditar, conflito, naoEncontrado, negado, tratarErro } from './validacao';

/**
 * ATENÇÃO (18/12/2026): o fluxo de aprovação (rascunho → submetido → aprovado) e a revisão periódica foram retirados. Todo registro nasce Ativo e
 * quem edita pode Inativar/Reativar (rotas `inativar` e `reativar`). Restam o histórico e a auditoria; a recertificação passou a ser um relatório em Configurações (recertificacao.ts).
 * Histórico da regra anterior (#26, RF-WKF-001; ADR 008), mantido abaixo só como referência dos eventos já gravados:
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

function lerTipo(v: string): Tipo {
  const t = TIPOS[v as keyof typeof TIPOS];
  if (!t) throw naoEncontrado();
  return t;
}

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

export function rotasWorkflow() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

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

  // Status do registro: Ativo ou Inativo. Quem pode editar o registro (perfil de escrita na área, ou Admin) inativa e reativa.
  for (const [rota, ativo] of [['inativar', 0], ['reativar', 1]] as const) {
    r.post(`/:tipo/:id/${rota}`, async (c) => {
      const db = c.env.DB;
      const u = c.get('usuario');
      const tipo = lerTipo(c.req.param('tipo'));
      const tabela = tipo.toLowerCase();
      const item = await db.prepare(`SELECT id, area_id, ativo FROM ${tabela} WHERE id = ?`).bind(c.req.param('id')).first<{ id: string; area_id: string; ativo: number }>();
      if (!item) throw naoEncontrado();
      if (!temPerfil(u, PERFIS_ESCRITA, item.area_id)) throw negado();
      if (item.ativo === ativo) throw conflito(ativo ? 'ja_ativo' : 'ja_inativo');
      await db.batch([
        db.prepare(`UPDATE ${tabela} SET ativo = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).bind(ativo, u.id, item.id),
        auditar(db, u.id, ativo ? 'ALTERACAO' : 'EXCLUSAO', tipo, item.id, { ativo: item.ativo }, { ativo }),
      ]);
      return c.json({ id: item.id, tipo_ativo: tipo, ativo });
    });
  }

  return r;
}
