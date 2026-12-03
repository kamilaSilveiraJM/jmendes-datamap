import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { invalido, naoEncontrado, tratarErro } from './validacao';

/**
 * Pesquisa global e ficha do ativo (#24). Qualquer usuário autenticado consulta.
 * - Texto: FTS5 `busca_fts` (sem acento; migration 0008 mantém o índice). Cada termo vira prefixo
 *   ("receit" acha "Receitas"), porque o FTS5 não radicaliza o português (POC #9).
 * - Só ativos ativos (vw_grafo_nos). Filtros: tipo, área, criticidade e situação.
 * - Ficha: campos do ativo, responsáveis e ligações diretas (vw_grafo_arestas, nos dois sentidos).
 */

export const TABELA: Record<string, string> = {
  INDICADOR: 'indicador',
  DADO: 'dado',
  SISTEMA: 'sistema',
  PROCESSO: 'processo',
  RELATORIO: 'relatorio',
  PLANILHA: 'planilha',
  INTEGRACAO: 'integracao',
};
const LIMITE = 200;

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
    const tabela = TABELA[tipo];
    if (!tabela) throw invalido('tipo_invalido');
    const area = tipo === 'INTEGRACAO' ? 'NULL' : 't.area_id';
    const ativo = await db
      .prepare(`SELECT t.*, a.nome AS area_nome FROM ${tabela} t LEFT JOIN area a ON a.id = ${area} WHERE t.id = ?`)
      .bind(id)
      .first();
    if (!ativo) throw naoEncontrado();
    // Duas consultas (uma por sentido): cada view de arestas já é uma união no limite de termos do D1.
    const ligacao = (meu: 'origem' | 'destino', outro: 'origem' | 'destino', sentido: string) =>
      db
        .prepare(
          `SELECT e.relacao, '${sentido}' AS sentido, n.tipo, n.id, n.nome FROM vw_grafo_arestas e
           JOIN vw_grafo_nos n ON n.tipo = e.${outro}_tipo AND n.id = e.${outro}_id
           WHERE e.${meu}_tipo = ? AND e.${meu}_id = ? AND e.${outro}_tipo <> 'PESSOA'`,
        )
        .bind(tipo, id)
        .all();
    const [saida, entrada, resp] = await Promise.all([
      ligacao('origem', 'destino', 'SAIDA'),
      ligacao('destino', 'origem', 'ENTRADA'),
      db
        .prepare(
          `SELECT r.papel, p.id AS pessoa_id, p.nome, p.cargo FROM ativo_responsavel r JOIN pessoa p ON p.id = r.pessoa_id
           WHERE r.tipo_ativo = ? AND r.ativo_id = ?
           ORDER BY CASE r.papel WHEN 'DONO' THEN 1 WHEN 'CURADOR' THEN 2 WHEN 'TECNICO' THEN 3 ELSE 4 END, p.nome COLLATE NOCASE`,
        )
        .bind(tipo, id)
        .all(),
    ]);
    return c.json({ tipo, ativo, responsaveis: resp.results, ligacoes: [...saida.results, ...entrada.results] });
  });

  return r;
}
