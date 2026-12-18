import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

/** Recertificação (18/12/2026): registros ativos sem edição há mais de 12 meses, só para Admin. Dados fictícios. */

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

const FMT = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)";
const datar = (tabela: string, id: string, deslocamento: string) =>
  amb.db.sql.prepare(`UPDATE ${tabela} SET atualizado_em = ${FMT} WHERE id = ?`).run(deslocamento, id);
const criar = async (caminho: string, corpo: Record<string, unknown>) => {
  const r = await amb.chamar('POST', caminho, corpo);
  expect(r.status, JSON.stringify(r.json)).toBe(201);
  return r.json.id as string;
};
const ver = (grupo: string, oid?: string) => amb.chamar('GET', `/recertificacao/${grupo}`, undefined, oid);
const nomes = async (grupo: string) => (await ver(grupo)).json.map((x: { nome: string }) => x.nome);

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('ti', 'TI')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
});

describe('recertificação: registros ativos sem edição há mais de 12 meses', () => {
  it('informações e dados: só ativos com atualizado_em > 12 meses, do mais antigo ao mais novo, com area_nome', async () => {
    for (const [caminho, tabela, grupo, tipo] of [
      ['/indicadores', 'indicador', 'informacoes', 'INDICADOR'],
      ['/dados', 'dado', 'dados', 'DADO'],
    ] as const) {
      const velho = await criar(caminho, { nome: 'Velho 13m', area_id: 'rh' });
      const antigo = await criar(caminho, { nome: 'Muito antigo 20m', area_id: 'ti' });
      const recente = await criar(caminho, { nome: 'Recente 11m', area_id: 'rh' });
      const inativo = await criar(caminho, { nome: 'Inativo antigo', area_id: 'rh' });
      datar(tabela, velho, '-13 months');
      datar(tabela, antigo, '-20 months');
      datar(tabela, recente, '-11 months');
      datar(tabela, inativo, '-24 months');
      expect((await amb.chamar('POST', `/workflow/${tipo.toLowerCase()}/${inativo}/inativar`)).status).toBe(200);
      datar(tabela, inativo, '-24 months'); // a inativação atualiza a data; volta para antigo

      const r = await ver(grupo);
      expect(r.status).toBe(200);
      expect(r.json).toEqual([
        { tipo, id: antigo, nome: 'Muito antigo 20m', area_nome: 'TI', atualizado_em: expect.any(String) },
        { tipo, id: velho, nome: 'Velho 13m', area_nome: 'RH', atualizado_em: expect.any(String) },
      ]);
      expect(r.json[0].atualizado_em < r.json[1].atualizado_em).toBe(true);
    }
  });

  it('fontes junta sistema, planilha e dashboard com o tipo de cada um, ordenados pela data', async () => {
    const sis = await criar('/sistemas', { nome: 'ERP antigo', area_id: 'ti' });
    const pla = await criar('/planilhas', { nome: 'Controle antigo', area_id: 'rh' });
    const das = await criar('/dashboards', { nome: 'Painel antigo', area_id: 'rh' });
    const novoSis = await criar('/sistemas', { nome: 'ERP recente', area_id: 'ti' });
    datar('sistema', sis, '-14 months');
    datar('planilha', pla, '-18 months');
    datar('relatorio', das, '-16 months');
    datar('sistema', novoSis, '-11 months');

    const r = await ver('fontes');
    expect(r.status).toBe(200);
    expect(r.json.map((x: { tipo: string; id: string; area_nome: string }) => [x.tipo, x.id, x.area_nome])).toEqual([
      ['PLANILHA', pla, 'RH'],
      ['RELATORIO', das, 'RH'],
      ['SISTEMA', sis, 'TI'],
    ]);
    expect(r.json.map((x: { nome: string }) => x.nome)).not.toContain('ERP recente');
  });

  it('registros recém-criados não aparecem', async () => {
    await criar('/dados', { nome: 'Novo', area_id: 'rh' });
    await criar('/sistemas', { nome: 'Novo sistema', area_id: 'rh' });
    for (const g of ['informacoes', 'dados', 'fontes']) expect(await nomes(g)).toEqual([]);
  });

  it('editar o registro (PUT) o tira da lista', async () => {
    const dado = await criar('/dados', { nome: 'Desligamentos', area_id: 'rh' });
    const sis = await criar('/sistemas', { nome: 'Folha', area_id: 'rh' });
    const ind = await criar('/indicadores', { nome: 'Turnover', area_id: 'rh' });
    datar('dado', dado, '-13 months');
    datar('sistema', sis, '-13 months');
    datar('indicador', ind, '-13 months');
    expect(await nomes('dados')).toEqual(['Desligamentos']);

    expect((await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos', area_id: 'rh' })).status).toBe(200);
    expect((await amb.chamar('PUT', `/sistemas/${sis}`, { nome: 'Folha', area_id: 'rh' })).status).toBe(200);
    expect((await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'Turnover', area_id: 'rh' })).status).toBe(200);
    for (const g of ['informacoes', 'dados', 'fontes']) expect(await nomes(g), g).toEqual([]);
  });

  it('só Admin: curador e leitor recebem 403 acesso_negado', async () => {
    for (const oid of ['curadora', 'leitor'])
      for (const g of ['informacoes', 'dados', 'fontes']) {
        const r = await ver(g, oid);
        expect(r.status, `${oid} ${g}`).toBe(403);
        expect(r.json.erro).toBe('acesso_negado');
      }
  });

  it('grupo desconhecido responde 404', async () => {
    expect((await ver('xpto')).status).toBe(404);
    expect((await ver('sistemas')).status).toBe(404);
  });
});
