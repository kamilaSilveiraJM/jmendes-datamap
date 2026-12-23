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

describe('planilhas: cadastro (#23)', () => {
  it('guarda a origem dos dados brutos (texto livre)', async () => {
    const r = await criar(novo({ origem_nome: 'Extração mensal do Senior' }));
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ origem_nome: 'Extração mensal do Senior' });
  });

  it('guarda a descrição da origem (opcional, até 500 caracteres)', async () => {
    const r = await criar(novo({ origem_nome: 'Senior', origem_descricao: 'Módulo Folha de pagamento' }));
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ origem_descricao: 'Módulo Folha de pagamento' });
    expect((await criar(novo({ nome: 'Sem descrição' }))).json).toMatchObject({ origem_descricao: null });
    expect((await criar(novo({ nome: 'Longa', origem_descricao: 'x'.repeat(501) }))).status).toBe(400);
  });

  it('cria como PUBLICADO (Ativo) com todos os campos e auditoria', async () => {
    const r = await criar(
      novo({ finalidade: 'Planejar férias', localizacao: LINK, freq_recertificacao: 'ANUAL' }),
    );
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ area_nome: 'RH', status: 'PUBLICADO', localizacao: LINK, finalidade: 'Planejar férias' });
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

  it('pendências apontam a localização, sem bloquear edição; inativa e reativa pela rota própria', async () => {
    await amb.darPerfil('curadora', 'CURADOR', 'rh');
    const id = (await criar()).json.id;
    expect((await amb.chamar('GET', `/planilhas/${id}/pendencias`)).json.pendencias).toEqual(['localizacao']);
    expect((await amb.chamar('PUT', `/planilhas/${id}`, novo({ localizacao: LINK }), 'curadora')).status).toBe(200);
    expect((await amb.chamar('GET', `/planilhas/${id}/pendencias`)).json.pendencias).toEqual([]);
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/aprovar`, undefined, 'curadora')).status).toBe(404);
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/inativar`, undefined, 'leitor')).status).toBe(403);
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/inativar`, undefined, 'curadora')).status).toBe(200);
    expect((await amb.chamar('GET', '/planilhas')).json).toHaveLength(0);
    expect((await amb.chamar('GET', '/planilhas?ativo=todos')).json).toHaveLength(1);
    expect((await amb.chamar('PUT', `/planilhas/${id}`, novo(), 'curadora')).json.erro).toBe('registro_inativo');
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'PLANILHA' ORDER BY rowid DESC LIMIT 1").get()).toEqual({ acao: 'EXCLUSAO' });
    expect((await amb.chamar('POST', `/workflow/planilha/${id}/reativar`, undefined, 'curadora')).status).toBe(200);
    expect((await amb.chamar('PUT', `/planilhas/${id}`, novo(), 'curadora')).status).toBe(200);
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

  it('recusa repetido, vizinho inexistente e quem não escreve', async () => {
    await amb.chamar('POST', `/planilhas/${pl}/dados`, { dado_id: dado });
    expect((await amb.chamar('POST', `/dados/${dado}/planilhas`, { planilha_id: pl })).status).toBe(409);
    expect((await amb.chamar('POST', `/planilhas/${pl}/sistemas`, { sistema_id: 'nao-existe' })).status).toBe(400);
    expect((await amb.chamar('POST', `/planilhas/${pl}/sistemas`, { sistema_id: sis }, 'leitor')).status).toBe(403);
  });

  it('remove e audita nos dois lados', async () => {
    await amb.chamar('POST', `/planilhas/${pl}/dados`, { dado_id: dado });
    expect((await amb.chamar('DELETE', `/dados/${dado}/planilhas/${pl}`)).status).toBe(204);
    expect((await amb.chamar('DELETE', `/dados/${dado}/planilhas/${pl}`)).status).toBe(404);
    const acoes = async (tipo: string, id: string) =>
      (await amb.chamar('GET', `/workflow/${tipo}/${id}/auditoria`)).json.filter((a: { objeto: string }) => a.objeto === 'DADO_PLANILHA').map((a: { acao: string }) => a.acao);
    expect(await acoes('dado', dado)).toEqual(['EXCLUSAO', 'INCLUSAO']);
    expect(await acoes('planilha', pl)).toEqual(['EXCLUSAO', 'INCLUSAO']);
  });
});
