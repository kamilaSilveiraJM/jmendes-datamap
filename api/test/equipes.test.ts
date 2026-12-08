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

describe('responsáveis com equipe e papel Atualização (Etapa 9)', () => {
  it('equipe só como Técnico ou Atualização; Atualização só em dado', async () => {
    const eq = await novaEquipe();
    const atribuir = (b: Record<string, unknown>) => amb.chamar('POST', '/responsaveis', { tipo_ativo: 'DADO', ativo_id: 'd1', ...b });
    expect((await atribuir({ equipe_id: eq, papel: 'DONO' })).json).toMatchObject({ erro: 'equipe_nao_permitida' });
    expect((await atribuir({ equipe_id: eq, papel: 'CURADOR' })).status).toBe(400);
    expect((await atribuir({ equipe_id: eq, pessoa_id: 'p1', papel: 'TECNICO' })).json).toMatchObject({ erro: 'responsavel_obrigatorio' });
    const r = await atribuir({ equipe_id: eq, papel: 'ATUALIZACAO' });
    expect(r.status).toBe(201);
    expect(r.json).toEqual([expect.objectContaining({ equipe_id: eq, nome: 'Equipe de dados', papel: 'ATUALIZACAO', responsavel_tipo: 'EQUIPE' })]);
    expect((await atribuir({ equipe_id: eq, papel: 'ATUALIZACAO' })).status).toBe(409);
    expect((await atribuir({ pessoa_id: 'p1', papel: 'ATUALIZACAO' })).status).toBe(201);
    expect(
      (await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'SISTEMA', ativo_id: 's1', pessoa_id: 'p1', papel: 'ATUALIZACAO' })).json,
    ).toMatchObject({ erro: 'papel_invalido_para_tipo' });

    // Equipe como Técnico conta para a pendência do sistema.
    expect((await amb.chamar('GET', '/sistemas/s1/pendencias')).json.pendencias).toContain('tecnico');
    await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'SISTEMA', ativo_id: 's1', equipe_id: eq, papel: 'TECNICO' });
    expect((await amb.chamar('GET', '/sistemas/s1/pendencias')).json.pendencias).not.toContain('tecnico');

    // Tela Responsáveis: vínculos com filtros.
    const v = await amb.chamar('GET', '/responsaveis/vinculos?responsavel_tipo=EQUIPE', undefined, 'leitor');
    expect(v.json.map((x: { papel: string; item_nome: string }) => `${x.papel}:${x.item_nome}`)).toEqual(['TECNICO:Folha', 'ATUALIZACAO:Matrícula']);
    expect((await amb.chamar('GET', '/responsaveis/vinculos?papel=ATUALIZACAO&q=pessoa')).json).toHaveLength(1);
    expect((await amb.chamar('GET', '/responsaveis/vinculos?papel=OUTRO')).status).toBe(400);

    const rem = await amb.chamar('DELETE', '/responsaveis', { tipo_ativo: 'DADO', ativo_id: 'd1', equipe_id: eq, papel: 'ATUALIZACAO' });
    expect(rem.json).toEqual([expect.objectContaining({ pessoa_id: 'p1', papel: 'ATUALIZACAO' })]);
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

describe('consumidores com equipe, finalidade e forma de consumo (Etapa 9)', () => {
  it('inclui área e equipe, altera, lista na tela e remove', async () => {
    const eq = await novaEquipe('Grupo executivo', { tipo: 'GRUPO' });
    const base = '/indicadores/i1/consumidores';
    expect((await amb.chamar('POST', base, { area_id: 'dir', equipe_id: eq })).json).toMatchObject({ erro: 'consumidor_obrigatorio' });
    expect((await amb.chamar('POST', base, { area_id: 'dir', forma_consumo: 'INEXISTENTE' })).status).toBe(400);
    const a = await amb.chamar('POST', base, { area_id: 'dir', finalidade: 'Acompanhar o quadro', forma_consumo: 'DASHBOARD' });
    expect(a.json).toMatchObject({ consumidor_tipo: 'AREA', consumidor_nome: 'Diretoria', area_nome: 'Diretoria', forma_consumo: 'DASHBOARD' });
    const e = await amb.chamar('POST', base, { equipe_id: eq, forma_consumo: 'PLANILHA' });
    expect(e.json).toMatchObject({ consumidor_tipo: 'EQUIPE', consumidor_nome: 'Grupo executivo', equipe_tipo: 'GRUPO' });
    expect((await amb.chamar('POST', base, { equipe_id: eq })).status).toBe(409);

    const put = await amb.chamar('PUT', `${base}/equipe/${eq}`, { finalidade: 'Reunião mensal', forma_consumo: 'RELATORIO_GERENCIAL' });
    expect(put.json).toMatchObject({ finalidade: 'Reunião mensal', forma_consumo: 'RELATORIO_GERENCIAL' });
    expect((await amb.chamar('PUT', `${base}/dir`, { frequencia: 'MENSAL' })).json).toMatchObject({ frequencia: 'MENSAL', finalidade: null });

    const lista = await amb.chamar('GET', '/consumidores', undefined, 'leitor');
    expect(lista.json.map((x: { consumidor_nome: string }) => x.consumidor_nome)).toEqual(['Diretoria', 'Grupo executivo']);
    expect((await amb.chamar('GET', '/consumidores?consumidor_tipo=EQUIPE&forma_consumo=RELATORIO_GERENCIAL')).json).toHaveLength(1);
    expect((await amb.chamar('GET', '/indicadores', undefined, 'leitor')).json.find((i: { id: string }) => i.id === 'i1').consumidores_nomes).toBe(
      'Diretoria, Grupo executivo',
    );
    expect((await amb.chamar('GET', `/indicadores?consumidor_equipe_id=${eq}`)).json.map((i: { id: string }) => i.id)).toEqual(['i1']);

    expect((await amb.chamar('DELETE', `${base}/equipe/${eq}`)).status).toBe(204);
    expect((await amb.chamar('GET', base)).json).toHaveLength(1);
    // Informação publicada não aceita mudança de consumidor.
    expect((await amb.chamar('POST', '/indicadores/i2/consumidores', { equipe_id: eq })).status).toBe(409);
  });
});
