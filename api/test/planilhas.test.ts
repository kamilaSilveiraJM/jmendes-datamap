import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('ti', 'TI')");
});

const LINK = 'https://exemplo.sharepoint.com/sites/rh/Controle.xlsx';
const novo = (extra: Record<string, unknown> = {}) => ({ nome: 'Controle de férias', area_id: 'rh', ...extra });
const criar = (corpo: Record<string, unknown> = novo(), oid?: string) => amb.chamar('POST', '/planilhas', corpo, oid);
const pessoa = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;
const atribuir = async (tipo: string, id: string, oid: string, papel: string) => {
  const r = await amb.chamar('POST', '/responsaveis', { tipo_ativo: tipo, ativo_id: id, pessoa_id: pessoa(oid), papel });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
};

describe('planilhas: cadastro (#23)', () => {
  it('guarda rótulo e origem (tipo e nome) e recusa tipo de origem fora da lista', async () => {
    const r = await criar(novo({ rotulo: 'Controle de férias', origem_tipo: 'SISTEMA', origem_nome: 'Senior' }));
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ rotulo: 'Controle de férias', origem_tipo: 'SISTEMA', origem_nome: 'Senior' });
    expect((await criar(novo({ nome: 'Outra', origem_tipo: 'OUTRO' }))).status).toBe(400);
  });

  it('cria como RASCUNHO com todos os campos e auditoria', async () => {
    const r = await criar(
      novo({ finalidade: 'Planejar férias', localizacao: LINK, frequencia: 'MENSAL', criticidade: 'ALTA', risco: 'Cálculo manual', freq_recertificacao: 'ANUAL' }),
    );
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ area_nome: 'RH', status: 'RASCUNHO', localizacao: LINK, risco: 'Cálculo manual', frequencia: 'MENSAL' });
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'PLANILHA'").all()).toEqual([{ acao: 'INCLUSAO' }]);
  });

  it.each([
    ['link https', LINK],
    ['caminho de rede', '\\\\servidor\\rh\\Controle.xlsx'],
    ['unidade', 'G:\\RH\\Controle.xlsx'],
  ])('aceita localização como referência: %s', async (_, loc) => {
    expect((await criar(novo({ localizacao: loc }))).status).toBe(201);
  });

  it.each([
    ['texto solto', 'na pasta do RH'],
    ['conteúdo em várias linhas', 'https://x.com/a\nlinha 2'],
    ['longa demais', `https://x.com/${'a'.repeat(600)}`],
  ])('recusa localização que não é referência: %s', async (_, loc) => {
    const r = await criar(novo({ localizacao: loc }));
    expect(r.status).toBe(400);
  });

  it('nome único por área (AV-26), sem diferenciar maiúsculas acentuadas', async () => {
    await criar(novo({ nome: 'Previsão' }));
    expect((await criar(novo({ nome: 'PREVISÃO' }))).status).toBe(409);
    expect((await criar(novo({ nome: 'Previsão', area_id: 'ti' }))).status).toBe(201);
    // O banco também garante (migration 0013).
    expect(() => amb.db.sql.exec("INSERT INTO planilha (id, nome, area_id) VALUES ('y', 'previsão', 'ti')")).toThrow();
  });

  it('Consulta lê, mas não cadastra; Curador escreve só na própria área', async () => {
    await criar();
    expect((await amb.chamar('GET', '/planilhas', undefined, 'leitor')).json).toHaveLength(1);
    expect((await criar(novo({ nome: 'Outra' }), 'leitor')).status).toBe(403);
    await amb.darPerfil('c1', 'CURADOR', 'rh');
    expect((await criar(novo({ nome: 'Escala' }), 'c1')).status).toBe(201);
    expect((await criar(novo({ nome: 'Escala', area_id: 'ti' }), 'c1')).status).toBe(403);
  });

  it('exige localização e criticidade para submeter e segue o fluxo até publicar', async () => {
    await amb.darPerfil('curadora', 'CURADOR', 'rh');
    await amb.darPerfil('dona', 'DONO', 'rh');
    const id = (await criar()).json.id;
    expect((await amb.chamar('GET', `/planilhas/${id}/pendencias`)).json.pendencias).toEqual(['localizacao', 'criticidade']);
    await atribuir('PLANILHA', id, 'curadora', 'CURADOR');
    await atribuir('PLANILHA', id, 'dona', 'DONO');
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/submeter`, undefined, 'curadora')).status).toBe(409);
    await amb.chamar('PUT', `/planilhas/${id}`, novo({ localizacao: LINK, criticidade: 'MEDIA' }));
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/submeter`, undefined, 'curadora')).json.status).toBe('SUBMETIDO');
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/aprovar`, undefined, 'dona')).json.status).toBe('PUBLICADO');
  });
});

describe('vínculos da planilha com dado, informação e sistema', () => {
  let pl: string;
  let dado: string;
  let ind: string;
  let sis: string;
  beforeEach(async () => {
    pl = (await criar()).json.id;
    dado = (await amb.chamar('POST', '/dados', { nome: 'Dias de férias', area_id: 'rh' })).json.id;
    ind = (await amb.chamar('POST', '/indicadores', { nome: 'Férias vencidas', area_id: 'rh' })).json.id;
    sis = (await amb.chamar('POST', '/sistemas', { nome: 'Folha', area_id: 'ti' })).json.id;
  });

  it('vincula pelos dois lados e lista nos dois sentidos, com aresta no mapa', async () => {
    expect((await amb.chamar('POST', `/planilhas/${pl}/dados`, { dado_id: dado })).status).toBe(201);
    expect((await amb.chamar('POST', `/indicadores/${ind}/planilhas`, { planilha_id: pl })).status).toBe(201);
    expect((await amb.chamar('POST', `/sistemas/${sis}/planilhas`, { planilha_id: pl })).status).toBe(201);
    expect((await amb.chamar('GET', `/dados/${dado}/planilhas`, undefined, 'leitor')).json.map((p: { id: string }) => p.id)).toEqual([pl]);
    const nomes = async (rota: string) => (await amb.chamar('GET', `/planilhas/${pl}/${rota}`)).json.map((x: { nome: string }) => x.nome);
    expect(await nomes('dados')).toEqual(['Dias de férias']);
    expect(await nomes('indicadores')).toEqual(['Férias vencidas']);
    expect(await nomes('sistemas')).toEqual(['Folha']);
    const arestas = amb.db.sql.prepare("SELECT relacao FROM grafo_aresta WHERE origem_tipo = 'PLANILHA' OR destino_tipo = 'PLANILHA' ORDER BY relacao").all();
    expect(arestas.map((a) => a.relacao)).toEqual(['ARMAZENADO_EM', 'LIGADA_A', 'PERTENCE_A', 'USA_PLANILHA']);
  });

  it('recusa repetido, vizinho inativo e quem não escreve; trava item em fluxo', async () => {
    await amb.chamar('POST', `/planilhas/${pl}/dados`, { dado_id: dado });
    expect((await amb.chamar('POST', `/dados/${dado}/planilhas`, { planilha_id: pl })).status).toBe(409);
    expect((await amb.chamar('POST', `/planilhas/${pl}/sistemas`, { sistema_id: 'nao-existe' })).status).toBe(400);
    expect((await amb.chamar('POST', `/planilhas/${pl}/sistemas`, { sistema_id: sis }, 'leitor')).status).toBe(403);
    amb.db.sql.exec(`UPDATE planilha SET status = 'SUBMETIDO' WHERE id = '${pl}'`);
    expect((await amb.chamar('POST', `/planilhas/${pl}/sistemas`, { sistema_id: sis })).status).toBe(409);
  });

  it('remove e audita nos dois lados; publicado guarda os vínculos no snapshot', async () => {
    await amb.chamar('POST', `/planilhas/${pl}/dados`, { dado_id: dado });
    expect((await amb.chamar('DELETE', `/dados/${dado}/planilhas/${pl}`)).status).toBe(204);
    expect((await amb.chamar('DELETE', `/dados/${dado}/planilhas/${pl}`)).status).toBe(404);
    const acoes = async (tipo: string, id: string) =>
      (await amb.chamar('GET', `/workflow/${tipo}/${id}/auditoria`)).json.filter((a: { objeto: string }) => a.objeto === 'DADO_PLANILHA').map((a: { acao: string }) => a.acao);
    expect(await acoes('dado', dado)).toEqual(['EXCLUSAO', 'INCLUSAO']);
    expect(await acoes('planilha', pl)).toEqual(['EXCLUSAO', 'INCLUSAO']);

    await amb.chamar('POST', `/planilhas/${pl}/sistemas`, { sistema_id: sis });
    await amb.chamar('PUT', `/planilhas/${pl}`, novo({ localizacao: LINK, criticidade: 'BAIXA' }));
    await amb.darPerfil('dona', 'DONO', 'rh');
    await atribuir('PLANILHA', pl, 'dona', 'DONO');
    await amb.chamar('POST', `/workflow/planilha/${pl}/submeter`);
    await amb.chamar('POST', `/workflow/planilha/${pl}/aprovar`, undefined, 'dona');
    const snap = amb.db.sql.prepare("SELECT snapshot FROM revisao WHERE tipo_ativo = 'PLANILHA'").get() as { snapshot: string };
    expect(JSON.parse(snap.snapshot)).toMatchObject({ sistemas: [{ sistema_id: sis }], dados: [], indicadores: [] });
  });
});
