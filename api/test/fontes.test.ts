import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  await amb.chamar('GET', '/me'); // cria o admin
  amb.db.sql.exec(`INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dir', 'Diretoria');
    INSERT INTO pessoa (id, nome) VALUES ('p1', 'Pessoa Um');
    INSERT INTO pessoa (id, nome, ativo) VALUES ('p2', 'Pessoa Inativa', 0);
    INSERT INTO sistema (id, nome, area_id, fabricante, status) VALUES ('s1', 'Folha', 'rh', 'Fornecedor X', 'PUBLICADO');
    INSERT INTO sistema (id, nome, area_id) VALUES ('s2', 'Ponto', 'rh');
    INSERT INTO planilha (id, nome, area_id, status) VALUES ('pl1', 'Controle de férias', 'rh', 'SUBMETIDO');
    INSERT INTO relatorio (id, nome, area_id, sistema_id) VALUES ('r1', 'Painel RH', 'rh', 's1');
    INSERT INTO indicador (id, nome, area_id) VALUES ('i1', 'Efetivo', 'rh'), ('i2', 'Férias vencidas', 'rh');
    INSERT INTO dado (id, nome, area_id) VALUES ('d1', 'Matrícula', 'rh'), ('d2', 'Lotação', 'rh');
    INSERT INTO dado (id, nome, area_id, ativo) VALUES ('d3', 'Antigo', 'rh', 0);
    INSERT INTO dado_sistema (dado_id, sistema_id, papel) VALUES ('d1', 's1', 'ORIGEM'), ('d1', 's1', 'DESTINO'), ('d2', 's1', 'ORIGEM'), ('d3', 's1', 'ORIGEM');
    INSERT INTO indicador_dado (indicador_id, dado_id) VALUES ('i1', 'd1');
    INSERT INTO indicador_planilha (indicador_id, planilha_id) VALUES ('i2', 'pl1');
    INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES ('i1', 'dir')`);
});

describe('lista de fontes (Etapa 8)', () => {
  it('dados vinculados trazem descrição, Dono e Curador do dado (#193)', async () => {
    amb.db.sql.exec(`UPDATE dado SET descricao = 'Número de registro do colaborador' WHERE id = 'd1';
      INSERT INTO pessoa (id, nome) VALUES ('p3', 'Pessoa Três');
      INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, papel) VALUES ('DADO', 'd1', 'p1', 'DONO'), ('DADO', 'd1', 'p3', 'CURADOR');
      INSERT INTO dado_planilha (dado_id, planilha_id) VALUES ('d1', 'pl1'), ('d2', 'pl1')`);
    const sis = await amb.chamar('GET', '/fontes/SISTEMA/s1/vinculos', undefined, 'leitor');
    expect(sis.json.dados.find((d: { dado_id: string }) => d.dado_id === 'd1')).toMatchObject({
      descricao: 'Número de registro do colaborador',
      dono_nome: 'Pessoa Um',
      curador_nome: 'Pessoa Três',
    });
    const pl = await amb.chamar('GET', '/fontes/PLANILHA/pl1/vinculos', undefined, 'leitor');
    expect(pl.json.dados.map((d: { nome: string; dono_nome: string | null }) => [d.nome, d.dono_nome])).toEqual([['Lotação', null], ['Matrícula', 'Pessoa Um']]);
  });

  it('junta sistemas, planilhas e dashboards com dados e informações ativos', async () => {
    const r = await amb.chamar('GET', '/fontes', undefined, 'leitor');
    expect(r.status).toBe(200);
    expect(r.json.map((f: { tipo: string; nome: string }) => `${f.tipo}:${f.nome}`)).toEqual([
      'PLANILHA:Controle de férias',
      'SISTEMA:Folha',
      'RELATORIO:Painel RH',
      'SISTEMA:Ponto',
    ]);
    const folha = r.json.find((f: { id: string }) => f.id === 's1');
    expect(folha).toMatchObject({ n_dados: 2, n_informacoes: 1, status_grupo: 'VALIDADA', detalhe: 'Fornecedor X' });
    expect(r.json.find((f: { id: string }) => f.id === 'pl1')).toMatchObject({ n_dados: 0, n_informacoes: 1, status_grupo: 'EM_VALIDACAO' });
    expect(r.json.find((f: { id: string }) => f.id === 'r1')).toMatchObject({ detalhe: 'Folha' });
  });

  it('filtra por tipo, nome, dado, informação e status; recusa tipo e status desconhecidos', async () => {
    const nomes = async (q: string) => (await amb.chamar('GET', `/fontes?${q}`)).json.map((f: { nome: string }) => f.nome);
    expect(await nomes('tipo=SISTEMA')).toEqual(['Folha', 'Ponto']);
    expect(await nomes('q=pain')).toEqual(['Painel RH']);
    expect(await nomes('dado=matr')).toEqual(['Folha']);
    expect(await nomes('dado=antigo')).toEqual([]);
    expect(await nomes('informacao=f%C3%A9rias')).toEqual(['Controle de férias']);
    expect(await nomes('status=RASCUNHO')).toEqual(['Painel RH', 'Ponto']);
    expect((await amb.chamar('GET', '/fontes?tipo=PROCESSO')).status).toBe(400);
    expect((await amb.chamar('GET', '/fontes?status=PUBLICADO')).status).toBe(400);
  });
});

