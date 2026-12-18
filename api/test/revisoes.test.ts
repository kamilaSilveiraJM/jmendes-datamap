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

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  await amb.darPerfil('dona', 'DONO', 'rh');
  // Na informação o papel vem do perfil na área (14/12/2026): o "outro" curador é de outra área.
  await amb.darPerfil('outro-curador', 'CURADOR', 'fin');
  await amb.darPerfil('seguranca', 'SEGURANCA_PRIVACIDADE', null);
  dado = (await amb.chamar('POST', '/dados', { nome: 'Desligamentos', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' })).json.id;
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  await amb.chamar('POST', `/indicadores/${ind}/dados`, { dado_id: dado });
  // Informação não tem responsáveis próprios (14/12/2026): vale o perfil na área.
  await atribuir('DADO', dado, 'curadora', 'CURADOR');
  await atribuir('DADO', dado, 'dona', 'DONO');
});

describe('revisões (sem fluxo de aprovação, 18/12/2026)', () => {
  it('registro novo não tem snapshot; nova-revisão responde 404 e a edição é livre', async () => {
    expect((await amb.chamar('GET', `/workflow/dado/${dado}/revisoes`, undefined, 'leitor')).json).toEqual([]);
    expect((await amb.chamar('GET', `/workflow/dado/${dado}/revisoes/1`)).status).toBe(404);
    expect((await agir('dado', dado, 'nova-revisao', 'admin')).status).toBe(404);
    expect((await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos voluntários', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' }, 'curadora')).status).toBe(200);
  });

  it('snapshots já gravados continuam consultáveis', async () => {
    amb.db.sql
      .prepare("INSERT INTO revisao (id, tipo_ativo, ativo_id, numero, snapshot, criado_por) VALUES ('r1', 'DADO', ?, 1, ?, ?)")
      .run(dado, JSON.stringify({ item: { nome: 'Antigo', revisao: 1 } }), pessoa('dona'));
    const revs = (await amb.chamar('GET', `/workflow/dado/${dado}/revisoes`, undefined, 'leitor')).json;
    expect(revs.map((x: { numero: number }) => x.numero)).toEqual([1]);
    expect((await amb.chamar('GET', `/workflow/dado/${dado}/revisoes/1`)).json).toMatchObject({ numero: 1, pessoa_nome: 'dona', snapshot: { item: { nome: 'Antigo', revisao: 1 } } });
    expect((await amb.chamar('GET', `/workflow/dado/${dado}/revisoes/9`)).status).toBe(404);
  });
});

describe('auditoria do item (RNF Auditoria)', () => {
  it('lista inclusão, alteração, vínculos, revisão confirmada e exclusão (inativação), com mudanças campo a campo', async () => {
    await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos', area_id: 'rh', criticidade: 'MEDIA', lgpd: 'PESSOAL' }, 'curadora');
    expect((await agir('dado', dado, 'confirmar-revisao', 'dona')).status).toBe(200);
    expect((await agir('dado', dado, 'inativar', 'curadora')).status).toBe(200);

    const r = await amb.chamar('GET', `/workflow/dado/${dado}/auditoria`, undefined, 'curadora');
    expect(r.status).toBe(200);
    const acoes = r.json.map((a: { acao: string; objeto: string }) => `${a.objeto}:${a.acao}`).reverse();
    expect(acoes[0]).toBe('DADO:INCLUSAO');
    expect(acoes).toContain('INDICADOR_DADO:INCLUSAO');
    expect(acoes.at(-1)).toBe('DADO:EXCLUSAO');
    const alteracao = r.json.find((a: { acao: string; mudancas: { campo: string }[] }) => a.acao === 'ALTERACAO' && a.mudancas.some((m) => m.campo === 'criticidade'));
    expect(alteracao).toMatchObject({ pessoa_nome: 'curadora', mudancas: [{ campo: 'criticidade', antes: 'ALTA', depois: 'MEDIA' }] });
    const confirmada = r.json.find((a: { mudancas: { campo: string }[] }) => a.mudancas.some((m) => m.campo === 'revisao_confirmada'));
    expect(confirmada.mudancas).toEqual(expect.arrayContaining([{ campo: 'revisao_confirmada', antes: null, depois: true }]));
    expect(r.json[0]).toMatchObject({ objeto: 'DADO', acao: 'EXCLUSAO', mudancas: [{ campo: 'ativo', antes: 1, depois: 0 }] });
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
    expect((await agir('dado', dado, 'confirmar-revisao', 'dona')).status).toBe(200); // grava workflow_evento e auditoria
    amb.db.sql
      .prepare("INSERT INTO revisao (id, tipo_ativo, ativo_id, numero, snapshot, criado_por) VALUES ('r1', 'DADO', ?, 1, '{}', ?)")
      .run(dado, pessoa('dona'));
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
