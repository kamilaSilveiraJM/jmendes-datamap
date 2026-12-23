import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let pbi: string;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('ti', 'TI')");
  pbi = (await amb.chamar('POST', '/sistemas', { nome: 'Power BI', area_id: 'ti' })).json.id;
});

const novo = (extra: Record<string, unknown> = {}) => ({ nome: 'Painel de pessoas', area_id: 'rh', ...extra });
const criar = (corpo: Record<string, unknown> = novo(), oid?: string) => amb.chamar('POST', '/dashboards', corpo, oid);

describe('dashboards: catálogo (#22)', () => {
  it('guarda a origem dos dados brutos (texto livre) e a localização', async () => {
    const r = await criar(novo({ origem_nome: 'Extração do Senior', localizacao: 'https://exemplo.com/painel' }));
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ origem_nome: 'Extração do Senior', localizacao: 'https://exemplo.com/painel' });
    expect((await criar(novo({ nome: 'Outro', localizacao: 'texto solto' }))).status).toBe(400);
  });

  it('guarda a descrição da origem (opcional, até 500 caracteres)', async () => {
    const r = await criar(novo({ origem_nome: 'Senior', origem_descricao: 'Relatório de headcount' }));
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ origem_descricao: 'Relatório de headcount' });
    expect((await criar(novo({ nome: 'Sem descrição' }))).json).toMatchObject({ origem_descricao: null });
    expect((await criar(novo({ nome: 'Longa', origem_descricao: 'x'.repeat(501) }))).status).toBe(400);
  });

  it('cria como PUBLICADO (Ativo) com auditoria; sem campo tipo (AV-04)', async () => {
    const r = await criar(novo({ finalidade: 'Acompanhar headcount' }));
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ area_nome: 'RH', finalidade: 'Acompanhar headcount', status: 'PUBLICADO' });
    expect(r.json).not.toHaveProperty('tipo');
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'RELATORIO'").all()).toEqual([{ acao: 'INCLUSAO' }]);
    expect(amb.db.sql.prepare("SELECT COUNT(*) AS n FROM config_lista WHERE lista = 'tipo_relatorio'").get()).toEqual({ n: 0 });
  });

  it('nome único por área (AV-26)', async () => {
    await criar(novo({ nome: 'Previsão' }));
    expect((await criar(novo({ nome: 'PREVISÃO' }))).status).toBe(409);
    expect((await criar(novo({ nome: 'Previsão', area_id: 'ti' }))).status).toBe(201);
    expect(() => amb.db.sql.exec("INSERT INTO relatorio (id, nome, area_id) VALUES ('y', 'previsão', 'ti')")).toThrow();
  });

  it('Consulta lê, mas não cadastra', async () => {
    await criar();
    expect((await amb.chamar('GET', '/dashboards', undefined, 'leitor')).json).toHaveLength(1);
    expect((await criar(novo({ nome: 'Outro' }), 'leitor')).status).toBe(403);
  });

  it('pendências apontam a localização, sem bloquear edição; inativa e reativa pela rota própria', async () => {
    await amb.darPerfil('curadora', 'CURADOR', 'rh');
    const id = (await criar()).json.id;
    expect((await amb.chamar('GET', `/dashboards/${id}/pendencias`)).json.pendencias).toEqual(['localizacao']);
    expect((await amb.chamar('PUT', `/dashboards/${id}`, novo({ localizacao: 'https://exemplo.com/painel' }), 'curadora')).status).toBe(200);
    expect((await amb.chamar('GET', `/dashboards/${id}/pendencias`)).json.pendencias).toEqual([]);
    expect((await amb.chamar('POST', `/workflow/dashboard/${id}/submeter`, undefined, 'curadora')).status).toBe(404);
    expect((await amb.chamar('POST', `/workflow/dashboard/${id}/inativar`, undefined, 'leitor')).status).toBe(403);
    expect((await amb.chamar('POST', `/workflow/dashboard/${id}/inativar`, undefined, 'curadora')).status).toBe(200);
    expect((await amb.chamar('GET', '/dashboards')).json).toHaveLength(0);
    expect((await amb.chamar('GET', '/dashboards?ativo=todos')).json).toHaveLength(1);
    expect((await amb.chamar('PUT', `/dashboards/${id}`, novo(), 'curadora')).json.erro).toBe('registro_inativo');
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'RELATORIO' ORDER BY rowid DESC LIMIT 1").get()).toEqual({ acao: 'EXCLUSAO' });
    expect((await amb.chamar('POST', `/workflow/dashboard/${id}/reativar`, undefined, 'curadora')).status).toBe(200);
    expect((await amb.chamar('PUT', `/dashboards/${id}`, novo(), 'curadora')).status).toBe(200);
  });
});

describe('vínculos do dashboard com informação e dado', () => {
  let db: string;
  let dado: string;
  let ind: string;
  beforeEach(async () => {
    db = (await criar()).json.id;
    dado = (await amb.chamar('POST', '/dados', { nome: 'Admissões', area_id: 'rh' })).json.id;
    ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  });

  it('vincula pelos dois lados, com arestas no mapa e auditoria nos dois itens', async () => {
    expect((await amb.chamar('POST', `/dashboards/${db}/dados`, { dado_id: dado })).status).toBe(201);
    expect((await amb.chamar('POST', `/indicadores/${ind}/dashboards`, { relatorio_id: db })).status).toBe(201);
    expect((await amb.chamar('GET', `/dados/${dado}/dashboards`)).json.map((x: { id: string }) => x.id)).toEqual([db]);
    expect((await amb.chamar('GET', `/dashboards/${db}/indicadores`)).json.map((x: { nome: string }) => x.nome)).toEqual(['Turnover']);
    const n = amb.db.sql.prepare("SELECT COUNT(*) AS n FROM grafo_aresta WHERE origem_tipo = 'RELATORIO' OR destino_tipo = 'RELATORIO'").get() as { n: number };
    expect(n.n).toBe(3); // dado, indicador e área
    const objetos = async (tipo: string, id: string) =>
      (await amb.chamar('GET', `/workflow/${tipo}/${id}/auditoria`)).json.map((a: { objeto: string }) => a.objeto);
    expect(await objetos('dashboard', db)).toEqual(expect.arrayContaining(['RELATORIO_DADO', 'INDICADOR_RELATORIO']));
    expect(await objetos('dado', dado)).toContain('RELATORIO_DADO');
  });

  it('aba Origem: informação liga-se também a sistema (14/12/2026), com auditoria', async () => {
    amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('erp', 'ERP', 'rh')");
    const r = await amb.chamar('POST', `/indicadores/${ind}/sistemas`, { sistema_id: 'erp' });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect((await amb.chamar('GET', `/indicadores/${ind}/sistemas`, undefined, 'leitor')).json.map((s: { nome: string }) => s.nome)).toEqual(['ERP']);
    expect((await amb.chamar('GET', '/sistemas/erp/indicadores')).json.map((i: { id: string }) => i.id)).toEqual([ind]);
    expect(amb.db.sql.prepare("SELECT COUNT(*) n FROM auditoria WHERE tipo_ativo = 'INDICADOR_SISTEMA'").get()).toEqual({ n: 1 });
  });
});
