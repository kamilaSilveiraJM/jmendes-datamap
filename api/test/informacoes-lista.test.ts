import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec(`INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dir', 'Diretoria');
    INSERT INTO indicador (id, nome, area_id, status) VALUES ('i1', 'Efetivo', 'rh', 'PUBLICADO'), ('i2', 'Turnover', 'rh', 'SUBMETIDO');
    INSERT INTO dado (id, nome, area_id) VALUES ('d1', 'Matrícula', 'rh'), ('d2', 'Lotação', 'rh');
    INSERT INTO dado (id, nome, area_id, ativo) VALUES ('d3', 'Antigo', 'rh', 0);
    INSERT INTO indicador_dado (indicador_id, dado_id) VALUES ('i1', 'd1'), ('i1', 'd2'), ('i1', 'd3');
    INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES ('i1', 'dir')`);
});

describe('lista de informações (Etapa 7)', () => {
  it('traz status agrupado, nº de dados ativos e nomes dos consumidores', async () => {
    const r = await amb.chamar('GET', '/indicadores', undefined, 'leitor');
    expect(r.json).toEqual([
      expect.objectContaining({ nome: 'Efetivo', status_grupo: 'VALIDADA', n_dados: 2, consumidores_nomes: 'Diretoria' }),
      expect.objectContaining({ nome: 'Turnover', status_grupo: 'EM_VALIDACAO', n_dados: 0, consumidores_nomes: null }),
    ]);
  });

  it('filtra pelo status agrupado e recusa valor fora da lista', async () => {
    const r = await amb.chamar('GET', '/indicadores?status=EM_VALIDACAO');
    expect(r.json.map((i: { nome: string }) => i.nome)).toEqual(['Turnover']);
    expect((await amb.chamar('GET', '/indicadores?status=PUBLICADO')).status).toBe(400);
  });

  it('grava categoria e classificação das listas controladas e recusa código fora da lista', async () => {
    const corpo = { nome: 'Headcount', area_id: 'rh', categoria: 'ESTRUTURA_ORGANIZACIONAL', classificacao: 'INDICADOR' };
    const r = await amb.chamar('POST', '/indicadores', corpo);
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ categoria: 'ESTRUTURA_ORGANIZACIONAL', classificacao: 'INDICADOR' });
    const put = await amb.chamar('PUT', `/indicadores/${r.json.id}`, { ...corpo, categoria: 'REMUNERACAO', classificacao: null });
    expect(put.json).toMatchObject({ categoria: 'REMUNERACAO', classificacao: null });
    expect((await amb.chamar('POST', '/indicadores', { ...corpo, nome: 'Outra', categoria: 'INEXISTENTE' })).status).toBe(400);
    expect((await amb.chamar('POST', '/indicadores', { ...corpo, nome: 'Outra', classificacao: 'INEXISTENTE' })).status).toBe(400);
  });

  it('filtra por categoria e por classificação', async () => {
    amb.db.sql.exec("UPDATE indicador SET categoria = 'REMUNERACAO', classificacao = 'INDICADOR' WHERE id = 'i1'");
    const nomes = async (q: string) => ((await amb.chamar('GET', `/indicadores?${q}`)).json as { nome: string }[]).map((i) => i.nome);
    expect(await nomes('categoria=REMUNERACAO')).toEqual(['Efetivo']);
    expect(await nomes('classificacao=INDICADOR&categoria=REMUNERACAO')).toEqual(['Efetivo']);
    expect(await nomes('categoria=BENEFICIOS')).toEqual([]);
    expect(await nomes('classificacao=CADASTRO')).toEqual([]);
  });

  it('filtra por área consumidora, com as opções do filtro', async () => {
    const nomes = async (q: string) => (await amb.chamar('GET', `/indicadores?${q}`)).json.map((i: { nome: string }) => i.nome);
    expect(await nomes('consumidor_area_id=dir')).toEqual(['Efetivo']);
    const f = (await amb.chamar('GET', '/indicadores/filtros', undefined, 'leitor')).json;
    expect(f.consumidores).toEqual([{ tipo: 'AREA', id: 'dir', nome: 'Diretoria' }]);
  });
});
