import { beforeEach, describe, expect, it } from 'vitest';
import { mudancas } from '../src/workflow';
import { criarAmbiente } from './apoio';

/** Revisões, histórico e auditoria (#27, RN-WKF-003). Dados fictícios. */

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ind: string;
let dado: string;

const pessoa = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;
const atribuir = async (tipo: string, id: string, oid: string, papel: string) => {
  const r = await amb.chamar('POST', '/responsaveis', { tipo_ativo: tipo, ativo_id: id, pessoa_id: pessoa(oid), papel });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
};
const agir = (tipo: string, id: string, acao: string, oid: string, corpo?: unknown) => amb.chamar('POST', `/workflow/${tipo}/${id}/${acao}`, corpo, oid);
const linha = (tabela: string, id: string) => amb.db.sql.prepare(`SELECT status, revisao FROM ${tabela} WHERE id = ?`).get(id) as { status: string; revisao: number };
const publicar = async (tipo: string, id: string) => {
  expect((await agir(tipo, id, 'submeter', 'curadora')).status).toBe(200);
  expect((await agir(tipo, id, 'aprovar', 'dona')).status).toBe(200);
};

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  await amb.darPerfil('dona', 'DONO', 'rh');
  // Na informação o papel vem do perfil na área (14/12/2026): o "outro" curador é de outra área.
  await amb.darPerfil('outro-curador', 'CURADOR', 'fin');
  await amb.darPerfil('seguranca', 'SEGURANCA_PRIVACIDADE', null);
  dado = (await amb.chamar('POST', '/dados', { nome: 'Desligamentos', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' })).json.id;
  // Etapa 11: submissão exige ao menos uma fonte para o dado (exigir_vinculo_na_submissao).
  amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('folha', 'Folha', 'rh')");
  amb.db.sql.prepare("INSERT INTO dado_sistema (dado_id, sistema_id, papel) VALUES (?, 'folha', 'ORIGEM')").run(dado);
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  await amb.chamar('POST', `/indicadores/${ind}/dados`, { dado_id: dado });
  // Informação não tem responsáveis próprios (14/12/2026): vale o perfil na área.
  await atribuir('DADO', dado, 'curadora', 'CURADOR');
  await atribuir('DADO', dado, 'dona', 'DONO');
});

describe('nova revisão de item publicado (RN-WKF-003)', () => {
  it('abre revisão N+1 em rascunho, preserva a versão N e publica a N+1 com novo snapshot', async () => {
    await publicar('dado', dado);
    expect(linha('dado', dado)).toEqual({ status: 'PUBLICADO', revisao: 1 });

    const r = await agir('dado', dado, 'nova-revisao', 'dona', { comentario: 'Atualizar descrição' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ status: 'RASCUNHO', revisao: 2 });
    expect(linha('dado', dado)).toEqual({ status: 'RASCUNHO', revisao: 2 });

    // Agora edita; a versão 1 continua consultável e inalterada.
    expect((await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos voluntários', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' }, 'curadora')).status).toBe(200);
    const v1 = await amb.chamar('GET', `/workflow/dado/${dado}/revisoes/1`, undefined, 'leitor');
    expect(v1.status).toBe(200);
    expect(v1.json).toMatchObject({ numero: 1, pessoa_nome: 'dona', snapshot: { item: { nome: 'Desligamentos', revisao: 1 } } });

    await publicar('dado', dado);
    const revs = (await amb.chamar('GET', `/workflow/dado/${dado}/revisoes`, undefined, 'leitor')).json;
    expect(revs.map((x: { numero: number }) => x.numero)).toEqual([2, 1]);
    expect((await amb.chamar('GET', `/workflow/dado/${dado}/revisoes/2`)).json.snapshot.item).toMatchObject({ nome: 'Desligamentos voluntários', revisao: 2 });
    expect((await amb.chamar('GET', `/workflow/dado/${dado}/revisoes/9`)).status).toBe(404);

    const hist = (await amb.chamar('GET', `/workflow/dado/${dado}/historico`, undefined, 'leitor')).json;
    expect(hist.map((h: { revisao: number; para_status: string }) => `${h.revisao}:${h.para_status}`)).toEqual([
      '1:SUBMETIDO',
      '1:APROVADO',
      '1:PUBLICADO',
      '2:RASCUNHO',
      '2:SUBMETIDO',
      '2:APROVADO',
      '2:PUBLICADO',
    ]);
  });

  it('Curador ou Dono do item (ou Admin) abre; outros não; só a partir de Publicado', async () => {
    expect((await agir('indicador', ind, 'nova-revisao', 'curadora')).status).toBe(409); // ainda em rascunho
    // Indicador precisa de dado vinculado e responsável: já tem.
    await publicar('indicador', ind);
    expect((await agir('indicador', ind, 'nova-revisao', 'outro-curador')).status).toBe(403);
    expect((await agir('indicador', ind, 'nova-revisao', 'leitor')).status).toBe(403);
    expect((await agir('indicador', ind, 'nova-revisao', 'curadora')).json.revisao).toBe(2);
    expect((await agir('indicador', ind, 'nova-revisao', 'curadora')).status).toBe(409);
    await publicar('indicador', ind);
    expect((await agir('indicador', ind, 'nova-revisao', 'admin')).json.revisao).toBe(3);
  });

  it('publicado continua sem edição direta', async () => {
    await publicar('dado', dado);
    expect((await amb.chamar('PUT', `/dados/${dado}`, { nome: 'X', area_id: 'rh' }, 'curadora')).status).toBe(409);
  });
});

