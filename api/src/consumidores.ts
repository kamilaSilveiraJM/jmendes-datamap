import { Hono } from 'hono';
import type { AppEnv } from './tipos';
import { invalido, itemDeLista, tratarErro } from './validacao';
import { GRUPOS, grupoStatus } from './visao-geral';

/**
 * Consumidores (Etapa 9): vínculos consumidor ↔ informação para a tela Consumidores. Só leitura;
 * o cadastro fica no detalhe da informação (/indicadores/:id/consumidores).
 * Consumidor = área ou equipe/grupo. Consumir uma informação não dá permissão nem responsabilidade sobre ela.
 * Filtros: q (nome do consumidor), informacao (nome), consumidor_tipo (AREA/EQUIPE), forma_consumo,
 * area_id (área responsável pela informação), status (agrupado). Só informações ativas.
 */
export function rotasConsumidores() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);

  r.get('/', async (c) => {
    const db = c.env.DB;
    const filtros = ['i.ativo = 1'];
    const params: unknown[] = [];
    const q = c.req.query('q')?.trim();
    if (q) {
      filtros.push("COALESCE(a.nome, e.nome) LIKE '%' || ? || '%'");
      params.push(q);
    }
    const informacao = c.req.query('informacao')?.trim();
    if (informacao) {
      filtros.push("i.nome LIKE '%' || ? || '%'");
      params.push(informacao);
    }
    const tipo = c.req.query('consumidor_tipo');
    if (tipo) {
      if (tipo !== 'AREA' && tipo !== 'EQUIPE') throw invalido('consumidor_tipo_invalido');
      filtros.push(tipo === 'AREA' ? 'ic.area_id IS NOT NULL' : 'ic.equipe_id IS NOT NULL');
    }
    const forma = c.req.query('forma_consumo');
    if (forma) {
      filtros.push('ic.forma_consumo = ?');
      params.push(await itemDeLista(db, 'forma_consumo', forma, 'forma_consumo'));
    }
    const area = c.req.query('area_id');
    if (area) {
      filtros.push('i.area_id = ?');
      params.push(area);
    }
    const status = c.req.query('status');
    if (status) {
      if (!(GRUPOS as readonly string[]).includes(status)) throw invalido('status_invalido');
      filtros.push(`(${grupoStatus('i.status')}) = ?`);
      params.push(status);
    }
    const { results } = await db
      .prepare(
        `SELECT CASE WHEN ic.equipe_id IS NULL THEN 'AREA' ELSE 'EQUIPE' END AS consumidor_tipo,
           COALESCE(ic.area_id, ic.equipe_id) AS consumidor_id, COALESCE(a.nome, e.nome) AS consumidor_nome, e.tipo AS equipe_tipo,
           i.id AS indicador_id, i.nome AS informacao_nome, ai.nome AS informacao_area_nome, i.status, (${grupoStatus('i.status')}) AS status_grupo,
           ic.finalidade, ic.forma_consumo, ic.tipo_consumo, ic.frequencia
         FROM indicador_consumidor ic JOIN indicador i ON i.id = ic.indicador_id
         LEFT JOIN area a ON a.id = ic.area_id LEFT JOIN equipe e ON e.id = ic.equipe_id LEFT JOIN area ai ON ai.id = i.area_id
         WHERE ${filtros.join(' AND ')}
         ORDER BY COALESCE(a.nome, e.nome) COLLATE NOCASE, i.nome COLLATE NOCASE LIMIT 2000`,
      )
      .bind(...params)
      .all();
    return c.json(results);
  });

  return r;
}
