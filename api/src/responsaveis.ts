import { Hono } from 'hono';
import { temPerfil } from './auth';
import { PERFIS_ESCRITA } from './indicadores';
import type { AppEnv, Usuario } from './tipos';
import { auditar, conflito, corpo, invalido, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Responsáveis do dado (#25, simplificado em #191). Único vínculo que existe: Dono e Curador do dado (pessoas ativas
 * da lista de Responsáveis em Cadastros auxiliares, sem exigir perfil). Um só Dono; um Curador por vez na tela.
 * Atribui/remove quem pode editar o dado (Curador, Dono ou Entrevistador da área, ou global; Admin); toda troca é auditada.
 * Consulta: qualquer usuário autenticado.
 */

export const PAPEIS = ['DONO', 'CURADOR'] as const;
type Papel = (typeof PAPEIS)[number];
const ORDEM_PAPEL = "CASE r.papel WHEN 'DONO' THEN 1 ELSE 2 END";

/** Só o dado tem responsáveis. */
const TABELA: Record<string, string> = { DADO: 'dado' };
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

/** Pessoa ativa (Dono e Curador do dado não exigem perfil). */
export async function elegivel(db: D1Database, pessoaId: string): Promise<boolean> {
  return Boolean(await db.prepare('SELECT 1 FROM pessoa WHERE id = ? AND ativo = 1').bind(pessoaId).first());
}

type Responsavel = { pessoa_id: string; nome: string; papel: string };

const listarDoAtivo = (db: D1Database, tipo: string, id: string) =>
  db
    .prepare(
      `SELECT r.pessoa_id, p.nome, p.cargo, r.papel
       FROM ativo_responsavel r JOIN pessoa p ON p.id = r.pessoa_id
       WHERE r.tipo_ativo = ? AND r.ativo_id = ?
       ORDER BY ${ORDEM_PAPEL}, p.nome COLLATE NOCASE`,
    )
    .bind(tipo, id)
    .all<Responsavel>()
    .then((r) => r.results);

/** Lê { tipo_ativo, ativo_id, pessoa_id, papel } e confere permissão sobre o dado. */
async function lerVinculo(db: D1Database, usuario: Usuario, b: Record<string, unknown>) {
  const tipo = lerTipo(b.tipo_ativo);
  const ativo = await buscarAtivo(db, tipo, texto(b.ativo_id, 'ativo_id', { obrigatorio: true, max: 64 }) as string);
  if (texto(b.equipe_id, 'equipe_id', { max: 64 })) throw invalido('equipe_nao_permitida');
  const pessoaId = texto(b.pessoa_id, 'pessoa_id', { obrigatorio: true, max: 64 }) as string;
  const papel = texto(b.papel, 'papel', { obrigatorio: true, max: 20 }) as Papel;
  if (!PAPEIS.includes(papel)) throw invalido('papel_invalido');
  if (!podeAtribuir(usuario, ativo)) throw negado();
  return { tipo, ativo, pessoaId, papel };
}

/** Mesma pessoa e papel. */
const mesmo = (x: Responsavel, pessoaId: string, papel: string) => x.papel === papel && x.pessoa_id === pessoaId;

export function rotasResponsaveis() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  // Responsáveis de um ativo.
  r.get('/', async (c) => {
    const tipo = lerTipo(c.req.query('tipo_ativo'));
    const ativo = await buscarAtivo(c.env.DB, tipo, c.req.query('ativo_id') ?? '');
    return c.json(await listarDoAtivo(c.env.DB, tipo, ativo.id));
  });

  // Visão por responsável (consulta): pessoas que são Dono ou Curador de algum dado ativo, com o total de dados.
  r.get('/pessoas', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.id, p.nome, p.cargo, COUNT(DISTINCT r.ativo_id) AS total FROM ativo_responsavel r
       JOIN dado d ON d.id = r.ativo_id AND d.ativo = 1 JOIN pessoa p ON p.id = r.pessoa_id
       WHERE r.tipo_ativo = 'DADO' GROUP BY p.id ORDER BY p.nome COLLATE NOCASE`,
    ).all();
    return c.json(results);
  });

  // Dados ativos de uma pessoa e o papel (Dono ou Curador) em cada um.
  r.get('/pessoa/:id', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT d.id AS dado_id, d.nome, d.area_id, a.nome AS area_nome, r.papel
       FROM ativo_responsavel r JOIN dado d ON d.id = r.ativo_id AND d.ativo = 1 LEFT JOIN area a ON a.id = d.area_id
       WHERE r.tipo_ativo = 'DADO' AND r.pessoa_id = ?
       ORDER BY d.nome COLLATE NOCASE, ${ORDEM_PAPEL}`,
    )
      .bind(c.req.param('id'))
      .all();
    return c.json(results);
  });

  // Pessoas que podem ser Dono ou Curador do dado (só nome, cargo e área: sem e-mail).
  r.get('/candidatos', async (c) => {
    const papel = c.req.query('papel') as Papel;
    if (!PAPEIS.includes(papel)) throw invalido('papel_invalido');
    lerTipo(c.req.query('tipo_ativo'));
    const { results } = await c.env.DB.prepare(
      'SELECT DISTINCT p.id, p.nome, p.cargo, a.nome AS area_nome FROM pessoa p LEFT JOIN area a ON a.id = p.area_id WHERE p.ativo = 1 ORDER BY p.nome COLLATE NOCASE LIMIT 500',
    ).all();
    return c.json(results);
  });

  // Atribui. Dono já existente só é trocado com { substituir: true }.
  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const b = await corpo(c.req.raw);
    const { tipo, ativo, pessoaId, papel } = await lerVinculo(db, usuario, b);
    if (!ativo.ativo) throw conflito('ativo_inativo');
    if (!(await elegivel(db, pessoaId))) throw invalido('pessoa_inelegivel');
    const antes = await listarDoAtivo(db, tipo, ativo.id);
    if (antes.some((x) => mesmo(x, pessoaId, papel))) throw conflito('responsavel_ja_atribuido');
    const donoAtual = antes.find((x) => x.papel === 'DONO');
    if (papel === 'DONO' && donoAtual && b.substituir !== true) throw conflito('ativo_ja_tem_dono');
    const ops: D1PreparedStatement[] = [];
    if (papel === 'DONO' && donoAtual)
      ops.push(db.prepare("DELETE FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND papel = 'DONO'").bind(tipo, ativo.id));
    ops.push(
      db
        .prepare('INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES (?, ?, ?, ?)')
        .bind(tipo, ativo.id, pessoaId, papel),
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
    if (!antes.some((x) => mesmo(x, pessoaId, papel))) throw naoEncontrado();
    await db.batch([
      db.prepare('DELETE FROM ativo_responsavel WHERE tipo_ativo = ? AND ativo_id = ? AND papel = ? AND pessoa_id = ?').bind(tipo, ativo.id, papel, pessoaId),
      auditar(db, usuario.id, 'EXCLUSAO', tipo, ativo.id, { responsaveis: antes }, { removido: { pessoa_id: pessoaId, papel } }),
    ]);
    return c.json(await listarDoAtivo(db, tipo, ativo.id));
  });

  return r;
}
