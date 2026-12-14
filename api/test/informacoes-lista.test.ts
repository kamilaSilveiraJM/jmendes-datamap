import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

let amb: Awaited<ReturnType<typeof criarAmbiente>>;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec(`INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('dir', 'Diretoria');
    INSERT INTO indicador (id, nome, area_id, status) VALUES ('i1', 'Efetivo', 'rh', 'PUBLICADO'), ('i2', 'Turnover', 'rh', 'SUBMETIDO');
    INSERT INTO dado (id, nome, area_id) VALUES ('d1', 'Matrícula', 'rh'), ('d2', 'Lotação', 'rh');
    INSERT INTO dado (id, nome, area_id, ativo) VALUES ('d3', 'Antigo', 'rh', 0);
    INSERT INTO indicador_dado (indicador_id, dado_id) VALUES ('i1', 'd1'), ('i1', 'd2'), ('i1', 'd3');
    INSERT INTO indicador_consumidor (indicador_id, area_id) VALUES ('i1', 'dir')`);
});

describe('lista de informações (Etapa 7)', () => {
  it('traz status agrupado, nº de dados ativos e nomes dos consumidores', async () => {
    const r = await amb.chamar('GET', '/indicadores', undefined, 'leitor');
    expect(r.json).toEqual([
      expect.objectContaining({ nome: 'Efetivo', status_grupo: 'VALIDADA', n_dados: 2, consumidores_nomes: 'Diretoria' }),
      expect.objectContaining({ nome: 'Turnover', status_grupo: 'EM_VALIDACAO', n_dados: 0, consumidores_nomes: null }),
    ]);
  });

  it('filtra pelo status agrupado e recusa valor fora da lista', async () => {
    const r = await amb.chamar('GET', '/indicadores?status=EM_VALIDACAO');
    expect(r.json.map((i: { nome: string }) => i.nome)).toEqual(['Turnover']);
    expect((await amb.chamar('GET', '/indicadores?status=PUBLICADO')).status).toBe(400);
  });

  it('filtra por responsável (pessoa ou equipe) e por consumidor equipe, com as opções dos filtros', async () => {
    amb.db.sql.exec(`INSERT INTO pessoa (id, nome) VALUES ('p-ana', 'Ana');
      INSERT INTO equipe (id, nome) VALUES ('e-bi', 'Time BI');
      INSERT INTO ativo_responsavel (tipo_ativo, ativo_id, pessoa_id, equipe_id, papel) VALUES
        ('INDICADOR', 'i1', 'p-ana', NULL, 'DONO'), ('INDICADOR', 'i2', NULL, 'e-bi', 'TECNICO'), ('DADO', 'd1', NULL, 'e-bi', 'TECNICO');
      INSERT INTO indicador_consumidor (indicador_id, equipe_id) VALUES ('i2', 'e-bi')`);
    const nomes = async (q: string) => (await amb.chamar('GET', `/indicadores?${q}`)).json.map((i: { nome: string }) => i.nome);
    expect(await nomes('responsavel_pessoa_id=p-ana')).toEqual(['Efetivo']);
    expect(await nomes('responsavel_equipe_id=e-bi')).toEqual(['Turnover']);
    expect(await nomes('consumidor_equipe_id=e-bi')).toEqual(['Turnover']);
    expect(await nomes('consumidor_area_id=dir')).toEqual(['Efetivo']);

    const f = (await amb.chamar('GET', '/indicadores/filtros', undefined, 'leitor')).json;
    expect(f.responsaveis).toEqual([
      { tipo: 'PESSOA', id: 'p-ana', nome: 'Ana' },
      { tipo: 'EQUIPE', id: 'e-bi', nome: 'Time BI' },
    ]);
    expect(f.consumidores).toEqual([
      { tipo: 'AREA', id: 'dir', nome: 'Diretoria' },
      { tipo: 'EQUIPE', id: 'e-bi', nome: 'Time BI' },
    ]);
  });
});
