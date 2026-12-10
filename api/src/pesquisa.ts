import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { invalido, naoEncontrado, tratarErro } from './validacao';

/**
 * Pesquisa global e ficha do ativo (#24). Qualquer usuário autenticado consulta.
 * - Texto: FTS5 `busca_fts` (sem acento; migration 0008 mantém o índice). Cada termo vira prefixo
 *   ("receit" acha "Receitas"), porque o FTS5 não radicaliza o português (POC #9).
 * - Só ativos ativos (vw_grafo_nos). Filtros: tipo, área, criticidade e situação.
 * - Ficha: campos do ativo, responsáveis e ligações diretas (grafo_aresta, nos dois sentidos; vizinhos inativos ficam de fora).
 */

export const TABELA: Record<string, string> = {
  INDICADOR: 'indicador',
  DADO: 'dado',
  SISTEMA: 'sistema',
  RELATORIO: 'relatorio',
  PLANILHA: 'planilha',
};
const LIMITE = 200;

/** Nome do nó vizinho, só se ele estiver ativo (como em vw_grafo_nos), por busca na chave primária da sua tabela. */
const nomeDoNo = (tipo: string, id: string) =>
  `CASE ${tipo} ${Object.entries({ ...TABELA, AREA: 'area' })
    .map(([t, tabela]) => `WHEN '${t}' THEN (SELECT nome FROM ${tabela} WHERE id = ${id} AND ativo = 1)`)
    .join(' ')} END`;

/** Termos → consulta FTS segura: só letras/dígitos, cada termo entre aspas e com prefixo (E lógico). */
export function consultaFts(q: string): string | null {
  const termos = q.match(/[\p{L}\p{N}]+/gu)?.slice(0, 8) ?? [];
  return termos.length ? termos.map((t) => `"${t}"*`).join(' ') : null;
}

export function rotasPesquisa() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros = ["n.tipo NOT IN ('AREA','PESSOA')"];
    const params: unknown[] = [];
    const tipo = c.req.query('tipo');
    if (tipo) {
      if (!TABELA[tipo]) throw invalido('tipo_invalido');
      filtros.push('n.tipo = ?');
      params.push(tipo);
    }
    for (const k of ['area_id', 'criticidade', 'status'] as const) {
      const v = c.req.query(k);
      if (v) {
        filtros.push(`n.${k} = ?`);
        params.push(v);
      }
    }
    const cols = 'n.tipo, n.id, n.nome, n.area_id, a.nome AS area_nome, n.criticidade, n.status';
    const fts = consultaFts(c.req.query('q') ?? '');
    const sql = fts
      ? `SELECT ${cols}, f.descricao FROM busca_fts f
         JOIN vw_grafo_nos n ON n.tipo = f.tipo AND n.id = f.id LEFT JOIN area a ON a.id = n.area_id
         WHERE f.busca_fts MATCH ? AND ${filtros.join(' AND ')} ORDER BY f.rank LIMIT ${LIMITE}`
      : `SELECT ${cols}, NULL AS descricao FROM vw_grafo_nos n LEFT JOIN area a ON a.id = n.area_id
         WHERE ${filtros.join(' AND ')} ORDER BY n.nome COLLATE NOCASE LIMIT ${LIMITE}`;
    const { results } = await c.env.DB.prepare(sql)
      .bind(...(fts ? [fts, ...params] : params))
      .all();
    return c.json({ resultados: results, limite: LIMITE });
  });

  r.get('/ficha/:tipo/:id', async (c) => {
    const db = c.env.DB;
    const tipo = c.req.param('tipo');
    const id = c.req.param('id');
    const tabela = Object.hasOwn(TABELA, tipo) ? TABELA[tipo] : undefined;
    if (!tabela) throw invalido('tipo_invalido');
    const ativo = await db
      .prepare(`SELECT t.*, a.nome AS area_nome FROM ${tabela} t LEFT JOIN area a ON a.id = t.area_id WHERE t.id = ?`)
      .bind(id)
      .first();
    if (!ativo) throw naoEncontrado();
    // Duas consultas (uma por sentido) na tabela de arestas materializada e indexada (#29); a view
    // vw_grafo_arestas é uma união sem índice e custava ~250 ms com 50 mil ativos (#44, docs/desempenho.md).
    const ligacao = (meu: 'origem' | 'destino', outro: 'origem' | 'destino', sentido: string) =>
      db
        .prepare(
          `SELECT * FROM (
             SELECT e.relacao, '${sentido}' AS sentido, e.${outro}_tipo AS tipo, e.${outro}_id AS id, ${nomeDoNo(`e.${outro}_tipo`, `e.${outro}_id`)} AS nome
             FROM grafo_aresta e WHERE e.${meu}_tipo = ? AND e.${meu}_id = ? AND e.${outro}_tipo <> 'PESSOA'
           ) WHERE nome IS NOT NULL`,
        )
        .bind(tipo, id)
        .all();
    const [saida, entrada, resp] = await Promise.all([
      ligacao('origem', 'destino', 'SAIDA'),
      ligacao('destino', 'origem', 'ENTRADA'),
      db
        .prepare(
          `SELECT r.papel, p.id AS pessoa_id, r.equipe_id, COALESCE(p.nome, e.nome) AS nome, p.cargo
           FROM ativo_responsavel r LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN equipe e ON e.id = r.equipe_id
           WHERE r.tipo_ativo = ? AND r.ativo_id = ?
           ORDER BY CASE r.papel WHEN 'DONO' THEN 1 WHEN 'CURADOR' THEN 2 WHEN 'TECNICO' THEN 3 ELSE 4 END, COALESCE(p.nome, e.nome) COLLATE NOCASE`,
        )
        .bind(tipo, id)
        .all(),
    ]);
    return c.json({ tipo, ativo, responsaveis: resp.results, ligacoes: [...saida.results, ...entrada.results] });
  });

  return r;
}