describe('vínculos da fonte e módulos do sistema (Etapa 8)', () => {
  it('cadastra módulos, usa no vínculo com responsável pela atualização e mostra nos vínculos da fonte', async () => {
    const m = await amb.chamar('POST', '/sistemas/s2/modulos', { nome: 'Banco de horas' });
    expect(m.status).toBe(201);
    expect((await amb.chamar('POST', '/sistemas/s2/modulos', { nome: 'BANCO DE HORAS' })).status).toBe(409);

    const inc = await amb.chamar('POST', '/sistemas/s2/dados', { dado_id: 'd1', papel: 'ORIGEM', modulo_id: m.json.id, responsavel_atualizacao_id: 'p1' });
    expect(inc.status).toBe(201);
    // Alterar só o responsável mantém módulo e fonte oficial.
    await amb.chamar('PUT', '/sistemas/s2/dados/d1/ORIGEM', { fonte_oficial: true });
    const alt = await amb.chamar('PUT', '/sistemas/s2/dados/d1/ORIGEM', { responsavel_atualizacao_id: null });
    expect(alt.json).toMatchObject({ modulo_id: m.json.id, responsavel_atualizacao_id: null, fonte_oficial: 1 });
    await amb.chamar('PUT', '/sistemas/s2/dados/d1/ORIGEM', { responsavel_atualizacao_id: 'p1' });

    const v = await amb.chamar('GET', '/fontes/SISTEMA/s2/vinculos', undefined, 'leitor');
    expect(v.json.dados).toEqual([
      expect.objectContaining({ dado_id: 'd1', papel: 'ORIGEM', modulo_nome: 'Banco de horas', responsavel_atualizacao_nome: 'Pessoa Um', informacoes: [{ id: 'i1', nome: 'Efetivo' }] }),
    ]);
    expect(v.json.informacoes.map((i: { nome: string }) => i.nome)).toEqual(['Efetivo']);
    expect(v.json.consumidores).toEqual([{ id: 'dir', nome: 'Diretoria' }]);

    const lista = await amb.chamar('GET', '/sistemas/s2/modulos');
    expect(lista.json).toEqual([{ id: m.json.id, nome: 'Banco de horas', n_vinculos: 1 }]);
    expect((await amb.chamar('DELETE', `/sistemas/s2/modulos/${m.json.id}`)).status).toBe(409);
  });

  it('recusa módulo de outro sistema e responsável inativo', async () => {
    const m = await amb.chamar('POST', '/sistemas/s2/modulos', { nome: 'Escala' });
    amb.db.sql.exec("UPDATE sistema SET status = 'RASCUNHO' WHERE id = 's1'");
    const outro = await amb.chamar('POST', '/sistemas/s1/dados', { dado_id: 'd2', papel: 'DESTINO', modulo_id: m.json.id });
    expect(outro).toMatchObject({ status: 400 });
    const inativo = await amb.chamar('POST', '/sistemas/s2/dados', { dado_id: 'd2', papel: 'ORIGEM', responsavel_atualizacao_id: 'p2' });
    expect(inativo).toMatchObject({ status: 400 });
    expect((await amb.chamar('DELETE', `/sistemas/s2/modulos/${m.json.id}`)).status).toBe(204);
  });

  it('módulos de sistema se alteram sem trava de status; negado a quem não edita; 404 para fonte inexistente', async () => {
    expect((await amb.chamar('POST', '/sistemas/s1/modulos', { nome: 'Cálculo' })).status).toBe(201);
    expect((await amb.chamar('POST', '/sistemas/s1/modulos', { nome: 'Outro' }, 'leitor')).status).toBe(403);
    expect((await amb.chamar('GET', '/fontes/PLANILHA/nao-existe/vinculos')).status).toBe(404);
    expect((await amb.chamar('GET', '/fontes/PLANILHA/pl1/vinculos')).json).toMatchObject({ dados: [], informacoes: [{ nome: 'Férias vencidas' }] });
  });
});
