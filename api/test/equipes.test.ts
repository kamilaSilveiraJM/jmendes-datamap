import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  await amb.chamar('GET', '/me'); // cria o admin
  amb.db.sql.exec(`INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dir', 'Diretoria');
    INSERT INTO pessoa (id, nome, area_id) VALUES ('p1', 'Pessoa Um', 'rh'), ('p2', 'Pessoa Dois', 'rh');
    INSERT INTO indicador (id, nome, area_id) VALUES ('i1', 'Efetivo', 'rh');
    INSERT INTO indicador (id, nome, area_id, status) VALUES ('i2', 'Turnover', 'rh', 'PUBLICADO');
    INSERT INTO dado (id, nome, area_id) VALUES ('d1', 'Matrícula', 'rh');
    INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'Folha', 'rh')`);
});

const novaEquipe = async (nome = 'Equipe de dados', extra: Record<string, unknown> = {}) =>
  (await amb.chamar('POST', '/equipes', { nome, tipo: 'EQUIPE', area_id: 'rh', ...extra })).json.id as string;

describe('equipes (Etapa 9)', () => {
  it('só o Administrador cadastra; nome único; membros sem e-mail', async () => {
    await amb.darPerfil('curador', 'CURADOR', 'rh');
    expect((await amb.chamar('POST', '/equipes', { nome: 'X' }, 'curador')).status).toBe(403);
    const id = await novaEquipe();
    expect((await amb.chamar('POST', '/equipes', { nome: 'EQUIPE DE DADOS' })).status).toBe(409);
    expect((await amb.chamar('POST', '/equipes', { nome: 'Y', tipo: 'OUTRO' })).status).toBe(400);

    expect((await amb.chamar('POST', `/equipes/${id}/membros`, { pessoa_id: 'p1' })).status).toBe(201);
    expect((await amb.chamar('POST', `/equipes/${id}/membros`, { pessoa_id: 'p1' })).status).toBe(409);
    const det = await amb.chamar('GET', `/equipes/${id}`, undefined, 'leitor');
    expect(det.json).toMatchObject({ nome: 'Equipe de dados', tipo: 'EQUIPE', area_nome: 'RH', n_membros: 1 });
    expect(det.json.membros).toEqual([{ pessoa_id: 'p1', nome: 'Pessoa Um', cargo: null, area_nome: 'RH', ativo: 1 }]);
    expect(JSON.stringify(det.json)).not.toContain('@');

    await amb.chamar('PUT', `/equipes/${id}`, { nome: 'Equipe de dados', ativo: false });
    expect((await amb.chamar('GET', '/equipes')).json).toEqual([]);
    expect((await amb.chamar('GET', '/equipes?ativo=todos')).json).toHaveLength(1);
    expect((await amb.chamar('DELETE', `/equipes/${id}/membros/p1`)).status).toBe(200);
  });
});

describe('responsáveis: equipe não é mais responsável (#191)', () => {
  it('equipe não pode ser responsável do dado nem de outros ativos', async () => {
    const eq = await novaEquipe();
    const atribuir = (b: Record<string, unknown>) => amb.chamar('POST', '/responsaveis', { tipo_ativo: 'DADO', ativo_id: 'd1', ...b });
    for (const papel of ['DONO', 'CURADOR', 'TECNICO', 'ATUALIZACAO'])
      expect((await atribuir({ equipe_id: eq, papel })).json).toMatchObject({ erro: 'equipe_nao_permitida' });
    expect((await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'SISTEMA', ativo_id: 's1', equipe_id: eq, papel: 'TECNICO' })).status).toBe(400);
  });

  it('vínculo dado ↔ sistema aceita equipe como responsável pela atualização (uma apaga a outra)', async () => {
    const eq = await novaEquipe();
    await amb.chamar('POST', '/sistemas/s1/dados', { dado_id: 'd1', papel: 'ORIGEM', responsavel_atualizacao_id: 'p1' });
    const alt = await amb.chamar('PUT', '/sistemas/s1/dados/d1/ORIGEM', { responsavel_atualizacao_equipe_id: eq });
    expect(alt.json).toMatchObject({ responsavel_atualizacao_id: null, responsavel_atualizacao_equipe_id: eq });
    const v = await amb.chamar('GET', '/fontes/SISTEMA/s1/vinculos');
    expect(v.json.dados[0]).toMatchObject({ responsavel_atualizacao_nome: 'Equipe de dados' });
  });
});
