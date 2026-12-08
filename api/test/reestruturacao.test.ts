import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
beforeEach(async () => {
  amb = await criarAmbiente();
});

describe('reestruturação dos módulos (migration 0012)', () => {
  it('remove processo, integração e regra do banco, sem quebrar as views', () => {
    const tabelas = amb.db.sql
      .prepare(
        "SELECT name FROM sqlite_master WHERE name IN ('processo','integracao','regra','indicador_processo','sistema_processo','dado_integracao','regra_vinculo')",
      )
      .all();
    expect(tabelas).toEqual([]);
    const colunas = (t: string) => (amb.db.sql.prepare(`SELECT name FROM pragma_table_info('${t}')`).all() as { name: string }[]).map((c) => c.name);
    expect(colunas('dado')).not.toContain('processo_id');
    expect(colunas('oportunidade')).not.toContain('processo_id');
    for (const v of ['vw_grafo_nos', 'vw_grafo_arestas', 'vw_dashboard_resumo', 'vw_vencidos'])
      expect(() => amb.db.sql.prepare(`SELECT * FROM ${v}`).all()).not.toThrow();
  });

  it('a API recusa os tipos removidos', async () => {
    expect((await amb.chamar('GET', '/responsaveis?tipo_ativo=PROCESSO&ativo_id=x')).status).toBe(400);
    expect((await amb.chamar('GET', '/grafo/INTEGRACAO/x')).status).toBe(400);
  });
});
