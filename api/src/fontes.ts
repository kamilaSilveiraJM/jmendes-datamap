import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { invalido, naoEncontrado, tratarErro } from './validacao';
import { GRUPOS, grupoStatus } from './visao-geral';

/**
 * Fontes de dados (Etapa 8): Sistema, Planilha e Dashboard numa lista só, e os vínculos de cada fonte.
 * - Só leitura; o cadastro e o fluxo continuam nas rotas de cada tipo (/sistemas, /planilhas, /dashboards).
 * - Contagens só com dados e informações ativos. A informação chega à fonte pelos dados dela
 *   (indicador_dado) ou pelo vínculo direto (planilha e dashboard).
 * - Consulta: qualquer usuário autenticado, como nas demais listas.
 */

export const TIPOS_FONTE = ['SISTEMA', 'PLANILHA', 'RELATORIO'] as const;
type TipoFonte = (typeof TIPOS_FONTE)[number];

const TABELA: Record<TipoFonte, string> = { SISTEMA: 'sistema', PLANILHA: 'planilha', RELATORIO: 'relatorio' };

/** Dados ativos de cada fonte (fda) e informações ativas ligadas a ela (fia). */
const CTE = `WITH fd AS (
    SELECT 'SISTEMA' AS tipo, sistema_id AS fonte_id, dado_id FROM dado_sistema
    UNION SELECT 'PLANILHA', planilha_id, dado_id FROM dado_planilha
    UNION SELECT 'RELATORIO', relatorio_id, dado_id FROM relatorio_dado),
  fda AS (SELECT fd.tipo, fd.fonte_id, fd.dado_id FROM fd JOIN dado d ON d.id = fd.dado_id AND d.ativo = 1),
  fi AS (
    SELECT fda.tipo, fda.fonte_id, x.indicador_id FROM fda JOIN indicador_dado x ON x.dado_id = fda.dado_id
    UNION SELECT 'PLANILHA', planilha_id, indicador_id FROM indicador_planilha
    UNION SELECT 'RELATORIO', relatorio_id, indicador_id FROM indicador_relatorio
    UNION SELECT 'SISTEMA', sistema_id, indicador_id FROM indicador_sistema),
  fia AS (SELECT fi.tipo, fi.fonte_id, fi.indicador_id FROM fi JOIN indicador i ON i.id = fi.indicador_id AND i.ativo = 1)`;

const FONTES = `SELECT 'SISTEMA' AS tipo, id, nome, finalidade AS descricao, area_id, criticidade, fabricante AS detalhe, status, ativo FROM sistema
  UNION ALL SELECT 'PLANILHA', id, nome, finalidade, area_id, criticidade, NULL, status, ativo FROM planilha
  UNION ALL SELECT 'RELATORIO', r.id, r.nome, r.finalidade, r.area_id, r.criticidade, s.nome, r.status, r.ativo
    FROM relatorio r LEFT JOIN sistema s ON s.id = r.sistema_id`;

function lerTipo(v: string | undefined): TipoFonte {
  if (!v || !(TIPOS_FONTE as readonly string[]).includes(v)) throw invalido('tipo_invalido');
  return v as TipoFonte;
}

const lista = (v: unknown) => (typeof v === 'string' ? (JSON.parse(v) as unknown[]) : []);

