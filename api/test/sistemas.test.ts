import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('ti', 'TI')");
  amb.db.sql.exec("INSERT INTO area (id, nome, ativo) VALUES ('velha', 'Área antiga', 0)");
});

const novo = (extra: Record<string, unknown> = {}) => ({ nome: 'Sistema de folha', area_id: 'ti', ...extra });
const criar = (corpo: Record<string, unknown> = novo(), oid?: string) => amb.chamar('POST', '/sistemas', corpo, oid);
const pessoa = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;
const atribuir = async (tipo: string, id: string, oid: string, papel: string) => {
  const r = await amb.chamar('POST', '/responsaveis', { tipo_ativo: tipo, ativo_id: id, pessoa_id: pessoa(oid), papel });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
};

describe('sistemas: cadastro (RF-SIS-001)', () => {
  it('cria como RASCUNHO com todos os campos e auditoria', async () => {
    const r = await criar(
      novo({ fabricante: 'Fornecedor X', finalidade: 'Folha de pagamento', categoria: 'HCM', criticidade: 'ALTA', ciclo_vida: 'EM_USO', freq_recertificacao: 'ANUAL' }),
    );
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ area_nome: 'TI', status: 'RASCUNHO', categoria: 'HCM', ciclo_vida: 'EM_USO', fabricante: 'Fornecedor X', ativo: 1 });
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'SISTEMA'").all()).toEqual([{ acao: 'INCLUSAO' }]);
  });

  it.each([
    ['sem nome', { area_id: 'ti' }],
    ['sem área proprietária', { nome: 'X' }],
    ['área inativa', { nome: 'X', area_id: 'velha' }],
    ['categoria fora da lista', { nome: 'X', area_id: 'ti', categoria: 'CRM' }],
    ['ciclo de vida fora da lista', { nome: 'X', area_id: 'ti', ciclo_vida: 'ETERNO' }],
    ['recertificação fora da lista', { nome: 'X', area_id: 'ti', freq_recertificacao: 'MENSAL' }],
  ])('recusa %s', async (_, corpo) => {
    expect((await criar(corpo)).status).toBe(400);
  });

  it('nome único por área (AV-26), sem diferenciar maiúsculas acentuadas', async () => {
    await criar(novo({ nome: 'Gestão' }));
    expect((await criar(novo({ nome: 'GESTÃO' }))).status).toBe(409);
    expect((await criar(novo({ nome: 'Gestão', area_id: 'rh' }))).status).toBe(201);
  });

  it('banco também garante a unicidade (migration 0011)', () => {
    amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'ERP', 'ti')");
    expect(() => amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('s2', 'erp', 'ti')")).toThrow();
  });
});

describe('sistemas: permissões, edição e pendências', () => {
  it('Consulta lê, mas não cadastra; Curador escreve só na própria área', async () => {
    await criar();
    expect((await amb.chamar('GET', '/sistemas', undefined, 'leitor')).json).toHaveLength(1);
    expect((await criar(novo({ nome: 'Outro' }), 'leitor')).status).toBe(403);
    await amb.darPerfil('c1', 'CURADOR', 'ti');
    expect((await criar(novo({ nome: 'Ponto' }), 'c1')).status).toBe(201);
    expect((await criar(novo({ nome: 'Ponto', area_id: 'rh' }), 'c1')).status).toBe(403);
  });

  it('edita, inativa (auditado como EXCLUSAO) e filtra', async () => {
    const id = (await criar(novo({ categoria: 'ERP' }))).json.id;
    expect((await amb.chamar('PUT', `/sistemas/${id}`, novo({ nome: 'Folha', categoria: 'ERP' }))).json.nome).toBe('Folha');
    expect((await amb.chamar('GET', '/sistemas?categoria=ERP')).json).toHaveLength(1);
    expect((await amb.chamar('GET', '/sistemas?q=fol')).json).toHaveLength(1);
    await amb.chamar('PUT', `/sistemas/${id}`, { ...novo({ nome: 'Folha' }), ativo: false });
    expect((await amb.chamar('GET', '/sistemas')).json).toHaveLength(0);
    expect((await amb.chamar('GET', '/sistemas?ativo=todos')).json).toHaveLength(1);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'SISTEMA' ORDER BY rowid DESC LIMIT 1").get()).toEqual({ acao: 'EXCLUSAO' });
  });

  it('exige Responsável Técnico para submeter (RN-SIS-001) e segue o workflow até publicar', async () => {
    await amb.darPerfil('curadora', 'CURADOR', 'ti');
    await amb.darPerfil('dona', 'DONO', 'ti');
    await amb.chamar('GET', '/me', undefined, 'tecnico');
    const id = (await criar()).json.id;
    expect((await amb.chamar('GET', `/sistemas/${id}/pendencias`)).json.pendencias).toEqual(['tecnico']);
    await atribuir('SISTEMA', id, 'curadora', 'CURADOR');
    await atribuir('SISTEMA', id, 'dona', 'DONO');
    const r = await amb.chamar('POST', `/workflow/sistema/${id}/submeter`, undefined, 'curadora');
    expect(r.status).toBe(409);
    expect(r.json.pendencias).toEqual(['tecnico']);
    await atribuir('SISTEMA', id, 'tecnico', 'TECNICO');
    expect((await amb.chamar('POST', `/workflow/sistema/${id}/submeter`, undefined, 'curadora')).json.status).toBe('SUBMETIDO');
    expect((await amb.chamar('PUT', `/sistemas/${id}`, novo({ nome: 'X' }))).status).toBe(409);
    expect((await amb.chamar('POST', `/workflow/sistema/${id}/aprovar`, undefined, 'dona')).json.status).toBe('PUBLICADO');
    const snap = amb.db.sql.prepare("SELECT snapshot FROM revisao WHERE tipo_ativo = 'SISTEMA'").get() as { snapshot: string };
    expect(JSON.parse(snap.snapshot)).toMatchObject({ item: { nome: 'Sistema de folha', status: 'PUBLICADO' }, dados: [] });
  });
});