describe('auditoria do item (RNF Auditoria)', () => {
  it('lista inclusão, alteração, vínculos, fluxo e exclusão (inativação), com mudanças campo a campo', async () => {
    await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos', area_id: 'rh', criticidade: 'MEDIA', lgpd: 'PESSOAL' }, 'curadora');
    await publicar('dado', dado);
    await agir('dado', dado, 'nova-revisao', 'curadora');
    await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos', area_id: 'rh', criticidade: 'MEDIA', lgpd: 'PESSOAL', ativo: false }, 'curadora');

    const r = await amb.chamar('GET', `/workflow/dado/${dado}/auditoria`, undefined, 'curadora');
    expect(r.status).toBe(200);
    const acoes = r.json.map((a: { acao: string; objeto: string }) => `${a.objeto}:${a.acao}`).reverse();
    expect(acoes[0]).toBe('DADO:INCLUSAO');
    expect(acoes).toContain('INDICADOR_DADO:INCLUSAO');
    expect(acoes).toContain('DADO:SUBMISSAO');
    expect(acoes).toContain('DADO:PUBLICACAO');
    expect(acoes.at(-1)).toBe('DADO:EXCLUSAO');
    const alteracao = r.json.find((a: { acao: string; mudancas: { campo: string }[] }) => a.acao === 'ALTERACAO' && a.mudancas.some((m) => m.campo === 'criticidade'));
    expect(alteracao).toMatchObject({ pessoa_nome: 'curadora', mudancas: [{ campo: 'criticidade', antes: 'ALTA', depois: 'MEDIA' }] });
    const revisao = r.json.find((a: { mudancas: { campo: string }[] }) => a.mudancas.some((m) => m.campo === 'revisao'));
    expect(revisao.mudancas).toEqual(expect.arrayContaining([{ campo: 'revisao', antes: 1, depois: 2 }]));
  });

  it('só responsáveis do item, Admin e Segurança/Privacidade veem', async () => {
    const ver = async (oid: string) => (await amb.chamar('GET', `/workflow/indicador/${ind}/auditoria`, undefined, oid)).status;
    expect(await ver('curadora')).toBe(200);
    expect(await ver('dona')).toBe(200);
    expect(await ver('admin')).toBe(200);
    expect(await ver('seguranca')).toBe(200);
    expect(await ver('outro-curador')).toBe(403);
    expect(await ver('leitor')).toBe(403);
    expect((await amb.chamar('GET', '/workflow/indicador/nao-existe/auditoria')).status).toBe(404);
    const objetos = (await amb.chamar('GET', `/workflow/indicador/${ind}/auditoria`)).json.map((a: { objeto: string }) => a.objeto);
    expect(objetos).toEqual(expect.arrayContaining(['INDICADOR', 'INDICADOR_DADO']));
  });
});

describe('registros imutáveis', () => {
  it('auditoria, revisão e eventos do fluxo não se alteram nem se apagam', async () => {
    await publicar('dado', dado);
    for (const sql of [
      'UPDATE auditoria SET acao = acao',
      'DELETE FROM auditoria',
      'UPDATE revisao SET numero = numero',
      'DELETE FROM revisao',
      'UPDATE workflow_evento SET comentario = NULL',
      'DELETE FROM workflow_evento',
    ])
      expect(() => amb.db.sql.exec(sql), sql).toThrow(/append-only|imutável/);
  });

  it('mudancas ignora campos técnicos e lista inclusões', () => {
    expect(mudancas({ nome: 'A', atualizado_em: '1' }, { nome: 'B', atualizado_em: '2' })).toEqual([{ campo: 'nome', antes: 'A', depois: 'B' }]);
    expect(mudancas(null, { nome: 'A', descricao: null })).toEqual([{ campo: 'nome', antes: null, depois: 'A' }]);
  });
});
