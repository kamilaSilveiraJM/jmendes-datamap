import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ind: string;
let dado: string;

const pessoa = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;
const atribuir = async (tipo: string, id: string, oid: string, papel: string) => {
  const r = await amb.chamar('POST', '/responsaveis', { tipo_ativo: tipo, ativo_id: id, pessoa_id: pessoa(oid), papel });
  expect(r.status, JSON.stringify(r.json)).toBe(201);
};
const agir = (tipo: string, id: string, acao: string, oid: string, corpo?: unknown) => amb.chamar('POST', `/workflow/${tipo}/${id}/${acao}`, corpo, oid);
const linha = (tabela: string, id: string) => amb.db.sql.prepare(`SELECT status, ativo FROM ${tabela} WHERE id = ?`).get(id) as { status: string; ativo: number };
const nomes = async (caminho: string) => (await amb.chamar('GET', caminho)).json.map((x: { nome: string }) => x.nome);

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  await amb.darPerfil('dona', 'DONO', 'rh');
  await amb.darPerfil('outra-dona', 'DONO', 'rh');
  dado = (await amb.chamar('POST', '/dados', { nome: 'Desligamentos', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' })).json.id;
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  await amb.chamar('POST', `/indicadores/${ind}/dados`, { dado_id: dado });
  // Informação não tem responsáveis próprios (14/12/2026): papéis vêm dos perfis na área (curadora e donas de RH).
  await atribuir('DADO', dado, 'curadora', 'CURADOR');
  await atribuir('DADO', dado, 'dona', 'DONO');
});

describe('registro sem fluxo de aprovação (18/12/2026)', () => {
  it('todo registro nasce PUBLICADO e ativo, sem snapshot nem eventos de fluxo, e edita livremente', async () => {
    expect(linha('dado', dado)).toEqual({ status: 'PUBLICADO', ativo: 1 });
    expect(linha('indicador', ind)).toEqual({ status: 'PUBLICADO', ativo: 1 });
    expect(amb.db.sql.prepare('SELECT COUNT(*) AS n FROM revisao').get()).toEqual({ n: 0 });
    expect((await amb.chamar('PUT', `/dados/${dado}`, { nome: 'Desligamentos 2', area_id: 'rh' }, 'curadora')).status).toBe(200);
    expect((await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'Turnover 2', area_id: 'rh' }, 'curadora')).status).toBe(200);
  });

  it('ações do fluxo antigo (submeter, iniciar-revisao, devolver, aprovar, nova-revisao) respondem 404', async () => {
    for (const acao of ['submeter', 'iniciar-revisao', 'devolver', 'aprovar', 'nova-revisao', 'publicar'])
      expect((await agir('dado', dado, acao, 'admin', { comentario: 'x' })).status, acao).toBe(404);
    expect((await agir('indicador', ind, 'aprovar', 'dona')).status).toBe(404);
    expect(linha('dado', dado).status).toBe('PUBLICADO');
  });

  it('fila de aprovação é sempre vazia', async () => {
    for (const oid of ['dona', 'curadora', 'admin']) expect((await amb.chamar('GET', '/workflow/fila', undefined, oid)).json).toEqual([]);
  });

  it('tipo ou item desconhecido responde 404', async () => {
    expect((await agir('sistema', 'nao', 'inativar', 'admin')).status).toBe(404);
    expect((await agir('dado', 'nao', 'inativar', 'admin')).status).toBe(404);
    expect((await agir('dado', 'nao', 'confirmar-revisao', 'admin')).status).toBe(404);
    expect((await agir('xpto', dado, 'inativar', 'admin')).status).toBe(404);
  });

  it('informação não tem responsáveis atribuídos', async () => {
    const r = await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'INDICADOR', ativo_id: ind, pessoa_id: pessoa('dona'), papel: 'DONO' });
    expect(r.json.erro).toBe('informacao_sem_responsaveis');
  });
});

