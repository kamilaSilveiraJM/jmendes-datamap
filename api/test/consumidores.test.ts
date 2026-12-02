import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ind: string;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro'), ('ops', 'Operações')");
  amb.db.sql.exec("INSERT INTO area (id, nome, ativo) VALUES ('velha', 'Área antiga', 0)");
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
});

const base = () => `/indicadores/${ind}/consumidores`;
const incluir = (corpo: Record<string, unknown>, oid?: string) => amb.chamar('POST', base(), corpo, oid);

describe('áreas consumidoras (RF-IND-003)', () => {
  it('inclui com tipo e frequência, lista com nome da área e audita', async () => {
    const r = await incluir({ area_id: 'fin', tipo_consumo: 'GERENCIAL', frequencia: 'MENSAL' });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ area_id: 'fin', area_nome: 'Financeiro', frequencia: 'MENSAL' });
    expect((await amb.chamar('GET', base(), undefined, 'leitor')).json).toHaveLength(1);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'INDICADOR_CONSUMIDOR'").all()).toEqual([{ acao: 'INCLUSAO' }]);
  });

  it('área não se repete no mesmo indicador (RN-IND-007)', async () => {
    await incluir({ area_id: 'fin' });
    expect((await incluir({ area_id: 'fin' })).status).toBe(409);
  });

  it.each([
    ['sem área', {}],
    ['área inexistente', { area_id: 'nao' }],
    ['área inativa', { area_id: 'velha' }],
    ['tipo de consumo fora da lista', { area_id: 'fin', tipo_consumo: 'QUALQUER' }],
    ['frequência fora da lista', { area_id: 'fin', frequencia: 'HORARIA' }],
  ])('recusa %s', async (_, corpo) => {
    expect((await incluir(corpo)).status).toBe(400);
  });

  it('altera tipo/frequência e remove, com auditoria', async () => {
    await incluir({ area_id: 'fin' });
    const r = await amb.chamar('PUT', `${base()}/fin`, { frequencia: 'SEMANAL' });
    expect(r.json.frequencia).toBe('SEMANAL');
    expect((await amb.chamar('DELETE', `${base()}/fin`)).status).toBe(204);
    expect((await amb.chamar('DELETE', `${base()}/fin`)).status).toBe(404);
    const acoes = amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'INDICADOR_CONSUMIDOR' ORDER BY em").all();
    expect(acoes.map((a) => a.acao)).toEqual(['INCLUSAO', 'ALTERACAO', 'EXCLUSAO']);
  });

  it('só quem edita o indicador altera os consumidores', async () => {
    expect((await incluir({ area_id: 'fin' }, 'leitor')).status).toBe(403);
    // Curador do Financeiro (área consumidora) não altera indicador do RH.
    await amb.darPerfil('cur-fin', 'CURADOR', 'fin');
    expect((await incluir({ area_id: 'fin' }, 'cur-fin')).status).toBe(403);
    await amb.darPerfil('cur-rh', 'CURADOR', 'rh');
    expect((await incluir({ area_id: 'fin' }, 'cur-rh')).status).toBe(201);
  });

  it('indicador em fluxo ou publicado não muda consumidores', async () => {
    amb.db.sql.exec(`UPDATE indicador SET status = 'PUBLICADO' WHERE id = '${ind}'`);
    expect((await incluir({ area_id: 'fin' })).status).toBe(409);
  });

  it('404 para indicador inexistente', async () => {
    expect((await amb.chamar('GET', '/indicadores/nao/consumidores')).status).toBe(404);
    expect((await amb.chamar('POST', '/indicadores/nao/consumidores', { area_id: 'fin' })).status).toBe(404);
  });

  it('pesquisa indicadores por área consumidora', async () => {
    await amb.chamar('POST', '/indicadores', { nome: 'Margem', area_id: 'fin' });
    await incluir({ area_id: 'ops' });
    const r = await amb.chamar('GET', '/indicadores?consumidor_area_id=ops');
    expect(r.json.map((i: { nome: string }) => i.nome)).toEqual(['Turnover']);
    expect((await amb.chamar('GET', '/indicadores?consumidor_area_id=fin')).json).toHaveLength(0);
  });
});
