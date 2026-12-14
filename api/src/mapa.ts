import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { naoEncontrado, tratarErro } from './validacao';
import { grupoStatus } from './visao-geral';

/**
 * Mapa de rastreabilidade de uma informação (Etapa 10, #30). Qualquer usuário autenticado consulta.
 * Informação ao centro: dados que a compõem (só ativos) com as fontes de cada dado (sistema com papel, módulo de
 * origem e quem atualiza; planilha; dashboard), quem tem o papel Atualização do dado, fontes ligadas direto à
 * informação, responsáveis e consumidores (área ou equipe, com finalidade e forma de consumo).
 * Só metadados e nomes (sem e-mail). Fontes inativas não aparecem.
 */

type Linha = Record<string, unknown>;
const json = <T>(v: unknown): T[] => (typeof v === 'string' ? (JSON.parse(v) as T[]) : []);

export function rotasMapa() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/informacao/:id', async (c) => {
    const db = c.env.DB;
    const id = c.req.param('id');
    const informacao = await db
      .prepare(
        `SELECT i.id, i.nome, i.descricao, i.area_id, a.nome AS area_nome, i.criticidade, i.status, (${grupoStatus('i.status')}) AS status_grupo
         FROM indicador i LEFT JOIN area a ON a.id = i.area_id WHERE i.id = ? AND i.ativo = 1`,
      )
      .bind(id)
      .first();
    if (!informacao) throw naoEncontrado();

    const nomeResp = 'COALESCE(p.nome, e.nome)';
    const { results: dados } = await db
      .prepare(
        `SELECT d.id, d.nome, a.nome AS area_nome, d.criticidade, d.lgpd, d.status, (${grupoStatus('d.status')}) AS status_grupo,
           (SELECT json_group_array(json_object('tipo', 'SISTEMA', 'id', s.id, 'nome', s.nome, 'papel', x.papel, 'fonte_oficial', x.fonte_oficial,
              'modulo', m.nome, 'atualizacao', COALESCE(pa.nome, ea.nome)))
            FROM dado_sistema x JOIN sistema s ON s.id = x.sistema_id AND s.ativo = 1
            LEFT JOIN sistema_modulo m ON m.id = x.modulo_id
            LEFT JOIN pessoa pa ON pa.id = x.responsavel_atualizacao_id LEFT JOIN equipe ea ON ea.id = x.responsavel_atualizacao_equipe_id
            WHERE x.dado_id = d.id) AS sistemas,
           (SELECT json_group_array(json_object('tipo', 'PLANILHA', 'id', pl.id, 'nome', pl.nome))
            FROM dado_planilha y JOIN planilha pl ON pl.id = y.planilha_id AND pl.ativo = 1 WHERE y.dado_id = d.id) AS planilhas,
           (SELECT json_group_array(json_object('tipo', 'RELATORIO', 'id', rl.id, 'nome', rl.nome))
            FROM relatorio_dado z JOIN relatorio rl ON rl.id = z.relatorio_id AND rl.ativo = 1 WHERE z.dado_id = d.id) AS dashboards,
           (SELECT json_group_array(${nomeResp}) FROM ativo_responsavel r
            LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN equipe e ON e.id = r.equipe_id
            WHERE r.tipo_ativo = 'DADO' AND r.ativo_id = d.id AND r.papel = 'ATUALIZACAO') AS atualizacao
         FROM indicador_dado x JOIN dado d ON d.id = x.dado_id AND d.ativo = 1 LEFT JOIN area a ON a.id = d.area_id
         WHERE x.indicador_id = ? ORDER BY d.nome COLLATE NOCASE`,
      )
      .bind(id)
      .all<Linha>();

    const { results: fontesDiretas } = await db
      .prepare(
        `SELECT 'PLANILHA' AS tipo, pl.id, pl.nome FROM indicador_planilha x JOIN planilha pl ON pl.id = x.planilha_id AND pl.ativo = 1 WHERE x.indicador_id = ?1
         UNION ALL SELECT 'RELATORIO', rl.id, rl.nome FROM indicador_relatorio x JOIN relatorio rl ON rl.id = x.relatorio_id AND rl.ativo = 1 WHERE x.indicador_id = ?1
         UNION ALL SELECT 'SISTEMA', s.id, s.nome FROM indicador_sistema x JOIN sistema s ON s.id = x.sistema_id AND s.ativo = 1 WHERE x.indicador_id = ?1
         ORDER BY 3 COLLATE NOCASE`,
      )
      .bind(id)
      .all();

    const { results: responsaveis } = await db
      .prepare(
        `SELECT r.papel, ${nomeResp} AS nome, CASE WHEN r.equipe_id IS NULL THEN 'PESSOA' ELSE 'EQUIPE' END AS responsavel_tipo
         FROM ativo_responsavel r LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN equipe e ON e.id = r.equipe_id
         WHERE r.tipo_ativo = 'INDICADOR' AND r.ativo_id = ?
         ORDER BY CASE r.papel WHEN 'DONO' THEN 1 WHEN 'CURADOR' THEN 2 ELSE 3 END, 2 COLLATE NOCASE`,
      )
      .bind(id)
      .all();

    const { results: consumidores } = await db
      .prepare(
        `SELECT CASE WHEN ic.equipe_id IS NULL THEN 'AREA' ELSE 'EQUIPE' END AS tipo, COALESCE(ic.area_id, ic.equipe_id) AS id,
           COALESCE(a.nome, e.nome) AS nome, e.tipo AS equipe_tipo, ic.finalidade, ic.forma_consumo, lf.rotulo AS forma_consumo_rotulo
         FROM indicador_consumidor ic LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id
         LEFT JOIN config_lista lf ON lf.lista = 'forma_consumo' AND lf.codigo = ic.forma_consumo
         WHERE ic.indicador_id = ? ORDER BY 3 COLLATE NOCASE`,
      )
      .bind(id)
      .all();

    return c.json({
      informacao,
      dados: dados.map(({ sistemas, planilhas, dashboards, atualizacao, ...d }) => ({
        ...d,
        fontes: [...json(sistemas), ...json(planilhas), ...json(dashboards)],
        atualizacao: json<string | null>(atualizacao).filter(Boolean),
      })),
      fontes_diretas: fontesDiretas,
      responsaveis,
      consumidores,
    });
  });

  /**
   * Grafo completo (só ativos) para o mapa mental: o navegador monta o fluxo a partir de qualquer recurso
   * (responsável, informação, origem, dado ou consumidor). Nomes e ids apenas, sem e-mail.
   */
  r.get('/grafo', async (c) => {
    const db = c.env.DB;
    const nomeResp = 'COALESCE(p.nome, e.nome)';
    const [informacoes, dados, fontes, responsaveis, consumidores, infoDado, dadoFonte, infoFonte] = await Promise.all([
      db
        .prepare(
          `SELECT i.id, i.nome, i.descricao, a.nome AS area_nome, i.criticidade, i.status
           FROM indicador i LEFT JOIN area a ON a.id = i.area_id WHERE i.ativo = 1 ORDER BY i.nome COLLATE NOCASE`,
        )
        .all(),
      db
        .prepare(
          `SELECT d.id, d.nome, a.nome AS area_nome, d.criticidade, d.lgpd, d.status,
             (SELECT json_group_array(${nomeResp}) FROM ativo_responsavel r LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN equipe e ON e.id = r.equipe_id
              WHERE r.tipo_ativo = 'DADO' AND r.ativo_id = d.id AND r.papel = 'ATUALIZACAO') AS atualizacao
           FROM dado d LEFT JOIN area a ON a.id = d.area_id WHERE d.ativo = 1 ORDER BY d.nome COLLATE NOCASE`,
        )
        .all<Linha>(),
      db
        .prepare(
          `SELECT 'SISTEMA' AS tipo, id, nome FROM sistema WHERE ativo = 1
           UNION ALL SELECT 'PLANILHA', id, nome FROM planilha WHERE ativo = 1
           UNION ALL SELECT 'RELATORIO', id, nome FROM relatorio WHERE ativo = 1
           ORDER BY 3 COLLATE NOCASE`,
        )
        .all(),
      db
        .prepare(
          `SELECT r.ativo_id AS info_id, r.papel, CASE WHEN r.equipe_id IS NULL THEN 'PESSOA' ELSE 'EQUIPE' END AS tipo,
             COALESCE(r.pessoa_id, r.equipe_id) AS id, ${nomeResp} AS nome
           FROM ativo_responsavel r JOIN indicador i ON i.id = r.ativo_id AND i.ativo = 1
           LEFT JOIN pessoa p ON p.id = r.pessoa_id LEFT JOIN equipe e ON e.id = r.equipe_id
           WHERE r.tipo_ativo = 'INDICADOR' AND ${nomeResp} IS NOT NULL
           ORDER BY CASE r.papel WHEN 'DONO' THEN 1 WHEN 'CURADOR' THEN 2 ELSE 3 END, 5 COLLATE NOCASE`,
        )
        .all(),
      db
        .prepare(
          `SELECT ic.indicador_id AS info_id, CASE WHEN ic.equipe_id IS NULL THEN 'AREA' ELSE 'EQUIPE' END AS tipo,
             COALESCE(ic.area_id, ic.equipe_id) AS id, COALESCE(a.nome, e.nome) AS nome, e.tipo AS equipe_tipo,
             ic.finalidade, lf.rotulo AS forma_consumo_rotulo
           FROM indicador_consumidor ic JOIN indicador i ON i.id = ic.indicador_id AND i.ativo = 1
           LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id
           LEFT JOIN config_lista lf ON lf.lista = 'forma_consumo' AND lf.codigo = ic.forma_consumo
           WHERE COALESCE(a.nome, e.nome) IS NOT NULL ORDER BY 4 COLLATE NOCASE`,
        )
        .all(),
      db
        .prepare(
          `SELECT x.indicador_id AS info_id, x.dado_id FROM indicador_dado x
           JOIN indicador i ON i.id = x.indicador_id AND i.ativo = 1 JOIN dado d ON d.id = x.dado_id AND d.ativo = 1`,
        )
        .all(),
      db
        .prepare(
          `SELECT x.dado_id, 'SISTEMA' AS tipo, s.id, x.papel, x.fonte_oficial, m.nome AS modulo, COALESCE(pa.nome, ea.nome) AS atualizacao
           FROM dado_sistema x JOIN dado d ON d.id = x.dado_id AND d.ativo = 1 JOIN sistema s ON s.id = x.sistema_id AND s.ativo = 1
           LEFT JOIN sistema_modulo m ON m.id = x.modulo_id
           LEFT JOIN pessoa pa ON pa.id = x.responsavel_atualizacao_id LEFT JOIN equipe ea ON ea.id = x.responsavel_atualizacao_equipe_id
           UNION ALL SELECT y.dado_id, 'PLANILHA', pl.id, NULL, NULL, NULL, NULL
           FROM dado_planilha y JOIN dado d ON d.id = y.dado_id AND d.ativo = 1 JOIN planilha pl ON pl.id = y.planilha_id AND pl.ativo = 1
           UNION ALL SELECT z.dado_id, 'RELATORIO', rl.id, NULL, NULL, NULL, NULL
           FROM relatorio_dado z JOIN dado d ON d.id = z.dado_id AND d.ativo = 1 JOIN relatorio rl ON rl.id = z.relatorio_id AND rl.ativo = 1`,
        )
        .all(),
      db
        .prepare(
          `SELECT x.indicador_id AS info_id, 'PLANILHA' AS tipo, pl.id FROM indicador_planilha x JOIN indicador i ON i.id = x.indicador_id AND i.ativo = 1 JOIN planilha pl ON pl.id = x.planilha_id AND pl.ativo = 1
           UNION ALL SELECT x.indicador_id, 'RELATORIO', rl.id FROM indicador_relatorio x JOIN indicador i ON i.id = x.indicador_id AND i.ativo = 1 JOIN relatorio rl ON rl.id = x.relatorio_id AND rl.ativo = 1
           UNION ALL SELECT x.indicador_id, 'SISTEMA', s.id FROM indicador_sistema x JOIN indicador i ON i.id = x.indicador_id AND i.ativo = 1 JOIN sistema s ON s.id = x.sistema_id AND s.ativo = 1`,
        )
        .all(),
    ]);
    return c.json({
      informacoes: informacoes.results,
      dados: dados.results.map(({ atualizacao, ...d }) => ({ ...d, atualizacao: json<string | null>(atualizacao).filter(Boolean) })),
      fontes: fontes.results,
      responsaveis: responsaveis.results,
      consumidores: consumidores.results,
      info_dado: infoDado.results,
      dado_fonte: dadoFonte.results,
      info_fonte: infoFonte.results,
    });
  });

  return r;
}
