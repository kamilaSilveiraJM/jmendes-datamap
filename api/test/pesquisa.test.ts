import { beforeEach, describe, expect, it } from 'vitest';
import { consultaFts } from '../src/pesquisa';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ids: Record<string, string>;

const pesquisar = async (qs: string, quem = 'leitor') => amb.chamar('GET', `/pesquisa?${qs}`, undefined, quem);
const nomes = (r: { json: { resultados: { nome: string }[] } }) => r.json.resultados.map((x) => x.nome).sort();

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  const criar = async (rota: string, corpo: Record<string, unknown>) => (await amb.chamar('POST', rota, corpo)).json.id as string;
  ids = {
    turnover: await criar('/indicadores', { nome: 'Índice de rotatividade', area_id: 'rh', descricao: 'Saídas sobre o efetivo médio', criticidade: 'ALTA' }),
    receita: await criar('/indicadores', { nome: 'Receita líquida', area_id: 'fin', criticidade: 'MEDIA' }),
    admissao: await criar('/dados', { nome: 'Data de admissão', area_id: 'rh', descricao: 'Quando a pessoa começou', criticidade: 'ALTA' }),
    salario: await criar('/dados', { nome: 'Salário base', area_id: 'rh' }),
  };
  amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id, finalidade) VALUES ('s1', 'Folha de pagamento', 'rh', 'Cálculo de remuneração')");
});

describe('pesquisa: consulta FTS segura', () => {
  it('cada termo vira prefixo entre aspas e operadores são descartados', () => {
    expect(consultaFts('receit líq')).toBe('"receit"* "líq"*');
    expect(consultaFts('a" OR NEAR(x) *')).toBe('"a"* "OR"* "NEAR"* "x"*');
    expect(consultaFts('  -- ')).toBeNull();
  });
});

describe('pesquisa global (#24)', () => {
  it('acha sem acento, por prefixo, no nome e na descrição', async () => {
    expect(nomes(await pesquisar('q=admissao'))).toEqual(['Data de admissão']);
    expect(nomes(await pesquisar('q=indice'))).toEqual(['Índice de rotatividade']);
    expect(nomes(await pesquisar('q=salar'))).toEqual(['Salário base']);
    expect(nomes(await pesquisar('q=efetivo'))).toEqual(['Índice de rotatividade']);
    expect(nomes(await pesquisar('q=remuneracao'))).toEqual(['Folha de pagamento']);
  });

  it('vários termos exigem todos (E)', async () => {
    expect(nomes(await pesquisar('q=data+admissao'))).toEqual(['Data de admissão']);
    expect(nomes(await pesquisar('q=data+receita'))).toEqual([]);
  });

  it('filtra por tipo, área, criticidade e situação', async () => {
    expect(nomes(await pesquisar('tipo=DADO'))).toEqual(['Data de admissão', 'Salário base']);
    expect(nomes(await pesquisar('area_id=fin'))).toEqual(['Receita líquida']);
    expect(nomes(await pesquisar('criticidade=ALTA'))).toEqual(['Data de admissão', 'Índice de rotatividade']);
    expect(nomes(await pesquisar('q=data&tipo=INDICADOR'))).toEqual([]);
    expect((await pesquisar('status=RASCUNHO')).json.resultados).toHaveLength(5);
    expect((await pesquisar('tipo=AREA')).status).toBe(400);
  });

  it('sem texto lista tudo (ativos), sem áreas e pessoas, com nome da área', async () => {
    const r = await pesquisar('');
    expect(r.status).toBe(200);
    expect(r.json.resultados).toHaveLength(5);
    expect(r.json.resultados.find((x: { id: string }) => x.id === ids.receita)).toMatchObject({ tipo: 'INDICADOR', area_nome: 'Financeiro' });
  });

  it('índice acompanha alteração e inativação', async () => {
    await amb.chamar('PUT', `/dados/${ids.salario}`, { nome: 'Remuneração fixa', area_id: 'rh' });
    expect(nomes(await pesquisar('q=salario'))).toEqual([]);
    expect(nomes(await pesquisar('q=remuneracao'))).toEqual(['Folha de pagamento', 'Remuneração fixa']);
    await amb.chamar('PUT', `/dados/${ids.salario}`, { nome: 'Remuneração fixa', area_id: 'rh', ativo: false });
    expect(nomes(await pesquisar('q=remuneracao'))).toEqual(['Folha de pagamento']);
  });
});

describe('ficha do ativo (#24)', () => {
  it('traz campos, área, responsáveis e ligações nos dois sentidos', async () => {
    await amb.chamar('POST', `/indicadores/${ids.turnover}/dados`, { dado_id: ids.admissao });
    amb.db.sql.exec(`INSERT INTO dado_sistema (dado_id, sistema_id, papel, fonte_oficial) VALUES ('${ids.admissao}', 's1', 'ORIGEM', 1)`);
    amb.db.sql.exec(
      `INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) SELECT 'DADO', '${ids.admissao}', id, 'DONO' FROM pessoa WHERE entra_oid = 'admin'`,
    );
    const r = await amb.chamar('GET', `/pesquisa/ficha/DADO/${ids.admissao}`, undefined, 'leitor');
    expect(r.status).toBe(200);
    expect(r.json.ativo).toMatchObject({ nome: 'Data de admissão', area_nome: 'RH', criticidade: 'ALTA' });
    expect(r.json.responsaveis).toEqual([expect.objectContaining({ papel: 'DONO', nome: 'admin' })]);
    expect(r.json.responsaveis[0]).not.toHaveProperty('email');
    expect(r.json.ligacoes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sentido: 'SAIDA', relacao: 'ORIGEM', tipo: 'SISTEMA', nome: 'Folha de pagamento' }),
        expect.objectContaining({ sentido: 'SAIDA', relacao: 'PERTENCE_A', tipo: 'AREA', nome: 'RH' }),
        expect.objectContaining({ sentido: 'ENTRADA', relacao: 'COMPOSTO_POR', tipo: 'INDICADOR', nome: 'Índice de rotatividade' }),
      ]),
    );
    expect(r.json.ligacoes.some((l: { tipo: string }) => l.tipo === 'PESSOA')).toBe(false);
  });

  it('404 para ativo inexistente e 400 para tipo inválido', async () => {
    expect((await amb.chamar('GET', '/pesquisa/ficha/DADO/nao')).status).toBe(404);
    expect((await amb.chamar('GET', '/pesquisa/ficha/PESSOA/x')).status).toBe(400);
  });

  it('ficha de integração (sem área própria)', async () => {
    amb.db.sql.exec("INSERT INTO integracao (id, nome, sistema_origem_id) VALUES ('i1', 'Envio da folha', 's1')");
    const r = await amb.chamar('GET', '/pesquisa/ficha/INTEGRACAO/i1');
    expect(r.status).toBe(200);
    expect(r.json.ligacoes).toEqual([expect.objectContaining({ relacao: 'ORIGEM', tipo: 'SISTEMA', id: 's1' })]);
  });
});