export function rotasFontes() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const filtros: string[] = [];
    const params: unknown[] = [];
    const tipo = c.req.query('tipo');
    if (tipo) {
      filtros.push('f.tipo = ?');
      params.push(lerTipo(tipo));
    }
    const area = c.req.query('area_id');
    if (area) {
      filtros.push('f.area_id = ?');
      params.push(area);
    }
    const status = c.req.query('status');
    if (status) {
      if (!(GRUPOS as readonly string[]).includes(status)) throw invalido('status_invalido');
      filtros.push(`(${grupoStatus('f.status')}) = ?`);
      params.push(status);
    }
    if (c.req.query('ativo') !== 'todos') filtros.push('f.ativo = 1');
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("f.nome LIKE '%' || ? || '%'");
      params.push(q);
    }
    const dado = c.req.query('dado')?.trim();
    if (dado) {
      filtros.push("EXISTS (SELECT 1 FROM fda JOIN dado d ON d.id = fda.dado_id WHERE fda.tipo = f.tipo AND fda.fonte_id = f.id AND d.nome LIKE '%' || ? || '%')");
      params.push(dado);
    }
    const informacao = c.req.query('informacao')?.trim();
    if (informacao) {
      filtros.push(
        "EXISTS (SELECT 1 FROM fia JOIN indicador i ON i.id = fia.indicador_id WHERE fia.tipo = f.tipo AND fia.fonte_id = f.id AND i.nome LIKE '%' || ? || '%')",
      );
      params.push(informacao);
    }
    const { results } = await c.env.DB.prepare(
      `${CTE}
       SELECT f.tipo, f.id, f.nome, f.descricao, f.area_id, a.nome AS area_nome, f.criticidade, f.detalhe, f.status,
         (${grupoStatus('f.status')}) AS status_grupo, f.ativo,
         (SELECT COUNT(*) FROM fda WHERE fda.tipo = f.tipo AND fda.fonte_id = f.id) AS n_dados,
         (SELECT COUNT(*) FROM fia WHERE fia.tipo = f.tipo AND fia.fonte_id = f.id) AS n_informacoes
       FROM (${FONTES}) f LEFT JOIN area a ON a.id = f.area_id
       ${filtros.length ? `WHERE ${filtros.join(' AND ')}` : ''}
       ORDER BY f.nome COLLATE NOCASE, f.tipo LIMIT 1000`,
    )
      .bind(...params)
      .all();
    return c.json(results);
  });

  /** Vínculos da fonte: dado × módulo de origem × responsável pela atualização × informações; consumidores das informações. */
  r.get('/:tipo/:id/vinculos', async (c) => {
    const db = c.env.DB;
    const tipo = lerTipo(c.req.param('tipo'));
    const id = c.req.param('id');
    if (!(await db.prepare(`SELECT 1 FROM ${TABELA[tipo]} WHERE id = ?`).bind(id).first())) throw naoEncontrado();

    const informacoesDoDado = `(SELECT json_group_array(json_object('id', i.id, 'nome', i.nome)) FROM indicador_dado y
      JOIN indicador i ON i.id = y.indicador_id AND i.ativo = 1 WHERE y.dado_id = d.id)`;
    const responsavelDoDado = (papel: string) => `(SELECT group_concat(p.nome, '; ') FROM ativo_responsavel r JOIN pessoa p ON p.id = r.pessoa_id
      WHERE r.tipo_ativo = 'DADO' AND r.ativo_id = d.id AND r.papel = '${papel}')`;
    const doDado = `d.descricao, ${responsavelDoDado('DONO')} AS dono_nome, ${responsavelDoDado('CURADOR')} AS curador_nome`;
    const dadosSql =
      tipo === 'SISTEMA'
        ? `SELECT d.id AS dado_id, d.nome, ${doDado}, d.status, d.ativo, x.papel, x.fonte_oficial, x.modulo_id, m.nome AS modulo_nome,
             x.responsavel_atualizacao_id, x.responsavel_atualizacao_equipe_id, COALESCE(p.nome, eq.nome) AS responsavel_atualizacao_nome,
             ${informacoesDoDado} AS informacoes
           FROM dado_sistema x JOIN dado d ON d.id = x.dado_id
           LEFT JOIN sistema_modulo m ON m.id = x.modulo_id LEFT JOIN pessoa p ON p.id = x.responsavel_atualizacao_id
           LEFT JOIN equipe eq ON eq.id = x.responsavel_atualizacao_equipe_id
           WHERE x.sistema_id = ?
           ORDER BY d.nome COLLATE NOCASE, CASE x.papel WHEN 'ORIGEM' THEN 1 WHEN 'DESTINO' THEN 2 ELSE 3 END`
        : `SELECT d.id AS dado_id, d.nome, ${doDado}, d.status, d.ativo, NULL AS papel, 0 AS fonte_oficial, NULL AS modulo_id, NULL AS modulo_nome,
             NULL AS responsavel_atualizacao_id, NULL AS responsavel_atualizacao_equipe_id, NULL AS responsavel_atualizacao_nome, ${informacoesDoDado} AS informacoes
           FROM ${tipo === 'PLANILHA' ? 'dado_planilha' : 'relatorio_dado'} x JOIN dado d ON d.id = x.dado_id
           WHERE x.${tipo === 'PLANILHA' ? 'planilha_id' : 'relatorio_id'} = ? ORDER BY d.nome COLLATE NOCASE`;
    const dados = (await db.prepare(dadosSql).bind(id).all<Record<string, unknown>>()).results.map((d) => ({ ...d, informacoes: lista(d.informacoes) }));

    const { results: informacoes } = await db
      .prepare(
        `${CTE} SELECT i.id, i.nome, a.nome AS area_nome, (${grupoStatus('i.status')}) AS status_grupo
         FROM fia JOIN indicador i ON i.id = fia.indicador_id LEFT JOIN area a ON a.id = i.area_id
         WHERE fia.tipo = ? AND fia.fonte_id = ? ORDER BY i.nome COLLATE NOCASE`,
      )
      .bind(tipo, id)
      .all();
    const { results: consumidores } = await db
      .prepare(
        `${CTE} SELECT DISTINCT COALESCE(a.id, e.id) AS id, COALESCE(a.nome, e.nome) AS nome FROM fia
         JOIN indicador_consumidor ic ON ic.indicador_id = fia.indicador_id
         LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id
         WHERE fia.tipo = ? AND fia.fonte_id = ? ORDER BY 2 COLLATE NOCASE`,
      )
      .bind(tipo, id)
      .all();
    return c.json({ dados, informacoes, consumidores });
  });

  return r;
}
