import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  amb.db.sql.exec("INSERT INTO area (id, nome, ativo) VALUES ('velha', 'Área antiga', 0)");
});

const novo = (extra: Record<string, unknown> = {}) => ({ nome: 'Turnover', area_id: 'rh', ...extra });
const criar = (corpo: Record<string, unknown> = novo(), oid?: string) => amb.chamar('POST', '/indicadores', corpo, oid);

describe('indicadores: permissões', () => {
  it('Consulta lê, mas não cadastra', async () => {
    await criar();
    expect((await amb.chamar('GET', '/indicadores', undefined, 'leitor')).json).toHaveLength(1);
    expect((await criar(novo({ nome: 'Outro' }), 'leitor')).status).toBe(403);
  });

  it.each(['CURADOR', 'DONO', 'ENTREVISTADOR'])('%s da área cadastra e edita só na própria área', async (perfil) => {
    await amb.darPerfil('p1', perfil, 'rh');
    const r = await criar(novo(), 'p1');
    expect(r.status).toBe(201);
    expect((await criar(novo({ area_id: 'fin' }), 'p1')).status).toBe(403);
    // Não pode mover o indicador para uma área onde não tem perfil.
    expect((await amb.chamar('PUT', `/indicadores/${r.json.id}`, novo({ area_id: 'fin' }), 'p1')).status).toBe(403);
  });

  it('perfil global vale para qualquer área', async () => {
    await amb.darPerfil('p2', 'CURADOR', null);
    expect((await criar(novo({ area_id: 'fin' }), 'p2')).status).toBe(201);
  });

  it('não edita indicador de outra área', async () => {
    const r = await criar(novo({ area_id: 'fin' }));
    await amb.darPerfil('p3', 'CURADOR', 'rh');
    expect((await amb.chamar('PUT', `/indicadores/${r.json.id}`, novo(), 'p3')).status).toBe(403);
  });
});

describe('indicadores: cadastro', () => {
  it('cria como PUBLICADO (Ativo) com auditoria e dados da área', async () => {
    const r = await criar(novo({ criticidade: 'ALTA', frequencia: 'MENSAL', formula: 'desligamentos / headcount médio' }));
    expect(r.status).toBe(201);
    expect(r.json).toMatchObject({ nome: 'Turnover', area_nome: 'RH', status: 'PUBLICADO', criticidade: 'ALTA', ativo: 1 });
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'INDICADOR'").all()).toEqual([{ acao: 'INCLUSAO' }]);
  });

  it.each([
    ['sem nome', { area_id: 'rh' }],
    ['sem área', { nome: 'X' }],
    ['área inexistente', { nome: 'X', area_id: 'nao' }],
    ['área inativa', { nome: 'X', area_id: 'velha' }],
    ['criticidade fora da lista', { nome: 'X', area_id: 'rh', criticidade: 'URGENTE' }],
    ['frequência fora da lista', { nome: 'X', area_id: 'rh', frequencia: 'HORARIA' }],
    ['recertificação fora da lista', { nome: 'X', area_id: 'rh', freq_recertificacao: 'MENSAL' }],
  ])('recusa %s', async (_, corpo) => {
    expect((await criar(corpo)).status).toBe(400);
  });

  it('item de lista inativado deixa de ser aceito', async () => {
    amb.db.sql.exec("UPDATE config_lista SET ativo = 0 WHERE lista = 'criticidade' AND codigo = 'BAIXA'");
    expect((await criar(novo({ criticidade: 'BAIXA' }))).status).toBe(400);
  });

  it('nome único por área (RN-IND-001/002), sem diferenciar maiúsculas nem acentos de caixa', async () => {
    await criar(novo({ nome: 'Índice de satisfação' }));
    expect((await criar(novo({ nome: 'ÍNDICE DE SATISFAÇÃO' }))).status).toBe(409);
    expect((await criar(novo({ nome: 'Índice de satisfação', area_id: 'fin' }))).status).toBe(201);
  });
});

describe('indicadores: edição, inativação e consulta', () => {
  it('edita, inativa (rota inativar) e audita antes/depois (inativar conta como exclusão, #27)', async () => {
    const { json } = await criar();
    const r = await amb.chamar('PUT', `/indicadores/${json.id}`, novo({ nome: 'Rotatividade', ativo: false }));
    expect(r.json).toMatchObject({ nome: 'Rotatividade', ativo: 1 }); // o PUT ignora o campo ativo
    const alt = amb.db.sql.prepare("SELECT antes FROM auditoria WHERE tipo_ativo = 'INDICADOR' AND acao = 'ALTERACAO'").get() as Record<string, string>;
    expect(JSON.parse(alt.antes).nome).toBe('Turnover');
    expect((await amb.chamar('POST', `/workflow/indicador/${json.id}/inativar`)).status).toBe(200);
    const aud = amb.db.sql.prepare("SELECT antes, depois FROM auditoria WHERE acao = 'EXCLUSAO'").get() as Record<string, string>;
    expect([JSON.parse(aud.antes), JSON.parse(aud.depois)]).toEqual([{ ativo: 1 }, { ativo: 0 }]);
    // Inativo some da lista padrão, mas aparece com ?ativo=todos.
    expect((await amb.chamar('GET', '/indicadores')).json).toHaveLength(0);
    expect((await amb.chamar('GET', '/indicadores?ativo=todos')).json).toHaveLength(1);
  });

  it('renomear para nome já usado na área dá 409', async () => {
    await criar(novo({ nome: 'A' }));
    const { json } = await criar(novo({ nome: 'B' }));
    expect((await amb.chamar('PUT', `/indicadores/${json.id}`, novo({ nome: 'a' }))).status).toBe(409);
  });

  it('não edita indicador inativo (409 registro_inativo); reativar libera a edição', async () => {
    const { json } = await criar();
    await amb.chamar('POST', `/workflow/indicador/${json.id}/inativar`);
    const r = await amb.chamar('PUT', `/indicadores/${json.id}`, novo({ nome: 'X' }));
    expect(r.status).toBe(409);
    expect(r.json.erro).toBe('registro_inativo');
    await amb.chamar('POST', `/workflow/indicador/${json.id}/reativar`);
    expect((await amb.chamar('PUT', `/indicadores/${json.id}`, novo({ nome: 'X' }))).status).toBe(200);
  });

  it('filtra por área e busca por texto (com % tratado como literal)', async () => {
    await criar(novo({ nome: 'Turnover', descricao: 'Saídas sobre headcount' }));
    await criar(novo({ nome: 'Margem 10%', area_id: 'fin' }));
    expect((await amb.chamar('GET', '/indicadores?area_id=fin')).json.map((i: { nome: string }) => i.nome)).toEqual(['Margem 10%']);
    expect((await amb.chamar('GET', '/indicadores?q=headcount')).json).toHaveLength(1);
    expect((await amb.chamar('GET', '/indicadores?q=10%25')).json).toHaveLength(1);
    expect((await amb.chamar('GET', '/indicadores?q=%25')).json).toHaveLength(1);
  });

  it('detalhe e 404', async () => {
    const { json } = await criar();
    expect((await amb.chamar('GET', `/indicadores/${json.id}`)).json.nome).toBe('Turnover');
    expect((await amb.chamar('GET', '/indicadores/nao-existe')).status).toBe(404);
  });

  it('áreas ativas disponíveis para qualquer usuário autenticado', async () => {
    const r = await amb.chamar('GET', '/areas', undefined, 'leitor');
    expect(r.json.map((a: { id: string }) => a.id).sort()).toEqual(['fin', 'rh']);
  });
});
