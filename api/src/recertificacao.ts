import { Hono } from 'hono';
import { exigirPerfil } from './auth';
import type { AppEnv } from './tipos';
import { tratarErro } from './validacao';

/**
 * Recertificação (decisão de 18/12/2026): relatório em Configurações, só para o Administrador.
 * Lista os registros ativos cuja última edição (`atualizado_em`) tem mais de 12 meses, em três grupos:
 * Informações, Dados e Fontes de dados (sistemas, planilhas e dashboards). Substitui a antiga revisão periódica.
 * Editar o registro atualiza a data e o tira da lista.
 */

const GRUPOS = {
  informacoes: [['INDICADOR', 'indicador']],
  dados: [['DADO', 'dado']],
  fontes: [
    ['SISTEMA', 'sistema'],
    ['PLANILHA', 'planilha'],
    ['RELATORIO', 'relatorio'],
  ],
} as const;

export const MESES_SEM_EDICAO = 12;

export function rotasRecertificacao() {
  const r = new Hono<AppEnv>();
  r.onError(tratarErro);
  r.use('*', exigirPerfil(['ADMIN']));

  r.get('/:grupo', async (c) => {
    const grupo = GRUPOS[c.req.param('grupo') as keyof typeof GRUPOS];
    if (!grupo) return c.json({ erro: 'nao_encontrado' }, 404);
    const partes = grupo.map(
      ([tipo, tabela]) =>
        `SELECT '${tipo}' AS tipo, t.id, t.nome, a.nome AS area_nome, t.atualizado_em
         FROM ${tabela} t LEFT JOIN area a ON a.id = t.area_id
         WHERE t.ativo = 1 AND t.atualizado_em < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-${MESES_SEM_EDICAO} months')`,
    );
    const { results } = await c.env.DB.prepare(`SELECT * FROM (${partes.join(' UNION ALL ')}) ORDER BY atualizado_em, nome COLLATE NOCASE LIMIT 5000`).all();
    return c.json(results);
  });

  return r;
}
