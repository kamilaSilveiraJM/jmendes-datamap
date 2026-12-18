import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
const ids: Record<string, string> = {};

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  for (const [k, nome, area] of [
    ['turnover', 'Turnover', 'rh'],
    ['absenteismo', 'Absenteísmo', 'rh'],
    ['custo', 'Custo por colaborador', 'fin'],
  ])
    ids[k] = (await amb.chamar('POST', '/indicadores', { nome, area_id: area })).json.id;
  for (const [k, nome] of [
    ['deslig', 'Desligamentos'],
    ['headcount', 'Headcount'],
    ['faltas', 'Faltas'],
  ])
    ids[k] = (await amb.chamar('POST', '/dados', { nome, area_id: 'rh' })).json.id;
  const vincular = (ind: string, dado: string) => amb.chamar('POST', `/indicadores/${ids[ind]}/dados`, { dado_id: ids[dado] });
  await vincular('turnover', 'deslig');
  await vincular('turnover', 'headcount');
  await vincular('custo', 'headcount');
  await vincular('absenteismo', 'faltas');
});

const nomes = async (caminho: string) => (await amb.chamar('GET', caminho, undefined, 'leitor')).json.map((x: { nome: string }) => x.nome);

describe('navegação bidirecional dado ↔ indicador (RF-DAD-002)', () => {
  it('dado → indicadores que o usam, de qualquer área', async () => {
    expect(await nomes(`/dados/${ids.headcount}/indicadores`)).toEqual(['Custo por colaborador', 'Turnover']);
    expect(await nomes(`/indicadores?dado_id=${ids.headcount}`)).toEqual(['Custo por colaborador', 'Turnover']);
    const r = (await amb.chamar('GET', `/dados/${ids.faltas}/indicadores`)).json[0];
    expect(r).toMatchObject({ nome: 'Absenteísmo', area_nome: 'RH', status: 'PUBLICADO' });
  });

  it('indicador → dados que o compõem', async () => {
    expect(await nomes(`/indicadores/${ids.turnover}/dados`)).toEqual(['Desligamentos', 'Headcount']);
    expect(await nomes(`/dados?indicador_id=${ids.turnover}`)).toEqual(['Desligamentos', 'Headcount']);
  });

  it('remover o vínculo reflete nos dois sentidos', async () => {
    await amb.chamar('DELETE', `/indicadores/${ids.turnover}/dados/${ids.headcount}`);
    expect(await nomes(`/dados/${ids.headcount}/indicadores`)).toEqual(['Custo por colaborador']);
    expect(await nomes(`/dados?indicador_id=${ids.turnover}`)).toEqual(['Desligamentos']);
  });

  it('dado sem indicador e 404', async () => {
    const solto = (await amb.chamar('POST', '/dados', { nome: 'Solto', area_id: 'fin' })).json.id;
    expect(await nomes(`/dados/${solto}/indicadores`)).toEqual([]);
    expect((await amb.chamar('GET', '/dados/nao/indicadores')).status).toBe(404);
  });
});
