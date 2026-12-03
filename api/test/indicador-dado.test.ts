import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ind: string;
let dadoRh: string;
let dadoFin: string;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  dadoRh = (await amb.chamar('POST', '/dados', { nome: 'Desligamentos', area_id: 'rh', lgpd: 'PESSOAL' })).json.id;
  dadoFin = (await amb.chamar('POST', '/dados', { nome: 'Custo de folha', area_id: 'fin' })).json.id;
});

const base = () => `/indicadores/${ind}/dados`;
const vincular = (dado_id: unknown, oid?: string) => amb.chamar('POST', base(), { dado_id }, oid);

describe('dados do indicador (RF-IND-002)', () => {
  it('vincula dados de qualquer área, lista e audita', async () => {
    const r = await vincular(dadoRh);
    expect(r.status, JSON.stringify(r.json)).toBe(201);
    expect(r.json).toMatchObject({ id: dadoRh, nome: 'Desligamentos', area_nome: 'RH', lgpd: 'PESSOAL' });
    expect((await vincular(dadoFin)).status).toBe(201);
    const lista = (await amb.chamar('GET', base(), undefined, 'leitor')).json;
    expect(lista.map((d: { nome: string }) => d.nome)).toEqual(['Custo de folha', 'Desligamentos']);
    expect(amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'INDICADOR_DADO'").all()).toHaveLength(2);
  });

  it('não repete o mesmo dado', async () => {
    await vincular(dadoRh);
    expect((await vincular(dadoRh)).status).toBe(409);
  });

  it('recusa dado ausente, inexistente ou inativo', async () => {
    expect((await vincular(undefined)).status).toBe(400);
    expect((await vincular('nao')).status).toBe(400);
    amb.db.sql.exec(`UPDATE dado SET ativo = 0 WHERE id = '${dadoFin}'`);
    expect((await vincular(dadoFin)).status).toBe(400);
  });

  it('remove com auditoria; 404 se não vinculado', async () => {
    await vincular(dadoRh);
    expect((await amb.chamar('DELETE', `${base()}/${dadoRh}`)).status).toBe(204);
    expect((await amb.chamar('DELETE', `${base()}/${dadoRh}`)).status).toBe(404);
    const acoes = amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'INDICADOR_DADO' ORDER BY em").all();
    expect(acoes.map((a) => a.acao)).toEqual(['INCLUSAO', 'EXCLUSAO']);
  });

  it('só quem edita o indicador altera os dados; e só em Rascunho/Devolvido', async () => {
    expect((await vincular(dadoRh, 'leitor')).status).toBe(403);
    await amb.darPerfil('cur-fin', 'CURADOR', 'fin');
    expect((await vincular(dadoFin, 'cur-fin')).status).toBe(403);
    amb.db.sql.exec(`UPDATE indicador SET status = 'EM_REVISAO' WHERE id = '${ind}'`);
    expect((await vincular(dadoRh)).status).toBe(409);
  });

  it('404 para indicador inexistente', async () => {
    expect((await amb.chamar('GET', '/indicadores/nao/dados')).status).toBe(404);
    expect((await amb.chamar('GET', '/indicadores/nao/pendencias')).status).toBe(404);
  });

  it('pendências para submissão: ≥1 responsável e ≥1 dado ativo (RN-IND-004/005)', async () => {
    const pend = async () => (await amb.chamar('GET', `/indicadores/${ind}/pendencias`)).json.pendencias;
    expect(await pend()).toEqual(['responsavel', 'dados']);
    await vincular(dadoRh);
    expect(await pend()).toEqual(['responsavel']);
    // Dado inativado deixa de contar.
    amb.db.sql.exec(`UPDATE dado SET ativo = 0 WHERE id = '${dadoRh}'`);
    expect(await pend()).toEqual(['responsavel', 'dados']);
    amb.db.sql.exec(
      `INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) SELECT 'INDICADOR', '${ind}', id, 'RESPONSAVEL' FROM pessoa WHERE entra_oid = 'admin'`,
    );
    expect(await pend()).toEqual(['dados']);
  });
});
