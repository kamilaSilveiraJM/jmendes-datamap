import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { invalido, naoEncontrado, tratarErro } from './validacao';

/**
 * API de vizinhança do Mapa Corporativo (#29, RF-MAP-001, ADR 005/006). Qualquer usuário autenticado consulta.
 * - Lê `grafo_aresta` (migration 0009), tabela materializada e indexada nos dois sentidos (POC #9).
 * - Navegação não direcionada, um passo recursivo por sentido (usa índice em cada ponta).
 * - Não atravessa AREA/PESSOA: aparecem como folhas; só expandem quando são a raiz (clique explícito).
 * - Só nós ativos (ativo = 1, conferido pela chave primária de cada tabela); inativos não aparecem nem servem de caminho.
 * - Premissas (ajustáveis): profundidade padrão 1, máximo 3; até MAX_NOS nós, os mais próximos primeiro.
 */

export const TIPOS_NO = ['INDICADOR', 'DADO', 'SISTEMA', 'PROCESSO', 'RELATORIO', 'PLANILHA', 'INTEGRACAO', 'AREA', 'PESSOA'] as const;
export const PROFUNDIDADE_MAX = 3;
export const MAX_NOS = 500;

type No = { tipo: string; id: string; nivel: number; nome: string; area_id: string | null; criticidade: string | null; status: string | null };
type Aresta = { origem_tipo: string; origem_id: string; destino_tipo: string; destino_id: string; relacao: string };

function lerProfundidade(v: string | undefined): number {
  if (v === undefined || v === '') return 1;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > PROFUNDIDADE_MAX) throw invalido('profundidade_invalida');
  return n;
}

function lerTipos(v: string | undefined): string[] {
  if (!v) return [];
  const tipos = [...new Set(v.split(',').map((t) => t.trim()).filter(Boolean))];
  if (tipos.some((t) => !(TIPOS_NO as readonly string[]).includes(t))) throw invalido('tipos_invalidos');
  return tipos;
}

/** Tabela e colunas de cada tipo de nó (detalhes e filtro de ativos pela chave primária, sem a view de união). */
const NO: Record<string, { tabela: string; area: string; criticidade: string; status: string }> = {
  INDICADOR: { tabela: 'indicador', area: 'area_id', criticidade: 'criticidade', status: 'status' },
  DADO: { tabela: 'dado', area: 'area_id', criticidade: 'criticidade', status: 'status' },
  SISTEMA: { tabela: 'sistema', area: 'area_id', criticidade: 'criticidade', status: 'status' },
  PROCESSO: { tabela: 'processo', area: 'area_id', criticidade: 'NULL', status: 'status' },
  RELATORIO: { tabela: 'relatorio', area: 'area_id', criticidade: 'criticidade', status: 'status' },
  PLANILHA: { tabela: 'planilha', area: 'area_id', criticidade: 'criticidade', status: 'status' },
  INTEGRACAO: { tabela: 'integracao', area: 'NULL', criticidade: 'criticidade', status: 'status' },
  AREA: { tabela: 'area', area: 'parent_id', criticidade: 'NULL', status: 'NULL' },
  PESSOA: { tabela: 'pessoa', area: 'area_id', criticidade: 'NULL', status: 'NULL' },
};
/** CASE por tipo com subconsulta pela chave primária (a view vw_grafo_nos é uma união e custa caro por linha). */
const porTipo = (tipo: string, id: string, coluna: (t: (typeof NO)[string]) => string) =>
  `CASE ${tipo} ${Object.entries(NO)
    .map(([k, t]) => `WHEN '${k}' THEN (SELECT ${coluna(t)} FROM ${t.tabela} WHERE id = ${id})`)
    .join(' ')} END`;

/** CTE de vizinhança: ?1 tipo raiz, ?2 id raiz, ?3 profundidade; ?4.. tipos permitidos (opcional). */
export function sqlVizinhanca(nTipos: number) {
  const tipos = nTipos ? Array.from({ length: nTipos }, (_, i) => `?${i + 4}`).join(', ') : '';
  const passo = (de: 'origem' | 'destino', para: 'origem' | 'destino') => `
  SELECT e.${para}_tipo, e.${para}_id, v.nivel + 1 FROM viz v
  JOIN grafo_aresta e ON e.${de}_tipo = v.tipo AND e.${de}_id = v.id
  WHERE v.nivel < ?3 AND (v.nivel = 0 OR v.tipo NOT IN ('AREA', 'PESSOA'))
    ${tipos ? `AND e.${para}_tipo IN (${tipos})` : ''}
    AND ${porTipo(`e.${para}_tipo`, `e.${para}_id`, () => 'ativo')} = 1`;
  const detalhe = (t: (typeof NO)[string]) =>
    `json_object('nome', nome, 'area_id', ${t.area}, 'criticidade', ${t.criticidade}, 'status', ${t.status})`;
  return `
WITH RECURSIVE viz(tipo, id, nivel) AS (
  SELECT ?1, ?2, 0 WHERE ${porTipo('?1', '?2', () => 'ativo')} = 1
  UNION${passo('origem', 'destino')}
  UNION${passo('destino', 'origem')}
),
r AS (SELECT tipo, id, MIN(nivel) AS nivel FROM viz GROUP BY tipo, id ORDER BY nivel, tipo, id LIMIT ${MAX_NOS + 1})
SELECT tipo, id, nivel, ${porTipo('r.tipo', 'r.id', detalhe)} AS detalhe
FROM r ORDER BY nivel, tipo, id`;
}

export function rotasGrafo() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/:tipo/:id', async (c) => {
    const db = c.env.DB;
    const tipo = c.req.param('tipo');
    const id = c.req.param('id');
    if (!(TIPOS_NO as readonly string[]).includes(tipo)) throw invalido('tipo_invalido');
    const profundidade = lerProfundidade(c.req.query('profundidade'));
    const tipos = lerTipos(c.req.query('tipos'));

    const { results } = await db
      .prepare(sqlVizinhanca(tipos.length))
      .bind(tipo, id, profundidade, ...tipos)
      .all<{ tipo: string; id: string; nivel: number; detalhe: string }>();
    // A raiz volta no nível 0 só quando existe e está ativa.
    if (!results.some((n) => n.nivel === 0)) throw naoEncontrado();
    const truncado = results.length > MAX_NOS;
    const nos: No[] = results
      .slice(0, MAX_NOS)
      .map(({ detalhe, ...n }) => ({ ...n, ...JSON.parse(detalhe) }))
      .sort((a, b) => a.nivel - b.nivel || a.nome.localeCompare(b.nome, 'pt-BR'));

    // Arestas entre os nós devolvidos: busca pelo índice de origem e filtra o destino no conjunto.
    const chave = (t: string, i: string) => `${t}\u0000${i}`;
    const conjunto = new Set(nos.map((n) => chave(n.tipo, n.id)));
    const { results: candidatas } = await db
      .prepare(
        `SELECT e.origem_tipo, e.origem_id, e.destino_tipo, e.destino_id, e.relacao
         FROM json_each(?) j JOIN grafo_aresta e
           ON e.origem_tipo = json_extract(j.value, '$[0]') AND e.origem_id = json_extract(j.value, '$[1]')`,
      )
      .bind(JSON.stringify(nos.map((n) => [n.tipo, n.id])))
      .all<Aresta>();
    const arestas = candidatas.filter((a) => conjunto.has(chave(a.destino_tipo, a.destino_id)));

    return c.json({ raiz: { tipo, id }, profundidade, tipos, nos, arestas, truncado, max_nos: MAX_NOS });
  });

  return r;
}
