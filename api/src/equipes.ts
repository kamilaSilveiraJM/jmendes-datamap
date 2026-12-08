import { Hono } from 'hono';
import { exigirPerfil } from './auth';
import type { AppEnv } from './tipos';
import { auditar, chaveNome, conflito, corpo, invalido, naoEncontrado, texto, tratarErro } from './validacao';

/**
 * Equipes e grupos (Etapa 9, decisões de 08/12/2026):
 * - Consulta: qualquer usuário autenticado (nome, tipo, área e membros; sem e-mail).
 * - Cadastro, alteração, inativação e membros: só o Administrador (Configurações > Cadastros auxiliares).
 * - Membros servem para consulta e avisos futuros; não dão permissão de edição.
 * - Uma equipe responde como Técnico ou Atualização do dado e pode consumir informações.
 * - Nome único (sem diferenciar maiúsculas/acentos de caixa). Sem exclusão: inativar.
 * - Auditoria com tipo EQUIPE.
 */

const TIPOS = ['EQUIPE', 'GRUPO'];

const SELECT = `SELECT e.id, e.nome, e.tipo, e.area_id, a.nome AS area_nome, e.descricao, e.ativo,
  (SELECT COUNT(*) FROM equipe_membro m JOIN pessoa p ON p.id = m.pessoa_id AND p.ativo = 1 WHERE m.equipe_id = e.id) AS n_membros,
  (SELECT COUNT(*) FROM ativo_responsavel r WHERE r.equipe_id = e.id) AS n_responsabilidades,
  (SELECT COUNT(*) FROM indicador_consumidor ic WHERE ic.equipe_id = e.id) AS n_consumos
  FROM equipe e LEFT JOIN area a ON a.id = e.area_id`;

type Equipe = { id: string; nome: string; tipo: string; area_id: string | null; descricao: string | null; ativo: number };

const buscar = (db: D1Database, id: string) => db.prepare(`${SELECT} WHERE e.id = ?`).bind(id).first<Equipe>();
const membros = (db: D1Database, id: string) =>
  db
    .prepare(
      `SELECT p.id AS pessoa_id, p.nome, p.cargo, a.nome AS area_nome, p.ativo FROM equipe_membro m JOIN pessoa p ON p.id = m.pessoa_id
       LEFT JOIN area a ON a.id = p.area_id WHERE m.equipe_id = ? ORDER BY p.nome COLLATE NOCASE`,
    )
    .bind(id)
    .all()
    .then((r) => r.results);

async function lerCampos(db: D1Database, b: Record<string, unknown>) {
  const tipo = (texto(b.tipo, 'tipo', { max: 10 }) ?? 'EQUIPE') as string;
  if (!TIPOS.includes(tipo)) throw invalido('tipo_invalido');
  const areaId = texto(b.area_id, 'area_id', { max: 64 });
  if (areaId && !(await db.prepare('SELECT ativo FROM area WHERE id = ?').bind(areaId).first<{ ativo: number }>())?.ativo) throw invalido('area_invalida');
  return {
    nome: texto(b.nome, 'nome', { obrigatorio: true, max: 150 }) as string,
    tipo,
    area_id: areaId,
    descricao: texto(b.descricao, 'descricao', { max: 1000 }),
    ativo: b.ativo === false || b.ativo === 0 ? 0 : 1,
  };
}

async function nomeLivre(db: D1Database, nome: string, ignorar = '') {
  const { results } = await db.prepare('SELECT nome FROM equipe WHERE id <> ?').bind(ignorar).all<{ nome: string }>();
  if (results.some((e) => chaveNome(e.nome) === chaveNome(nome))) throw conflito('nome_duplicado');
}

export function rotasEquipes() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);
  const admin = exigirPerfil(['ADMIN']);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    if (c.req.query('ativo') !== 'todos') filtros.push('e.ativo = 1');
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("e.nome LIKE '%' || ? || '%'");
      params.push(q);
    }
    const { results } = await c.env.DB.prepare(`${SELECT} ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''} ORDER BY e.nome COLLATE NOCASE`)
      .bind(...params)
      .all();
    return c.json(results);
  });

  r.get('/:id', async (c) => {
    const e = await buscar(c.env.DB, c.req.param('id'));
    if (!e) throw naoEncontrado();
    return c.json({ ...e, membros: await membros(c.env.DB, e.id) });
  });

  r.post('/', admin, async (c) => {
    const db = c.env.DB;
    const campos = await lerCampos(db, await corpo(c.req.raw));
    await nomeLivre(db, campos.nome);
    const id = crypto.randomUUID();
    await db.batch([
      db
        .prepare('INSERT INTO equipe (id, nome, tipo, area_id, descricao, ativo) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(id, campos.nome, campos.tipo, campos.area_id, campos.descricao, campos.ativo),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'EQUIPE', id, null, campos),
    ]);
    return c.json(await buscar(db, id), 201);
  });

  r.put('/:id', admin, async (c) => {
    const db = c.env.DB;
    const antes = await buscar(db, c.req.param('id'));
    if (!antes) throw naoEncontrado();
    const campos = await lerCampos(db, await corpo(c.req.raw));
    await nomeLivre(db, campos.nome, antes.id);
    await db.batch([
      db
        .prepare(
          "UPDATE equipe SET nome = ?, tipo = ?, area_id = ?, descricao = ?, ativo = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?",
        )
        .bind(campos.nome, campos.tipo, campos.area_id, campos.descricao, campos.ativo, antes.id),
      auditar(db, c.get('usuario').id, 'ALTERACAO', 'EQUIPE', antes.id, antes, campos),
    ]);
    return c.json(await buscar(db, antes.id));
  });

  r.post('/:id/membros', admin, async (c) => {
    const db = c.env.DB;
    const e = await buscar(db, c.req.param('id'));
    if (!e) throw naoEncontrado();
    const pessoaId = texto((await corpo(c.req.raw)).pessoa_id, 'pessoa_id', { obrigatorio: true, max: 64 }) as string;
    if (!(await db.prepare('SELECT ativo FROM pessoa WHERE id = ?').bind(pessoaId).first<{ ativo: number }>())?.ativo) throw invalido('pessoa_invalida');
    if (await db.prepare('SELECT 1 FROM equipe_membro WHERE equipe_id = ? AND pessoa_id = ?').bind(e.id, pessoaId).first()) throw conflito('membro_ja_incluido');
    await db.batch([
      db.prepare('INSERT INTO equipe_membro (equipe_id, pessoa_id) VALUES (?, ?)').bind(e.id, pessoaId),
      auditar(db, c.get('usuario').id, 'INCLUSAO', 'EQUIPE', e.id, null, { membro: pessoaId }),
    ]);
    return c.json(await membros(db, e.id), 201);
  });

  r.delete('/:id/membros/:pessoa', admin, async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const pessoaId = c.req.param('pessoa');
    if (!(await db.prepare('SELECT 1 FROM equipe_membro WHERE equipe_id = ? AND pessoa_id = ?').bind(id, pessoaId).first())) throw naoEncontrado();
    await db.batch([
      db.prepare('DELETE FROM equipe_membro WHERE equipe_id = ? AND pessoa_id = ?').bind(id, pessoaId),
      auditar(db, c.get('usuario').id, 'EXCLUSAO', 'EQUIPE', id, { membro: pessoaId }, null),
    ]);
    return c.json(await membros(db, id));
  });

  return r;
}
