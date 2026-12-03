import { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Perfil, Usuario } from './tipos';
import { auditar, conflito, corpo, invalido, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Responsáveis por ativo (#25). Regras decididas pela responsável pelo produto (03/12/2026):
 * - Atribui/remove quem pode editar o ativo: Curador, Dono ou Entrevistador da área do ativo (ou global) e Admin.
 * - Um único Dono por ativo; Curadores e Técnicos sem limite.
 * - Dono e Curador precisam estar ativos e ter o perfil correspondente na área do ativo (ou global);
 *   Técnico: qualquer pessoa ativa.
 * - Pode trocar em qualquer situação do ativo (inclusive em fluxo ou publicado); toda troca vai para a auditoria.
 * Consulta (por ativo, por pessoa, ativos sem Dono): qualquer usuário autenticado.
 */

export const PAPEIS = ['DONO', 'CURADOR', 'TECNICO'] as const;
type Papel = (typeof PAPEIS)[number];
/** Perfil exigido de quem recebe o papel (Técnico não exige perfil). */
const PERFIL_DO_PAPEL: Partial<Record<Papel, Perfil>> = { DONO: 'DONO', CURADOR: 'CURADOR' };

/** Tipo de ativo → tabela. Integração não tem área própria (só Admin ou perfil global escrevem). */
const TABELA: Record<string, string> = {
  INDICADOR: 'indicador',
  DADO: 'dado',
  SISTEMA: 'sistema',
  PROCESSO: 'processo',
  RELATORIO: 'relatorio',
  PLANILHA: 'planilha',
  INTEGRACAO: 'integracao',
};
type Ativo = { id: string; nome: string; area_id: string | null; ativo: number };

function lerTipo(v: unknown): string {
  const tipo = texto(v, 'tipo_ativo', { obrigatorio: true, max: 20 }) as string;
  if (!TABELA[tipo]) throw invalido('tipo_ativo_invalido');
  return tipo;
}

async function buscarAtivo(db: D1Database, tipo: string, id: string): Promise<Ativo> {
  const area = tipo === 'INTEGRACAO' ? 'NULL' : 'area_id';
  const a = await db.prepare(`SELECT id, nome, ${area} AS area_id, ativo FROM ${TABELA[tipo]} WHERE id = ?`).bind(id).first<Ativo>();
  if (!a) throw naoEncontrado();
  return a;
}

const podeAtribuir = (u: Usuario, a: Ativo) => temPerfil(u, PERFIS_ESCRITA, a.area_id);

/** Pessoa ativa e, para Dono/Curador, com o perfil na área do ativo ou global. */
async function elegivel(db: D1Database, pessoaId: string, papel: Papel, areaId: string | null): Promise<boolean> {
  const perfil = PERFIL_DO_PAPEL[papel];
  const sql = perfil
    ? 'SELECT 1 FROM pessoa p JOIN pessoa_perfil pp ON pp.pessoa_id = p.id WHERE p.id = ? AND p.ativo = 1 AND pp.perfil = ? AND (pp.area_id IS NULL OR pp.area_id = ?)'
    : 'SELECT 1 FROM pessoa WHERE id = ? AND ativo = 1';
  const st = perfil ? db.prepare(sql).bind(pessoaId, perfil, areaId) : db.prepare(sql).bind(pessoaId);
  return Boolean(await st.first());
}

const listarDoAtivo = (db: D1Database, tipo: string, id: string) =>
  db
    .prepare(
      `SELECT r.pessoa_id, p.nome, p.cargo, r.papel FROM ativo_responsavel r JOIN pessoa p ON p.id = r.pessoa_id
       WHERE r.tipo_ativo = ? AND r.ativo_id = ? AND r.papel IN ('DONO','CURADOR','TECNICO')
       ORDER BY CASE r.papel WHEN 'DONO' THEN 1 WHEN 'CURADOR' THEN 2 ELSE 3 END, p.nome COLLATE NOCASE`,
    )
    .bind(tipo, id)
    .all()
    .then((r) => r.results);

/** Lê { tipo_ativo, ativo_id, pessoa_id, papel } e confere permissão sobre o ativo. */
async function lerVinculo(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
  const tipo = lerTipo(b.tipo_ativo);
  const ativo = await buscarAtivo(db, tipo, texto(b.ativo_id, 'ativo_id', { obrigatorio: true, max: 64 }) as string);
  const pessoaId = texto(b.pessoa_id, 'pessoa_id', { obrigatorio: true, max: 64 }) as string;
  const papel = texto(b.papel, 'papel', { obrigatorio: true, max: 20 }) as Papel;
  if (!PAPEIS.includes(papel)) throw invalido('papel_invalido');
  if (!podeAtribuir(usuario, ativo)) throw negado();
  return { tipo, ativo, pessoaId, papel };
}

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
    const ativo = await buscarAtivo(db, tipo, c.req.query('ativo_id') ?? '');
    const papel = c.req.query('papel') as Papel;
    if (!PAPEIS.includes(papel)) throw invalido('papel_invalido');
    const perfil = PERFIL_DO_PAPEL[papel];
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
       WHERE r.papel IN ('DONO','CURADOR','TECNICO') GROUP BY p.id ORDER BY p.nome COLLATE NOCASE`,
    ).all();
    return c.json(results);
  });

  // Visão por pessoa: ativos (ativos) em que ela é Dono, Curador ou Técnico.
  r.get('/pessoa/:id', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT r.tipo_ativo, r.ativo_id, n.nome, n.area_id, a.nome AS area_nome, n.status, r.papel
       FROM ativo_responsavel r JOIN vw_grafo_nos n ON n.tipo = r.tipo_ativo AND n.id = r.ativo_id
       LEFT JOIN area a ON a.id = n.area_id
       WHERE r.pessoa_id = ? AND r.papel IN ('DONO','CURADOR','TECNICO')
       ORDER BY r.tipo_ativo, n.nome COLLATE NOCASE`,
    )
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  // Ativos ativos sem Dono (filtros opcionais: tipo_ativo, area_id).
  r.get('/sem-dono', async (c) => {
    const filtros = ["n.tipo NOT IN ('AREA','PESSOA')"];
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
    const { tipo, ativo, pessoaId, papel } = await lerVinculo(db, usuario, b);
    if (!ativo.ativo) throw conflito('ativo_inativo');
    if (!(await elegivel(db, pessoaId, papel, ativo.area_id))) throw invalido('pessoa_inelegivel');
    const ja = await db
      .prepare('SELECT 1 FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND pessoa_id = ? AND papel = ?')
      .bind(tipo, ativo.id, pessoaId, papel)
      .first();
    if (ja) throw conflito('responsavel_ja_atribuido');
    const antes = await listarDoAtivo(db, tipo, ativo.id);
    const donoAtual = antes.find((x) => x.papel === 'DONO') as { pessoa_id: string } | undefined;
    if (papel === 'DONO' && donoAtual && b.substituir !== true) throw conflito('ativo_ja_tem_dono');
    const ops: D1PreparedStatement[] = [];
    if (papel === 'DONO' && donoAtual)
      ops.push(db.prepare("DELETE FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND papel = 'DONO'").bind(tipo, ativo.id));
    ops.push(
      db.prepare('INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES (?, ?, ?, ?)').bind(tipo, ativo.id, pessoaId, papel),
      auditar(db, usuario.id, donoAtual && papel === 'DONO' ? 'ALTERACAO' : 'INCLUSAO', tipo, ativo.id, { responsaveis: antes }, {
        responsavel: { pessoa_id: pessoaId, papel },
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
    const { tipo, ativo, pessoaId, papel } = await lerVinculo(db, usuario, await corpo(c.req.raw));
    const antes = await listarDoAtivo(db, tipo, ativo.id);
    if (!antes.some((x) => x.pessoa_id === pessoaId && x.papel === papel)) throw naoEncontrado();
    await db.batch([
      db.prepare('DELETE FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND pessoa_id = ? AND papel = ?').bind(tipo, ativo.id, pessoaId, papel),
      auditar(db, usuario.id, 'EXCLUSAO', tipo, ativo.id, { responsaveis: antes }, { removido: { pessoa_id: pessoaId, papel } }),
    ]);
    return c.json(await listarDoAtivo(db, tipo, ativo.id));
  });

  return r;
}
