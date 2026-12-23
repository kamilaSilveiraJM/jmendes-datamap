import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { tratarErro } from './validacao';

/**
 * Visão geral (Etapa 6): números do catálogo para a página inicial. Qualquer usuário autenticado.
 * - Filtros: área responsável (`area_id`), aplicada às informações ativas, aos dados, às fontes e às oportunidades;
 *   categoria da informação (`categoria`) e consumidor (`consumidor`, TIPO:id com AREA ou EQUIPE), só às informações.
 *   Sem agrupamento por status nem pontos de atenção (retirados em 18/12/2026, com o fluxo de aprovação).
 * - Dados e Oportunidades (Backlog) entram nos números; oportunidade incompleta é a sem categoria ou sem área.
 * - Fontes de dados = Sistema, Planilha e Dashboard (tabela `relatorio`).
 * - Só nomes de itens e áreas; nenhum dado pessoal.
 */

/** Expressão SQL do status agrupado da tela, para a coluna informada. */
export const grupoStatus = (col = 'status') => `CASE ${col} WHEN 'PUBLICADO' THEN 'VALIDADA' WHEN 'APROVADO' THEN 'VALIDADA'
  WHEN 'SUBMETIDO' THEN 'EM_VALIDACAO' WHEN 'EM_REVISAO' THEN 'EM_VALIDACAO' ELSE ${col} END`;
export const GRUPOS = ['RASCUNHO', 'EM_VALIDACAO', 'DEVOLVIDO', 'VALIDADA'] as const;
const FONTES = [
  ['SISTEMA', 'sistema'],
  ['PLANILHA', 'planilha'],
  ['RELATORIO', 'relatorio'],
] as const;

export function rotasVisaoGeral() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const db = c.env.DB;
    const area = c.req.query('area_id')?.trim() || '';
    const categoria = c.req.query('categoria')?.trim() || '';
    const [tipoCons, idCons] = (c.req.query('consumidor')?.trim() || '').split(':');

    // Informações filtradas (CTE reaproveitada nas consultas).
    const filtros = ['ativo = 1'];
    const params: string[] = [];
    if (area) {
      filtros.push('area_id = ?');
      params.push(area);
    }
    if (categoria) {
      filtros.push('categoria = ?');
      params.push(categoria);
    }
    if (idCons && (tipoCons === 'AREA' || tipoCons === 'EQUIPE')) {
      filtros.push(`EXISTS (SELECT 1 FROM indicador_consumidor ic WHERE ic.indicador_id = indicador.id AND ic.${tipoCons === 'EQUIPE' ? 'equipe_id' : 'area_id'} = ?)`);
      params.push(idCons);
    }
    const inf = `WITH inf AS (SELECT id, nome, area_id, categoria, atualizado_em FROM indicador WHERE ${filtros.join(' AND ')})`;
    const todas = <T>(sql: string, ...extra: string[]) =>
      db
        .prepare(sql)
        .bind(...params, ...extra)
        .all<T>()
        .then((x) => x.results);

    const total = await todas<{ n: number }>(`${inf} SELECT COUNT(*) AS n FROM inf`);
    const areas = await todas<{ nome: string }>(
      `${inf} SELECT DISTINCT a.nome FROM inf JOIN area a ON a.id = inf.area_id ORDER BY a.nome COLLATE NOCASE`,
    );
    const consumidores = await todas<{ nome: string }>(
      `${inf} SELECT DISTINCT COALESCE(a.nome, e.nome) AS nome FROM inf JOIN indicador_consumidor ic ON ic.indicador_id = inf.id
       LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id ORDER BY 1 COLLATE NOCASE`,
    );
    const recentes = await todas(
      `${inf} SELECT inf.id, inf.nome, inf.categoria, a.nome AS area_nome FROM inf LEFT JOIN area a ON a.id = inf.area_id
       ORDER BY inf.atualizado_em DESC LIMIT 5`,
    );

    const porCategoria = await todas<{ categoria: string | null; n: number }>(
      `${inf} SELECT categoria, COUNT(*) AS n FROM inf GROUP BY categoria ORDER BY n DESC`,
    );

    // Dados ativos e oportunidades (área efetiva = a da informação, ou a escolhida na própria oportunidade).
    const dadosTotal = await db
      .prepare(`SELECT COUNT(*) AS n FROM dado WHERE ativo = 1${area ? ' AND area_id = ?' : ''}`)
      .bind(...(area ? [area] : []))
      .first<{ n: number }>();
    const op = await db
      .prepare(
        `SELECT COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN COALESCE(i.categoria, o.categoria) IS NULL OR COALESCE(i.area_id, o.area_id) IS NULL THEN 1 ELSE 0 END), 0) AS incompletas
         FROM oportunidade o LEFT JOIN indicador i ON i.id = o.indicador_id${area ? ' WHERE COALESCE(i.area_id, o.area_id) = ?' : ''}`,
      )
      .bind(...(area ? [area] : []))
      .first<{ total: number; incompletas: number }>();

    // Fontes por tipo (ativas e inativas), filtradas só pela área.
    const fontes = [];
    for (const [tipo, tabela] of FONTES) {
      const onde = area ? 'WHERE area_id = ?' : '';
      const p = area ? [area] : [];
      const t = await db
        .prepare(`SELECT COALESCE(SUM(ativo), 0) AS ativas, COUNT(*) - COALESCE(SUM(ativo), 0) AS inativas FROM ${tabela} ${onde}`)
        .bind(...p)
        .first<{ ativas: number; inativas: number }>();
      fontes.push({ tipo, ativas: t?.ativas ?? 0, inativas: t?.inativas ?? 0 });
    }

    return c.json({
      informacoes: { total: total[0]?.n ?? 0 },
      informacoes_por_categoria: porCategoria,
      dados: { total: dadosTotal?.n ?? 0 },
      oportunidades: { total: op?.total ?? 0, incompletas: op?.incompletas ?? 0 },
      fontes,
      areas_responsaveis: { total: areas.length, nomes: areas.slice(0, 5).map((a) => a.nome) },
      grupos_consumidores: { total: consumidores.length, nomes: consumidores.slice(0, 5).map((a) => a.nome) },
      recentes,
    });
  });

  return r;
}
