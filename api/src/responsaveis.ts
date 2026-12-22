import { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Perfil, Usuario } from './tipos';
import { auditar, conflito, corpo, invalido, naoEncontrado, negado, texto, tratarErro } from './validacao';
import { GRUPOS, grupoStatus } from './visao-geral';

/**
 * Responsáveis por ativo (#25). Regras decididas pela responsável pelo produto (03/12/2026):
 * - Atribui/remove quem pode editar o ativo: Curador, Dono ou Entrevistador da área do ativo (ou global) e Admin.
 * - Um único Dono por ativo; Curadores e Técnicos sem limite.
 * - Dono e Curador precisam estar ativos e ter o perfil correspondente na área do ativo (ou global);
 *   Técnico: qualquer pessoa ativa.
 * - Pode trocar em qualquer situação do ativo (inclusive em fluxo ou publicado); toda troca vai para a auditoria.
 * Consulta (por ativo, por pessoa, ativos sem Dono): qualquer usuário autenticado.
 * Etapa 9 (08/12/2026): papel ATUALIZACAO ("Atualização do dado"), só em dados; responsável pode ser uma
 * equipe (equipe_id) nos papéis Técnico e Atualização; Dono e Curador continuam sendo pessoas.
 */

export const PAPEIS = ['DONO', 'CURADOR', 'TECNICO', 'ATUALIZACAO'] as const;
type Papel = (typeof PAPEIS)[number];
/** Papéis que uma equipe pode ocupar. */
const PAPEIS_EQUIPE: readonly Papel[] = ['TECNICO', 'ATUALIZACAO'];
/** Papéis restritos a um tipo de ativo. */
const SO_NO_TIPO: Partial<Record<Papel, string>> = { ATUALIZACAO: 'DADO' };
const ORDEM_PAPEL = "CASE r.papel WHEN 'DONO' THEN 1 WHEN 'CURADOR' THEN 2 WHEN 'TECNICO' THEN 3 ELSE 4 END";
/** Perfil exigido de quem recebe o papel (Técnico não exige perfil). */
const PERFIL_DO_PAPEL: Partial<Record<Papel, Perfil>> = { DONO: 'DONO', CURADOR: 'CURADOR' };
/** No dado, Dono e Curador vêm da lista de Responsáveis (Cadastros auxiliares): qualquer pessoa ativa, sem exigir perfil. */
const perfilExigido = (papel: Papel, tipo: string) => (tipo === 'DADO' ? undefined : PERFIL_DO_PAPEL[papel]);

/** Tipo de ativo → tabela (Relatório = módulo Dashboard). */
const TABELA: Record<string, string> = {
  INDICADOR: 'indicador',
  DADO: 'dado',
  SISTEMA: 'sistema',
  RELATORIO: 'relatorio',
  PLANILHA: 'planilha',
};
type Ativo = { id: string; nome: string; area_id: string | null; ativo: number };

function lerTipo(v: unknown): string {
  const tipo = texto(v, 'tipo_ativo', { obrigatorio: true, max: 20 }) as string;
  if (!Object.hasOwn(TABELA, tipo)) throw invalido('tipo_ativo_invalido');
  return tipo;
}

async function buscarAtivo(db: D1Database, tipo: string, id: string): Promise<Ativo> {
  const a = await db.prepare(`SELECT id, nome, area_id, ativo FROM ${TABELA[tipo]} WHERE id = ?`).bind(id).first<Ativo>();
  if (!a) throw naoEncontrado();
  return a;
}

const podeAtribuir = (u: Usuario, a: Ativo) => temPerfil(u, PERFIS_ESCRITA, a.area_id);

/** Pessoa ativa e, para Dono/Curador, com o perfil na área do ativo ou global. */
export async function elegivel(db: D1Database, pessoaId: string, papel: Papel, areaId: string | null, tipo = ''): Promise<boolean> {
  const perfil = perfilExigido(papel, tipo);
  const sql = perfil
    ? 'SELECT 1 FROM pessoa p JOIN pessoa_perfil pp ON pp.pessoa_id = p.id WHERE p.id = ? AND p.ativo = 1 AND pp.perfil = ? AND (pp.area_id IS NULL OR pp.area_id = ?)'
    : 'SELECT 1 FROM pessoa WHERE id = ? AND ativo = 1';
  const st = perfil ? db.prepare(sql).bind(pessoaId, perfil, areaId) : db.prepare(sql).bind(pessoaId);
  return Boolean(await st.first());
}

