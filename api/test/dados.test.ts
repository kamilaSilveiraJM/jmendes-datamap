import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  amb.db.sql.exec("INSERT INTO area (id, nome, ativo) VALUES ('velha', 'Área antiga', 0)");
});

const novo = (extra: Record<string, unknown> = {}) => ({ nome: 'Data de admissão', area_id: 'rh', ...extra });
const criar = (corpo: Record<string, unknown> = novo(), oid?: string) => amb.chamar('POST', '/dados', corpo, oid);

describe('dados: cadastro (RF-DAD-001)', () => {
  it('cria como PUBLICADO (Ativo) com classificação e auditoria', async () => {
    const r = await criar(
      novo({ criticidade: 'ALTA', lgpd: 'PESSOAL', frequencia_atualizacao: 'DIARIA' }),
    );
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ area_nome: 'RH', status: 'PUBLICADO', lgpd: 'PESSOAL', ativo: 1 });
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'DADO'").all()).toEqual([{ acao: 'INCLUSAO' }]);
  });

  it.each([
    ['sem nome', { area_id: 'rh' }],
    ['sem área', { nome: 'X' }],
    ['área inativa', { nome: 'X', area_id: 'velha' }],
    ['LGPD fora da lista', { nome: 'X', area_id: 'rh', lgpd: 'TALVEZ' }],
    ['recertificação fora da lista', { nome: 'X', area_id: 'rh', freq_recertificacao: 'MENSAL' }],
  ])('recusa %s', async (_, corpo) => {
    expect((await criar(corpo)).status).toBe(400);
  });

  it('nome único por área (AV-26), sem diferenciar maiúsculas acentuadas', async () => {
    await criar(novo({ nome: 'Função' }));
    expect((await criar(novo({ nome: 'FUNÇÃO' }))).status).toBe(409);
    expect((await criar(novo({ nome: 'Função', area_id: 'fin' }))).status).toBe(201);
  });
});

describe('dados: permissões', () => {
  it('Consulta lê, mas não cadastra', async () => {
    await criar();
    expect((await amb.chamar('GET', '/dados', undefined, 'leitor')).json).toHaveLength(1);
    expect((await criar(novo({ nome: 'Outro' }), 'leitor')).status).toBe(403);
  });

  it('Curador da área escreve só na própria área', async () => {
    await amb.darPerfil('c1', 'CURADOR', 'rh');
    const r = await criar(novo(), 'c1');
    expect(r.status).toBe(201);
    expect((await criar(novo({ area_id: 'fin' }), 'c1')).status).toBe(403);
    expect((await amb.chamar('PUT', `/dados/${r.json.id}`, novo({ area_id: 'fin' }), 'c1')).status).toBe(403);
  });
});