describe('dado ↔ sistema (RF-SIS-002)', () => {
  let dado: string;
  let sis: string;
  let sis2: string;
  beforeEach(async () => {
    dado = (await amb.chamar('POST', '/dados', { nome: 'Salário base', area_id: 'rh' })).json.id;
    sis = (await criar()).json.id;
    sis2 = (await criar(novo({ nome: 'Planejamento' }))).json.id;
  });

  it('vincula pelos dois lados, com papel e fonte oficial, e navega nos dois sentidos', async () => {
    const r = await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'ORIGEM', fonte_oficial: true });
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect((await amb.chamar('POST', `/sistemas/${sis}/dados`, { dado_id: dado, papel: 'CONSUMO' })).status).toBe(201);
    const doDado = (await amb.chamar('GET', `/dados/${dado}/sistemas`, undefined, 'leitor')).json;
    expect(doDado.map((v: { papel: string; fonte_oficial: number }) => [v.papel, v.fonte_oficial])).toEqual([
      ['ORIGEM', 1],
      ['CONSUMO', 0],
    ]);
    expect((await amb.chamar('GET', `/sistemas/${sis}/dados`)).json).toHaveLength(2);
    expect((await amb.chamar('GET', `/sistemas?dado_id=${dado}`)).json).toHaveLength(1);
    expect((await amb.chamar('GET', `/dados?sistema_id=${sis}`)).json).toHaveLength(1);
    // Mesma aresta aparece no mapa (grafo_aresta mantida por gatilho).
    expect(amb.db.sql.prepare("SELECT COUNT(*) AS n FROM grafo_aresta WHERE relacao = 'ORIGEM'").get()).toEqual({ n: 1 });
  });

  it('recusa papel inválido, vínculo repetido, lado inativo e quem não escreve', async () => {
    expect((await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'COPIA' })).status).toBe(400);
    await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'ORIGEM' });
    expect((await amb.chamar('POST', `/sistemas/${sis}/dados`, { dado_id: dado, papel: 'ORIGEM' })).status).toBe(409);
    await amb.chamar('PUT', `/sistemas/${sis2}`, { ...novo({ nome: 'Planejamento' }), ativo: false });
    expect((await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis2, papel: 'ORIGEM' })).status).toBe(400);
    expect((await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'DESTINO' }, 'leitor')).status).toBe(403);
  });

  it('sinaliza conflito quando dois sistemas são fonte oficial do mesmo dado', async () => {
    await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'ORIGEM', fonte_oficial: true });
    await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis2, papel: 'ORIGEM' });
    const conflito = async () => (await amb.chamar('GET', `/dados/${dado}/sistemas`)).json.every((v: { conflito_fonte_oficial: number }) => v.conflito_fonte_oficial === 1);
    expect(await conflito()).toBe(false);
    const r = await amb.chamar('PUT', `/sistemas/${sis2}/dados/${dado}/ORIGEM`, { fonte_oficial: true });
    expect(r.json.fonte_oficial).toBe(1);
    expect(await conflito()).toBe(true);
    expect((await amb.chamar('GET', `/sistemas/${sis}/dados`)).json[0].conflito_fonte_oficial).toBe(1);
  });

  it('remove, audita nos dois lados e trava vínculo de item em fluxo', async () => {
    await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'ORIGEM' });
    expect((await amb.chamar('DELETE', `/sistemas/${sis}/dados/${dado}/ORIGEM`)).status).toBe(204);
    expect((await amb.chamar('DELETE', `/sistemas/${sis}/dados/${dado}/ORIGEM`)).status).toBe(404);
    const acoes = (tipo: string, id: string) =>
      (amb.chamar('GET', `/workflow/${tipo}/${id}/auditoria`) as Promise<{ json: { objeto: string; acao: string }[] }>).then((r) =>
        r.json.filter((a) => a.objeto === 'DADO_SISTEMA').map((a) => a.acao),
      );
    expect(await acoes('dado', dado)).toEqual(['EXCLUSAO', 'INCLUSAO']);
    expect(await acoes('sistema', sis)).toEqual(['EXCLUSAO', 'INCLUSAO']);
    amb.db.sql.exec(`UPDATE dado SET status = 'SUBMETIDO' WHERE id = '${dado}'`);
    expect((await amb.chamar('POST', `/dados/${dado}/sistemas`, { sistema_id: sis, papel: 'ORIGEM' })).status).toBe(409);
    expect((await amb.chamar('POST', `/sistemas/${sis}/dados`, { dado_id: dado, papel: 'ORIGEM' })).status).toBe(201);
  });
});
