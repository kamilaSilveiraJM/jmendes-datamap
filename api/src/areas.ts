import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { naoEncontrado, tratarErro } from './validacao';

/**
 * Áreas (Etapa 5): consulta, para qualquer usuário autenticado. A manutenção segue na Administração (#12).
 * - Hierarquia de dois níveis (AV-13): Gerência no topo e Área opcionalmente ligada a uma Gerência.
 * - Ao abrir uma Gerência, entram também os ativos das áreas ligadas a ela.
 * - Só ativos ativos; responsáveis mostram só o nome da pessoa (LGPD: sem e-mail).
 */

const LIMITE = 1000;

export function rotasAreas() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  // Áreas ativas, para filtros e formulários.
  r.get('/', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT id, nome, sigla, tipo, parent_id FROM area WHERE ativo = 1 ORDER BY nome COLLATE NOCASE',
    ).all();
    return c.json(results);
  });

  // Visão da área: dados da área, áreas ligadas, ativos, totais por tipo e responsáveis.
  r.get('/:id/visao', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const area = await db
      .prepare('SELECT a.id, a.nome, a.sigla, a.tipo, a.parent_id, g.nome AS gerencia_nome FROM area a LEFT JOIN area g ON g.id = a.parent_id WHERE a.id = ? AND a.ativo = 1')
      .bind(id)
      .first();
    if (!area) throw naoEncontrado();
    const { results: subareas } = await db
      .prepare('SELECT id, nome, sigla FROM area WHERE parent_id = ? AND ativo = 1 ORDER BY nome COLLATE NOCASE')
      .bind(id)
      .all<{ id: string; nome: string; sigla: string | null }>();
    // Área e, se for Gerência, as áreas ligadas a ela.
    const escopo = 'n.area_id = ?1 OR n.area_id IN (SELECT id FROM area WHERE parent_id = ?1 AND ativo = 1)';
    const { results: ativos } = await db
      .prepare(
        `SELECT n.tipo, n.id, n.nome, n.area_id, a.nome AS area_nome, n.criticidade, n.status
         FROM vw_grafo_nos_p1 n LEFT JOIN area a ON a.id = n.area_id
         WHERE ${escopo} ORDER BY n.tipo, n.nome COLLATE NOCASE LIMIT ${LIMITE}`,
      )
      .bind(id)
      .all();
    const { results: totais } = await db
      .prepare(`SELECT n.tipo, COUNT(*) AS total FROM vw_grafo_nos_p1 n WHERE ${escopo} GROUP BY n.tipo`)
      .bind(id)
      .all();
    // Responsáveis pelos ativos (por papel) e pessoas com perfil na área.
    const { results: papeis } = await db
      .prepare(
        `SELECT p.id AS pessoa_id, p.nome, r.papel, COUNT(*) AS total
         FROM ativo_responsavel r JOIN vw_grafo_nos_p1 n ON n.tipo = r.tipo_ativo AND n.id = r.ativo_id JOIN pessoa p ON p.id = r.pessoa_id
         WHERE (${escopo}) AND p.ativo = 1 GROUP BY p.id, p.nome, r.papel`,
      )
      .bind(id)
      .all<{ pessoa_id: string; nome: string; papel: string; total: number }>();
    const { results: perfis } = await db
      .prepare(
        `SELECT p.id AS pessoa_id, p.nome, pp.perfil FROM pessoa_perfil pp JOIN pessoa p ON p.id = pp.pessoa_id
         WHERE pp.area_id = ? AND p.ativo = 1`,
      )
      .bind(id)
      .all<{ pessoa_id: string; nome: string; perfil: string }>();
    const pessoas = new Map<string, { pessoa_id: string; nome: string; papeis: Record<string, number>; perfis: string[] }>();
    const pessoa = (pid: string, nome: string) => {
      let p = pessoas.get(pid);
      if (!p) {
        p = { pessoa_id: pid, nome, papeis: {}, perfis: [] };
        pessoas.set(pid, p);
      }
      return p;
    };
    for (const x of papeis) pessoa(x.pessoa_id, x.nome).papeis[x.papel] = x.total;
    for (const x of perfis) pessoa(x.pessoa_id, x.nome).perfis.push(x.perfil);
    const responsaveis = [...pessoas.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
    return c.json({ area, subareas, totais, ativos, responsaveis, limite: LIMITE });
  });

  return r;
}
