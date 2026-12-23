import { Hono } from 'hono';
import { temPerfil } from './auth';
import type { AppEnv, Perfil, Usuario } from './tipos';
import { auditar, corpo, invalido, itemDeLista, naoEncontrado, negado, texto, tratarErro } from './validacao';

/**
 * Backlog de Oportunidades (#135): oportunidades identificadas nas imersões nas áreas, ligadas a uma informação.
 * - Consulta: qualquer usuário autenticado.
 * - Cadastro/edição: Entrevistador (da área da informação ou global) e Admin.
 * - Classificação da informação e Área vêm sempre da informação vinculada (não são gravadas).
 * - Cargo vem do Responsável pela identificação; Data de registro é automática (não editável).
 * - Sem exclusão. Toda alteração grava auditoria na mesma transação.
 */
export const PERFIS_ESCRITA: readonly Perfil[] = ['ENTREVISTADOR'];
// Informação sem área (ex.: "Não informado"): qualquer Entrevistador pode usá-la.
const podeEscrever = (u: Usuario, areaId: string | null) =>
  areaId === null ? u.perfis.some((p) => p.perfil === 'ADMIN' || PERFIS_ESCRITA.includes(p.perfil)) : temPerfil(u, PERFIS_ESCRITA, areaId);

const SELECT = `SELECT o.id, o.titulo, o.descricao, o.indicador_id, i.nome AS informacao_nome, i.classificacao AS classificacao_informacao, i.categoria AS categoria_informacao,
    i.area_id, a.nome AS area_nome, o.classificacao_iniciativa, o.responsavel_id, p.nome AS responsavel_nome, p.cargo AS responsavel_cargo,
    o.registrado_em, o.atualizado_em
  FROM oportunidade o JOIN indicador i ON i.id = o.indicador_id LEFT JOIN area a ON a.id = i.area_id LEFT JOIN pessoa p ON p.id = o.responsavel_id`;

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const like = (v: string) => `%${v.slice(0, 100).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;

async function lerCampos(db: D1Database, b: Record<string, unknown>, anterior?: { indicador_id: string; responsavel_id: string }) {
  const indicadorId = texto(b.indicador_id, 'indicador_id', { obrigatorio: true, max: 64 }) as string;
  const info = await db.prepare('SELECT area_id, ativo FROM indicador WHERE id = ?').bind(indicadorId).first<{ area_id: string | null; ativo: number }>();
  if (!info || (!info.ativo && indicadorId !== anterior?.indicador_id)) throw invalido('indicador_invalido');
  const responsavelId = texto(b.responsavel_id, 'responsavel_id', { obrigatorio: true, max: 64 }) as string;
  const pessoa = await db.prepare('SELECT ativo FROM pessoa WHERE id = ?').bind(responsavelId).first<{ ativo: number }>();
  if (!pessoa || (!pessoa.ativo && responsavelId !== anterior?.responsavel_id)) throw invalido('responsavel_invalido');
  const iniciativa = await itemDeLista(db, 'classificacao_iniciativa', texto(b.classificacao_iniciativa, 'classificacao_iniciativa', { obrigatorio: true, max: 40 }), 'classificacao_iniciativa');
  return {
    campos: {
      titulo: texto(b.titulo, 'titulo', { obrigatorio: true, max: 150 }) as string,
      descricao: texto(b.descricao, 'descricao', { obrigatorio: true, max: 2000 }) as string,
      indicador_id: indicadorId,
      classificacao_iniciativa: iniciativa as string,
      responsavel_id: responsavelId,
    },
    areaId: info.area_id,
  };
}

export function rotasOportunidades() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const db = c.env.DB;
    const filtros: string[] = [];
    const params: unknown[] = [];
    const busca = (campo: string, sql: string) => {
      const v = c.req.query(campo)?.trim();
      if (v) {
        filtros.push(sql);
        params.push(like(v));
      }
    };
    busca('titulo', "o.titulo LIKE ? ESCAPE '\\'");
    busca('informacao', "i.nome LIKE ? ESCAPE '\\'");
    busca('responsavel', "p.nome LIKE ? ESCAPE '\\'");
    const area = c.req.query('area_id');
    if (area) {
      filtros.push('i.area_id = ?');
      params.push(area);
    }
    const iniciativa = c.req.query('classificacao_iniciativa');
    if (iniciativa) {
      filtros.push('o.classificacao_iniciativa = ?');
      params.push(iniciativa);
    }
    for (const [campo, op] of [['de', '>='], ['ate', '<']] as const) {
      const v = c.req.query(campo)?.trim();
      if (!v) continue;
      if (!DATA.test(v)) throw invalido('data_invalida');
      filtros.push(`o.registrado_em ${op} ${campo === 'ate' ? "date(?, '+1 day')" : '?'}`);
      params.push(v);
    }
    const { results } = await db
      .prepare(`${SELECT}${filtros.length ? ` WHERE ${filtros.join(' AND ')}` : ''} ORDER BY o.registrado_em DESC, o.titulo COLLATE NOCASE LIMIT 500`)
      .bind(...params)
      .all();
    return c.json(results);
  });

  // Responsáveis que podem ser escolhidos (só nome e cargo: sem e-mail).
  r.get('/responsaveis', async (c) => {
    const { results } = await c.env.DB.prepare('SELECT id, nome, cargo FROM pessoa WHERE ativo = 1 ORDER BY nome COLLATE NOCASE LIMIT 1000').all();
    return c.json(results);
  });

  r.get('/:id', async (c) => {
    const o = await c.env.DB.prepare(`${SELECT} WHERE o.id = ?`).bind(c.req.param('id')).first();
    if (!o) throw naoEncontrado();
    return c.json(o);
  });

  r.post('/', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const { campos, areaId } = await lerCampos(db, await corpo(c.req.raw));
    if (!podeEscrever(usuario, areaId)) throw negado();
    const id = crypto.randomUUID();
    await db.batch([
      db
        .prepare('INSERT INTO oportunidade (id, titulo, descricao, indicador_id, classificacao_iniciativa, responsavel_id, criado_por, atualizado_por) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, campos.titulo, campos.descricao, campos.indicador_id, campos.classificacao_iniciativa, campos.responsavel_id, usuario.id, usuario.id),
      auditar(db, usuario.id, 'INCLUSAO', 'OPORTUNIDADE', id, null, { id, ...campos }),
    ]);
    return c.json(await db.prepare(`${SELECT} WHERE o.id = ?`).bind(id).first(), 201);
  });

  r.put('/:id', async (c) => {
    const db = c.env.DB;
    const usuario = c.get('usuario');
    const antes = await db.prepare('SELECT * FROM oportunidade WHERE id = ?').bind(c.req.param('id')).first<{ id: string; indicador_id: string; responsavel_id: string }>();
    if (!antes) throw naoEncontrado();
    const areaAtual = await db.prepare('SELECT area_id FROM indicador WHERE id = ?').bind(antes.indicador_id).first<{ area_id: string | null }>();
    if (!podeEscrever(usuario, areaAtual?.area_id ?? null)) throw negado();
    const { campos, areaId } = await lerCampos(db, await corpo(c.req.raw), antes);
    if (!podeEscrever(usuario, areaId)) throw negado();
    await db.batch([
      db
        .prepare("UPDATE oportunidade SET titulo = ?, descricao = ?, indicador_id = ?, classificacao_iniciativa = ?, responsavel_id = ?, atualizado_por = ?, atualizado_em = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?")
        .bind(campos.titulo, campos.descricao, campos.indicador_id, campos.classificacao_iniciativa, campos.responsavel_id, usuario.id, antes.id),
      auditar(db, usuario.id, 'ALTERACAO', 'OPORTUNIDADE', antes.id, antes, { ...antes, ...campos }),
    ]);
    return c.json(await db.prepare(`${SELECT} WHERE o.id = ?`).bind(antes.id).first());
  });

  return r;
}