type Responsavel = { pessoa_id: string | null; equipe_id: string | null; nome: string; papel: string };

const listarDoAtivo = (db: D1Database, tipo: string, id: string) =>
  db
    .prepare(
      `SELECT r.pessoa_id, r.equipe_id, COALESCE(p.nome, e.nome) AS nome, p.cargo, r.papel,
         CASE WHEN r.equipe_id IS NULL THEN 'PESSOA' ELSE 'EQUIPE' END AS responsavel_tipo
       FROM ativo_responsavel r LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN equipe e ON e.id = r.equipe_id
       WHERE r.tipo_ativo = ? AND r.ativo_id = ?
       ORDER BY ${ORDEM_PAPEL}, COALESCE(p.nome, e.nome) COLLATE NOCASE`,
    )
    .bind(tipo, id)
    .all<Responsavel>()
    .then((r) => r.results);

/** Lê { tipo_ativo, ativo_id, pessoa_id | equipe_id, papel } e confere permissão sobre o ativo. */
async function lerVinculo(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
  const tipo = lerTipo(b.tipo_ativo);
  // Desde 14/12/2026 a informação não tem responsáveis próprios (aprova o Dono da área; responsável fica no dado).
  if (tipo === 'INDICADOR') throw invalido('informacao_sem_responsaveis');
  const ativo = await buscarAtivo(db, tipo, texto(b.ativo_id, 'ativo_id', { obrigatorio: true, max: 64 }) as string);
  const pessoaId = texto(b.pessoa_id, 'pessoa_id', { max: 64 });
  const equipeId = texto(b.equipe_id, 'equipe_id', { max: 64 });
  if (!pessoaId === !equipeId) throw invalido('responsavel_obrigatorio'); // exatamente um dos dois
  const papel = texto(b.papel, 'papel', { obrigatorio: true, max: 20 }) as Papel;
  if (!PAPEIS.includes(papel)) throw invalido('papel_invalido');
  if (SO_NO_TIPO[papel] && SO_NO_TIPO[papel] !== tipo) throw invalido('papel_invalido_para_tipo');
  if (equipeId && !PAPEIS_EQUIPE.includes(papel)) throw invalido('equipe_nao_permitida');
  if (!podeAtribuir(usuario, ativo)) throw negado();
  return { tipo, ativo, pessoaId, equipeId, papel };
}

/** Mesmo responsável (pessoa ou equipe) e papel. */
const mesmo = (x: Responsavel, pessoaId: string | null, equipeId: string | null, papel: string) =>
  x.papel === papel && (pessoaId ? x.pessoa_id === pessoaId : x.equipe_id === equipeId);
const ONDE_RESPONSAVEL = 'tipo_ativo = ? AND ativo_id = ? AND papel = ? AND (pessoa_id = ? OR equipe_id = ?)';