describe('dados: edição, consulta e pendências', () => {
  it('edita, inativa (rota inativar) e audita antes/depois (inativar conta como exclusão, #27)', async () => {
    const { json } = await criar();
    const r = await amb.chamar('PUT', `/dados/${json.id}`, novo({ nome: 'Admissão', lgpd: 'PESSOAL' }));
    expect(r.json).toMatchObject({ nome: 'Admissão', lgpd: 'PESSOAL', ativo: 1 });
    const alt = amb.db.sql.prepare("SELECT antes FROM auditoria WHERE tipo_ativo = 'DADO' AND acao = 'ALTERACAO'").get() as Record<string, string>;
    expect(JSON.parse(alt.antes).nome).toBe('Data de admissão');
    expect((await amb.chamar('POST', `/workflow/dado/${json.id}/inativar`)).status).toBe(200);
    const aud = amb.db.sql.prepare("SELECT antes, depois FROM auditoria WHERE acao = 'EXCLUSAO'").get() as Record<string, string>;
    expect([JSON.parse(aud.antes), JSON.parse(aud.depois)]).toEqual([{ ativo: 1 }, { ativo: 0 }]);
    expect((await amb.chamar('GET', '/dados')).json).toHaveLength(0);
    expect((await amb.chamar('GET', '/dados?ativo=todos')).json).toHaveLength(1);
  });

  it('não edita dado inativo (409 registro_inativo) e o PUT ignora o campo ativo', async () => {
    const { json } = await criar();
    expect((await amb.chamar('PUT', `/dados/${json.id}`, novo({ ativo: false }))).json.ativo).toBe(1);
    await amb.chamar('POST', `/workflow/dado/${json.id}/inativar`);
    const r = await amb.chamar('PUT', `/dados/${json.id}`, novo());
    expect(r.status).toBe(409);
    expect(r.json.erro).toBe('registro_inativo');
    await amb.chamar('POST', `/workflow/dado/${json.id}/reativar`);
    expect((await amb.chamar('PUT', `/dados/${json.id}`, novo())).status).toBe(200);
  });

  it('busca por texto e filtra por área, criticidade e LGPD', async () => {
    await criar(novo({ descricao: 'Data de entrada', criticidade: 'ALTA', lgpd: 'PESSOAL' }));
    await criar(novo({ nome: 'Saldo 10%', area_id: 'fin', lgpd: 'NAO_PESSOAL' }));
    const nomes = async (q: string) => (await amb.chamar('GET', `/dados?${q}`)).json.map((d: { nome: string }) => d.nome);
    expect(await nomes('q=entrada')).toEqual(['Data de admissão']);
    expect(await nomes('q=10%25')).toEqual(['Saldo 10%']);
    expect(await nomes('area_id=fin')).toEqual(['Saldo 10%']);
    expect(await nomes('criticidade=ALTA')).toEqual(['Data de admissão']);
    expect(await nomes('lgpd=PESSOAL')).toEqual(['Data de admissão']);
  });

  it('detalhe e 404', async () => {
    const { json } = await criar();
    expect((await amb.chamar('GET', `/dados/${json.id}`)).json.nome).toBe('Data de admissão');
    expect((await amb.chamar('GET', '/dados/nao')).status).toBe(404);
    expect((await amb.chamar('GET', '/dados/nao/pendencias')).status).toBe(404);
  });

  it('pendências para submissão: Dono, Curador e LGPD', async () => {
    const { json } = await criar();
    const pend = async () => (await amb.chamar('GET', `/dados/${json.id}/pendencias`, undefined, 'leitor')).json.pendencias;
    expect(await pend()).toEqual(['dono', 'curador', 'lgpd', 'fonte']);
    await amb.chamar('PUT', `/dados/${json.id}`, novo({ criticidade: 'ALTA', lgpd: 'PESSOAL' }));
    amb.db.sql.exec(
      `INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) SELECT 'DADO', '${json.id}', id, 'DONO' FROM pessoa WHERE entra_oid = 'admin'`,
    );
    expect(await pend()).toEqual(['curador', 'fonte']);
  });

  it('LGPD deixa de ser exigida se o parâmetro estiver desligado (AV-05)', async () => {
    const { json } = await criar();
    amb.db.sql.exec("UPDATE config_parametro SET valor = '0' WHERE chave = 'exigir_lgpd_na_submissao'");
    expect((await amb.chamar('GET', `/dados/${json.id}/pendencias`)).json.pendencias).not.toContain('lgpd');
  });
});

describe('dados: detalhe (fórmula, origem, Dono e Curador)', () => {
  it('guarda fórmula só quando possui_formula = sim e devolve origem, Dono e Curador com cargo', async () => {
    const { json } = await criar(novo({ possui_formula: 'sim', formula_calculo: 'soma / total' }));
    expect(json).toMatchObject({ possui_formula: 1, formula_calculo: 'soma / total' });
    const sem = await amb.chamar('PUT', `/dados/${json.id}`, novo({ possui_formula: 'nao', formula_calculo: 'ignorado' }));
    expect(sem.json).toMatchObject({ possui_formula: 0, formula_calculo: null });
    expect((await criar(novo({ nome: 'Outro', possui_formula: 'talvez' }))).status).toBe(400);

    amb.db.sql.exec("INSERT INTO pessoa (id, nome, cargo, area_id) VALUES ('p-dono', 'Ana', 'Gerente', 'rh')");
    amb.db.sql.exec(`INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES ('DADO', '${json.id}', 'p-dono', 'DONO')`);
    amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'ERP', 'rh')");
    amb.db.sql.exec(`INSERT INTO dado_sistema (dado_id, sistema_id, papel) VALUES ('${json.id}', 's1', 'ORIGEM')`);
    const d = (await amb.chamar('GET', `/dados/${json.id}`)).json;
    expect(d).toMatchObject({ dono_nome: 'Ana', dono_cargo: 'Gerente', curador_nome: null, fonte_sistemas: 'ERP', fonte_planilhas: null });
  });
});