describe('inativar e reativar', () => {
  it('quem edita inativa (auditado como EXCLUSAO); some da lista padrão e aparece com ?ativo=todos', async () => {
    const r = await agir('dado', dado, 'inativar', 'curadora');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ id: dado, ativo: 0 });
    expect(linha('dado', dado).ativo).toBe(0);
    const aud = amb.db.sql.prepare("SELECT acao, antes, depois FROM auditoria WHERE tipo_ativo = 'DADO' AND ativo_id = ? ORDER BY em DESC, rowid DESC LIMIT 1").get(dado) as { acao: string; antes: string; depois: string };
    expect(aud.acao).toBe('EXCLUSAO');
    expect(JSON.parse(aud.antes)).toEqual({ ativo: 1 });
    expect(JSON.parse(aud.depois)).toEqual({ ativo: 0 });
    expect(await nomes('/dados')).not.toContain('Desligamentos');
    expect(await nomes('/dados?ativo=todos')).toContain('Desligamentos');
  });

  it('PUT em registro inativo responde 409 registro_inativo; reativar libera e audita como ALTERACAO', async () => {
    await agir('indicador', ind, 'inativar', 'dona');
    const put = await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'X', area_id: 'rh' }, 'curadora');
    expect(put.status).toBe(409);
    expect(put.json.erro).toBe('registro_inativo');
    // O PUT ignora o campo ativo: não reativa.
    expect((await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'X', area_id: 'rh', ativo: true }, 'curadora')).status).toBe(409);
    expect(linha('indicador', ind).ativo).toBe(0);

    const r = await agir('indicador', ind, 'reativar', 'curadora');
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(linha('indicador', ind).ativo).toBe(1);
    const aud = amb.db.sql.prepare("SELECT acao, antes, depois FROM auditoria WHERE tipo_ativo = 'INDICADOR' AND ativo_id = ? ORDER BY em DESC, rowid DESC LIMIT 1").get(ind) as { acao: string; antes: string; depois: string };
    expect(aud.acao).toBe('ALTERACAO');
    expect([JSON.parse(aud.antes), JSON.parse(aud.depois)]).toEqual([{ ativo: 0 }, { ativo: 1 }]);
    expect((await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'X', area_id: 'rh' }, 'curadora')).status).toBe(200);
  });

  it('quem não edita na área não inativa nem reativa; Admin pode', async () => {
    amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('fin', 'Financeiro')");
    await amb.darPerfil('curador-fin', 'CURADOR', 'fin');
    for (const oid of ['leitor', 'curador-fin']) expect((await agir('dado', dado, 'inativar', oid)).status, oid).toBe(403);
    expect(linha('dado', dado).ativo).toBe(1);
    expect((await agir('dado', dado, 'inativar', 'admin')).status).toBe(200);
    for (const oid of ['leitor', 'curador-fin']) expect((await agir('dado', dado, 'reativar', oid)).status, oid).toBe(403);
    expect((await agir('dado', dado, 'reativar', 'admin')).status).toBe(200);
  });

  it('já no estado pedido responde 409 (ja_inativo / ja_ativo)', async () => {
    expect((await agir('dado', dado, 'reativar', 'admin')).json.erro).toBe('ja_ativo');
    await agir('dado', dado, 'inativar', 'admin');
    expect((await agir('dado', dado, 'inativar', 'admin')).json.erro).toBe('ja_inativo');
  });
});

describe('confirmar revisão periódica', () => {
  it('só o Dono do item (ou Admin) confirma; recalcula a próxima revisão e registra recertificação', async () => {
    amb.db.sql.prepare("UPDATE dado SET proxima_revisao = date('now', '-1 day') WHERE id = ?").run(dado);
    expect((await agir('dado', dado, 'confirmar-revisao', 'curadora')).status).toBe(403);
    expect((await agir('dado', dado, 'confirmar-revisao', 'outra-dona')).status).toBe(403); // Dono por perfil, não atribuído ao dado
    const r = await agir('dado', dado, 'confirmar-revisao', 'dona', { comentario: 'Sem mudanças' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json.status).toBe('PUBLICADO');
    expect(amb.db.sql.prepare("SELECT resultado FROM recertificacao WHERE tipo_ativo = 'DADO' AND ativo_id = ?").get(dado)).toEqual({ resultado: 'CONFIRMADO' });
    expect((await agir('indicador', ind, 'confirmar-revisao', 'outra-dona')).status).toBe(200); // informação: Dono do perfil na área
  });

  it('item inativo não confirma revisão', async () => {
    await agir('dado', dado, 'inativar', 'admin');
    expect((await agir('dado', dado, 'confirmar-revisao', 'admin')).status).toBe(409);
  });
});