export function rotasResponsaveis() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  // Responsáveis de um ativo.
  r.get('/', async (c) => {
    const tipo = lerTipo(c.req.query('tipo_ativo'));
    const ativo = await buscarAtivo(c.env.DB, tipo, c.req.query('ativo_id') ?? '');
    return c.json(await listarDoAtivo(c.env.DB, tipo, ativo.id));
  });

  // Pessoas que podem receber o papel no ativo (só nome, cargo e área: sem e-mail).
  r.get('/candidatos', async (c) => {
    const db = c.env.DB;
    const tipo = lerTipo(c.req.query('tipo_ativo'));
    // Dado ainda sem cadastro (formulário Novo dado): não há id do ativo, e para o dado nenhum perfil é exigido.
    const ativo = tipo === 'DADO' && !c.req.query('ativo_id') ? { area_id: null } : await buscarAtivo(db, tipo, c.req.query('ativo_id') ?? '');
    const papel = c.req.query('papel') as Papel;
    if (!PAPEIS.includes(papel)) throw invalido('papel_invalido');
    const perfil = perfilExigido(papel, tipo);
    const base = 'SELECT DISTINCT p.id, p.nome, p.cargo, a.nome AS area_nome FROM pessoa p LEFT JOIN area a ON a.id = p.area_id';
    const st = perfil
      ? db
          .prepare(
            `${base} JOIN pessoa_perfil pp ON pp.pessoa_id = p.id WHERE p.ativo = 1 AND pp.perfil = ? AND (pp.area_id IS NULL OR pp.area_id = ?) ORDER BY p.nome COLLATE NOCASE`,
          )
          .bind(perfil, ativo.area_id)
      : db.prepare(`${base} WHERE p.ativo = 1 ORDER BY p.nome COLLATE NOCASE LIMIT 500`);
    return c.json((await st.all()).results);
  });

  // Pessoas ativas que têm algum ativo sob responsabilidade (para a visão por pessoa).
  r.get('/pessoas', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.id, p.nome, p.cargo, a.nome AS area_nome, COUNT(*) AS total FROM ativo_responsavel r
       JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN area a ON a.id = p.area_id
       GROUP BY p.id ORDER BY p.nome COLLATE NOCASE`,
    ).all();
    return c.json(results);
  });

  // Visão por pessoa: ativos (ativos) em que ela é Dono, Curador ou Técnico.
  r.get('/pessoa/:id', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT r.tipo_ativo, r.ativo_id, n.nome, n.area_id, a.nome AS area_nome, n.status, r.papel
       FROM ativo_responsavel r JOIN vw_grafo_nos n ON n.tipo = r.tipo_ativo AND n.id = r.ativo_id
       LEFT JOIN area a ON a.id = n.area_id
       WHERE r.pessoa_id = ?
       ORDER BY r.tipo_ativo, n.nome COLLATE NOCASE`,
    )
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  // Vínculos responsável ↔ item para a tela Responsáveis (Etapa 9). Só itens ativos.
  // Filtros: q (nome da pessoa ou equipe), area_id (do item), papel, responsavel_tipo (PESSOA/EQUIPE), tipo_ativo, status (agrupado).
  r.get('/vinculos', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("COALESCE(p.nome, e.nome) LIKE '%' || ? || '%'");
      params.push(q);
    }
    const area = c.req.query('area_id');
    if (area) {
      filtros.push('n.area_id = ?');
      params.push(area);
    }
    const papel = c.req.query('papel');
    if (papel) {
      if (!(PAPEIS as readonly string[]).includes(papel)) throw invalido('papel_invalido');
      filtros.push('r.papel = ?');
      params.push(papel);
    }
    const quem = c.req.query('responsavel_tipo');
    if (quem) {
      if (quem !== 'PESSOA' && quem !== 'EQUIPE') throw invalido('responsavel_tipo_invalido');
      filtros.push(quem === 'PESSOA' ? 'r.pessoa_id IS NOT NULL' : 'r.equipe_id IS NOT NULL');
    }
    const tipo = c.req.query('tipo_ativo');
    if (tipo) {
      filtros.push('r.tipo_ativo = ?');
      params.push(lerTipo(tipo));
    }
    const status = c.req.query('status');
    if (status) {
      if (!(GRUPOS as readonly string[]).includes(status)) throw invalido('status_invalido');
      filtros.push(`(${grupoStatus('n.status')}) = ?`);
      params.push(status);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT CASE WHEN r.equipe_id IS NULL THEN 'PESSOA' ELSE 'EQUIPE' END AS responsavel_tipo,
         COALESCE(r.pessoa_id, r.equipe_id) AS responsavel_id, COALESCE(p.nome, e.nome) AS responsavel_nome,
         COALESCE(ap.nome, ae.nome) AS responsavel_area_nome, e.tipo AS equipe_tipo, r.papel,
         r.tipo_ativo, r.ativo_id, n.nome AS item_nome, n.area_id AS item_area_id, an.nome AS item_area_nome, n.status, (${grupoStatus('n.status')}) AS status_grupo
       FROM ativo_responsavel r JOIN vw_grafo_nos_p1 n ON n.tipo = r.tipo_ativo AND n.id = r.ativo_id
       LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN area ap ON ap.id = p.area_id
       LEFT JOIN equipe e ON e.id = r.equipe_id LEFT JOIN area ae ON ae.id = e.area_id
       LEFT JOIN area an ON an.id = n.area_id
       ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''}
       ORDER BY COALESCE(p.nome, e.nome) COLLATE NOCASE, ${ORDEM_PAPEL}, n.nome COLLATE NOCASE LIMIT 2000`,
    )
      .bind(...params)
      .all();
    return c.json(results);
  });

  // Ativos ativos sem Dono (filtros opcionais: tipo_ativo, area_id).
  r.get('/sem-dono', async (c) => {
    // Informação não tem Dono próprio (aprova o Dono da área): fica fora desta lista.
    const filtros = ["n.tipo NOT IN ('AREA','PESSOA','EQUIPE','INDICADOR')"];
    const params: unknown[] = [];
    const tipo = c.req.query('tipo_ativo');
    if (tipo) {
      filtros.push('n.tipo = ?');
      params.push(lerTipo(tipo));
    }
    const area = c.req.query('area_id');
    if (area) {
      filtros.push('n.area_id = ?');
      params.push(area);
    }
    const { results } = await c.env.DB.prepare(
      `SELECT n.tipo AS tipo_ativo, n.id AS ativo_id, n.nome, n.area_id, a.nome AS area_nome, n.status FROM vw_grafo_nos n
       LEFT JOIN area a ON a.id = n.area_id
       WHERE ${filtros.join(' AND ')}
         AND NOT EXISTS (SELECT 1 FROM ativo_responsavel r WHERE r.tipo_ativo = n.tipo AND r.ativo_id = n.id AND r.papel = 'DONO')
       ORDER BY n.tipo, n.nome COLLATE NOCASE LIMIT 1000`,
    )
      .bind(...params)
      .all();
    return c.json(results);
  });

  // Atribui. Dono já existente só é trocado com { substituir: true }.
  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const b = await corpo(c.req.raw);
    const { tipo, ativo, pessoaId, equipeId, papel } = await lerVinculo(db, usuario, b);
    if (!ativo.ativo) throw conflito('ativo_inativo');
    if (pessoaId && !(await elegivel(db, pessoaId, papel, ativo.area_id, tipo))) throw invalido('pessoa_inelegivel');
    if (equipeId && !(await db.prepare('SELECT ativo FROM equipe WHERE id = ?').bind(equipeId).first<{ ativo: number }>())?.ativo)
      throw invalido('equipe_invalida');
    const antes = await listarDoAtivo(db, tipo, ativo.id);
    if (antes.some((x) => mesmo(x, pessoaId, equipeId, papel))) throw conflito('responsavel_ja_atribuido');
    const donoAtual = antes.find((x) => x.papel === 'DONO');
    if (papel === 'DONO' && donoAtual && b.substituir !== true) throw conflito('ativo_ja_tem_dono');
    const ops: D1PreparedStatement[] = [];
    if (papel === 'DONO' && donoAtual)
      ops.push(db.prepare("DELETE FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND papel = 'DONO'").bind(tipo, ativo.id));
    ops.push(
      db
        .prepare('INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, equipe_id, papel) VALUES (?, ?, ?, ?, ?)')
        .bind(tipo, ativo.id, pessoaId, equipeId, papel),
      auditar(db, usuario.id, donoAtual && papel === 'DONO' ? 'ALTERACAO' : 'INCLUSAO', tipo, ativo.id, { responsaveis: antes }, {
        responsavel: equipeId ? { equipe_id: equipeId, papel } : { pessoa_id: pessoaId, papel },
        ...(papel === 'DONO' && donoAtual ? { dono_substituido: donoAtual.pessoa_id } : {}),
      }),
    );
    await db.batch(ops);
    return c.json(await listarDoAtivo(db, tipo, ativo.id), 201);
  });

  // Remove (corpo igual ao da atribuição).
  r.delete('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const { tipo, ativo, pessoaId, equipeId, papel } = await lerVinculo(db, usuario, await corpo(c.req.raw));
    const antes = await listarDoAtivo(db, tipo, ativo.id);
    if (!antes.some((x) => mesmo(x, pessoaId, equipeId, papel))) throw naoEncontrado();
    await db.batch([
      db.prepare(`DELETE FROM ativo_responsavel WHERE ${ONDE_RESPONSAVEL}`).bind(tipo, ativo.id, papel, pessoaId, equipeId),
      auditar(db, usuario.id, 'EXCLUSAO', tipo, ativo.id, { responsaveis: antes }, { removido: equipeId ? { equipe_id: equipeId, papel } : { pessoa_id: pessoaId, papel } }),
    ]);
    return c.json(await listarDoAtivo(db, tipo, ativo.id));
  });

  return r;
}
