import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { invalido, tratarErro } from './validacao';

/**
 * Visão geral (Etapa 6): números do catálogo para a página inicial. Qualquer usuário autenticado.
 * - Status agrupados como na tela (decisão de 08/12/2026): Submetido e Em revisão = EM_VALIDACAO;
 *   Publicado (e o legado Aprovado) = VALIDADA; Rascunho e Devolvido à parte. O fluxo não muda.
 * - Filtros: área responsável (`area_id`) e status agrupado (`status`), aplicados às informações;
 *   a área também filtra as fontes.
 * - Fontes de dados = Sistema, Planilha e Dashboard (tabela `relatorio`).
 * - Só nomes de itens e áreas; nenhum dado pessoal.
 */

/** Expressão SQL do status agrupado da tela, para a coluna informada. */
export const grupoStatus = (col = 'status') => `CASE ${col} WHEN 'PUBLICADO' THEN 'VALIDADA' WHEN 'APROVADO' THEN 'VALIDADA'
  WHEN 'SUBMETIDO' THEN 'EM_VALIDACAO' WHEN 'EM_REVISAO' THEN 'EM_VALIDACAO' ELSE ${col} END`;
const GRUPO_STATUS = grupoStatus();
export const GRUPOS = ['RASCUNHO', 'EM_VALIDACAO', 'DEVOLVIDO', 'VALIDADA'] as const;
const FONTES = [
  ['SISTEMA', 'sistema'],
  ['PLANILHA', 'planilha'],
  ['RELATORIO', 'relatorio'],
] as const;
const AMOSTRA = 3;

export function rotasVisaoGeral() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const db = c.env.DB;
    const area = c.req.query('area_id')?.trim() || '';
    const status = c.req.query('status')?.trim() || '';
    if (status && !(GRUPOS as readonly string[]).includes(status)) throw invalido('status_invalido');

    // Informações filtradas (CTE reaproveitada nas consultas).
    const filtros = ['ativo = 1'];
    const params: string[] = [];
    if (area) {
      filtros.push('area_id = ?');
      params.push(area);
    }
    if (status) {
      filtros.push(`(${GRUPO_STATUS}) = ?`);
      params.push(status);
    }
    const inf = `WITH inf AS (SELECT id, nome, area_id, atualizado_em, (${GRUPO_STATUS}) AS grupo FROM indicador WHERE ${filtros.join(' AND ')})`;
    const todas = <T>(sql: string, ...extra: string[]) =>
      db
        .prepare(sql)
        .bind(...params, ...extra)
        .all<T>()
        .then((x) => x.results);

    const porStatus = await todas<{ grupo: string; total: number }>(`${inf} SELECT grupo, COUNT(*) AS total FROM inf GROUP BY grupo`);
    const amostra = async (grupo: string) =>
      (await todas<{ nome: string }>(`${inf} SELECT nome FROM inf WHERE grupo = ? ORDER BY atualizado_em DESC LIMIT ${AMOSTRA}`, grupo)).map((x) => x.nome);
    const areas = await todas<{ nome: string }>(
      `${inf} SELECT DISTINCT a.nome FROM inf JOIN area a ON a.id = inf.area_id ORDER BY a.nome COLLATE NOCASE`,
    );
    const consumidores = await todas<{ nome: string }>(
      `${inf} SELECT DISTINCT COALESCE(a.nome, e.nome) AS nome FROM inf JOIN indicador_consumidor ic ON ic.indicador_id = inf.id
       LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id ORDER BY 1 COLLATE NOCASE`,
    );
    const recentes = await todas(
      `${inf} SELECT inf.id, inf.nome, a.nome AS area_nome, inf.grupo AS status_grupo FROM inf LEFT JOIN area a ON a.id = inf.area_id
       ORDER BY inf.atualizado_em DESC LIMIT 5`,
    );

    // Fontes por tipo (ativas e inativas), filtradas só pela área.
    const fontes = [];
    const inativas: string[] = [];
    for (const [tipo, tabela] of FONTES) {
      const onde = area ? 'WHERE area_id = ?' : '';
      const p = area ? [area] : [];
      const t = await db
        .prepare(`SELECT COALESCE(SUM(ativo), 0) AS ativas, COUNT(*) - COALESCE(SUM(ativo), 0) AS inativas FROM ${tabela} ${onde}`)
        .bind(...p)
        .first<{ ativas: number; inativas: number }>();
      fontes.push({ tipo, ativas: t?.ativas ?? 0, inativas: t?.inativas ?? 0 });
      const { results } = await db
        .prepare(`SELECT nome FROM ${tabela} WHERE ativo = 0 ${area ? 'AND area_id = ?' : ''} ORDER BY atualizado_em DESC LIMIT ${AMOSTRA}`)
        .bind(...p)
        .all<{ nome: string }>();
      inativas.push(...results.map((x) => x.nome));
    }
    const totalInativas = fontes.reduce((s, f) => s + f.inativas, 0);
    // Revisões periódicas vencidas (Etapa 11), de qualquer tipo de item, filtradas só pela área.
    const vencidas = (
      await db
        .prepare(`SELECT nome FROM vw_vencidos ${area ? 'WHERE area_id = ?' : ''} ORDER BY proxima_revisao`)
        .bind(...(area ? [area] : []))
        .all<{ nome: string }>()
    ).results;
    const contar = (g: string) => porStatus.find((x) => x.grupo === g)?.total ?? 0;

    return c.json({
      informacoes: { total: porStatus.reduce((s, x) => s + x.total, 0), por_status: Object.fromEntries(GRUPOS.map((g) => [g, contar(g)])) },
      fontes,
      areas_responsaveis: { total: areas.length, nomes: areas.slice(0, 5).map((a) => a.nome) },
      grupos_consumidores: { total: consumidores.length, nomes: consumidores.slice(0, 5).map((a) => a.nome) },
      atencao: {
        em_validacao: { total: contar('EM_VALIDACAO'), nomes: await amostra('EM_VALIDACAO') },
        devolvidas: { total: contar('DEVOLVIDO'), nomes: await amostra('DEVOLVIDO') },
        rascunho: { total: contar('RASCUNHO'), nomes: await amostra('RASCUNHO') },
        fontes_inativas: { total: totalInativas, nomes: inativas.slice(0, AMOSTRA) },
        revisoes_vencidas: { total: vencidas.length, nomes: vencidas.slice(0, AMOSTRA).map((v) => v.nome) },
      },
      recentes,
    });
  });

  return r;
}
