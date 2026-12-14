import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec(`INSERT INTO area (id, nome, tipo, parent_id) VALUES
    ('ger', 'Gerência de Pessoas', 'GERENCIA', NULL),
    ('rh', 'RH', 'AREA', 'ger'),
    ('ti', 'TI', 'AREA', NULL)`);
});

const pessoa = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;

describe('áreas: consulta (Etapa 5)', () => {
  it('lista as áreas ativas para qualquer usuário', async () => {
    const r = await amb.chamar('GET', '/areas', undefined, 'leitor');
    expect(r.status).toBe(200);
    expect(r.json.map((a: { id: string }) => a.id)).toEqual(['ger', 'rh', 'ti']);
  });

  it('visão da gerência inclui os ativos das áreas ligadas, totais e responsáveis', async () => {
    // Responsável fica no dado (14/12/2026): a Dona do RH responde pelo dado Admissões.
    await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'ger' });
    const dado = (await amb.chamar('POST', '/dados', { nome: 'Admissões', area_id: 'rh' })).json.id;
    await amb.chamar('POST', '/sistemas', { nome: 'ERP', area_id: 'ti' });
    await amb.darPerfil('dona', 'DONO', 'rh');
    const r1 = await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'DADO', ativo_id: dado, pessoa_id: pessoa('dona'), papel: 'DONO' });
    expect(r1.status, JSON.stringify(r1.json)).toBe(201);

    const g = await amb.chamar('GET', '/areas/ger/visao', undefined, 'leitor');
    expect(g.status).toBe(200);
    expect(g.json.area).toMatchObject({ nome: 'Gerência de Pessoas', tipo: 'GERENCIA' });
    expect(g.json.subareas.map((a: { id: string }) => a.id)).toEqual(['rh']);
    expect(g.json.ativos.map((a: { nome: string }) => a.nome)).toEqual(['Admissões', 'Turnover']);
    expect(g.json.totais).toEqual(expect.arrayContaining([{ tipo: 'DADO', total: 1 }, { tipo: 'INDICADOR', total: 1 }]));
    expect(g.json.responsaveis).toEqual([expect.objectContaining({ papeis: { DONO: 1 }, perfis: [] })]);

    const rh = await amb.chamar('GET', '/areas/rh/visao');
    expect(rh.json.area.gerencia_nome).toBe('Gerência de Pessoas');
    expect(rh.json.responsaveis).toEqual([expect.objectContaining({ papeis: { DONO: 1 }, perfis: ['DONO'] })]);
    expect(rh.json.responsaveis[0]).not.toHaveProperty('email');
  });

  it('área inexistente ou inativa: 404', async () => {
    amb.db.sql.exec("UPDATE area SET ativo = 0 WHERE id = 'ti'");
    expect((await amb.chamar('GET', '/areas/ti/visao')).status).toBe(404);
    expect((await amb.chamar('GET', '/areas/nao-existe/visao')).status).toBe(404);
  });
});
