import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

/** Áreas consumidoras (RF-IND-003). Desde 14/12/2026: só áreas, gravadas com o cadastro (consumidores_areas). */
let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ind: string;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro'), ('ops', 'Operações')");
  amb.db.sql.exec("INSERT INTO area (id, nome, ativo) VALUES ('velha', 'Área antiga', 0)");
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
});

const salvar = (consumidores_areas: unknown, oid?: string) =>
  amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'Turnover', area_id: 'rh', consumidores_areas }, oid);
const auditoria = () => amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'INDICADOR_CONSUMIDOR' ORDER BY em, rowid").all().map((a) => a.acao);

describe('áreas consumidoras (RF-IND-003)', () => {
  it('grava a lista com o cadastro, sem repetir, e audita inclusões e exclusões', async () => {
    const r = await salvar(['fin', 'ops', 'fin']);
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.consumidores_areas.sort()).toEqual(['fin', 'ops']);
    expect(r.json.consumidores_nomes.split(', ').sort()).toEqual(['Financeiro', 'Operações']);
    expect((await amb.chamar('GET', `/indicadores/${ind}/consumidores`, undefined, 'leitor')).json).toEqual([
      { area_id: 'fin', area_nome: 'Financeiro' },
      { area_id: 'ops', area_nome: 'Operações' },
    ]);
    expect((await salvar(['ops'])).json.consumidores_areas).toEqual(['ops']);
    expect(auditoria()).toEqual(['INCLUSAO', 'INCLUSAO', 'EXCLUSAO']);
  });

  it('sem o campo, não mexe; lista vazia remove tudo', async () => {
    await salvar(['fin']);
    expect((await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'Turnover', area_id: 'rh' })).json.consumidores_areas).toEqual(['fin']);
    expect((await salvar([])).json.consumidores_areas).toEqual([]);
  });

  it('também na inclusão', async () => {
    const r = await amb.chamar('POST', '/indicadores', { nome: 'Margem', area_id: 'fin', consumidores_areas: ['rh'] });
    expect(r.json.consumidores_areas).toEqual(['rh']);
  });

  it.each([
    ['área inexistente', ['nao']],
    ['área inativa', ['velha']],
    ['formato errado', 'fin'],
  ])('recusa %s', async (_, lista) => {
    expect((await salvar(lista)).status).toBe(400);
  });

  it('só quem edita a informação altera; em fluxo ou publicada não muda', async () => {
    await amb.darPerfil('cur-fin', 'CURADOR', 'fin');
    expect((await salvar(['fin'], 'cur-fin')).status).toBe(403);
    amb.db.sql.exec(`UPDATE indicador SET status = 'PUBLICADO' WHERE id = '${ind}'`);
    expect((await salvar(['fin'])).status).toBe(409);
  });

  it('404 para informação inexistente', async () => {
    expect((await amb.chamar('GET', '/indicadores/nao/consumidores')).status).toBe(404);
  });

  it('pesquisa informações por área consumidora', async () => {
    await amb.chamar('POST', '/indicadores', { nome: 'Margem', area_id: 'fin' });
    await salvar(['ops']);
    const r = await amb.chamar('GET', '/indicadores?consumidor_area_id=ops');
    expect(r.json.map((i: { nome: string }) => i.nome)).toEqual(['Turnover']);
    expect((await amb.chamar('GET', '/indicadores?consumidor_area_id=fin')).json).toHaveLength(0);
  });
});
