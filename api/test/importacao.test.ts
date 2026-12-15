import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

/** Etapa 12 — Importação Excel (#28): modelo, pré-validação, duplicidades e confirmação em duas etapas. */
let amb: Awaited<ReturnType<typeof criarAmbiente>>;
const conta = (sql: string) => (amb.db.sql.prepare(sql).get() as { n: number }).n;

const arquivo = () => ({
  abas: {
    sistemas: [{ _linha: 2, nome: 'Folha', area: 'rh', criticidade: 'Alta' }],
    dados: [
      { _linha: 2, nome: 'Salário base', area: 'RH', lgpd: 'Dados Pessoais', criticidade: 'ALTA' },
      { _linha: 3, nome: 'Admissões', area: 'RH' },
    ],
    dashboards: [{ _linha: 2, nome: 'Painel RH', area: 'RH', plataforma: 'Folha' }],
    informacoes: [
      { _linha: 2, nome: 'Turnover', area: 'RH', classificacao: 'Indicador', categoria: 'retenção e movimentação' },
    ],
    vinculos: [
      { _linha: 2, tipo_a: 'Informação', nome_a: 'Turnover', area_a: 'RH', tipo_b: 'Dado', nome_b: 'Admissões', area_b: 'RH' },
      { _linha: 3, tipo_a: 'Sistema', nome_a: 'Folha', area_a: 'RH', tipo_b: 'Dado', nome_b: 'Salário base', area_b: 'RH', papel: 'Origem', fonte_oficial: 'Sim' },
      { _linha: 4, tipo_a: 'Informação', nome_a: 'Turnover', area_a: 'RH', tipo_b: 'Dashboard', nome_b: 'Painel RH', area_b: 'RH' },
    ],
  },
});

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  await amb.chamar('GET', '/me', undefined, 'consulta'); // primeiro acesso: só Consulta
});

describe('Importação Excel (Etapa 12)', () => {
  it('modelo traz as abas, as listas usadas e as áreas ativas; Consulta não importa', async () => {
    const r = await amb.chamar('GET', '/importacao/modelo');
    expect(r.status).toBe(200);
    expect(r.json.abas.map((a: { id: string }) => a.id)).toEqual(['sistemas', 'planilhas', 'dados', 'dashboards', 'informacoes', 'vinculos']);
    expect(r.json.listas.criticidade.map((i: { codigo: string }) => i.codigo)).toContain('ALTA');
    expect(r.json.listas.categoria_informacao).toHaveLength(13);
    expect(r.json.listas.classificacao_informacao).toHaveLength(6);
    expect(r.json.areas).toEqual(['Financeiro', 'RH']);
    expect((await amb.chamar('GET', '/importacao/modelo', undefined, 'consulta')).status).toBe(403);
  });

  it('validar não grava; confirmar grava tudo em Rascunho, com referências do próprio arquivo e auditoria', async () => {
    const v = await amb.chamar('POST', '/importacao/validar', arquivo(), 'curadora');
    expect(v.status).toBe(200);
    expect(v.json.erros).toBe(0);
    expect(v.json.validos).toEqual({ sistemas: 1, dados: 2, dashboards: 1, informacoes: 1, vinculos: 3 });
    expect(conta('SELECT COUNT(*) n FROM dado')).toBe(0);

    const c = await amb.chamar('POST', '/importacao/confirmar', arquivo(), 'curadora');
    expect(c.status).toBe(201);
    expect(conta("SELECT COUNT(*) n FROM dado WHERE status = 'RASCUNHO'")).toBe(2);
    expect(amb.db.sql.prepare("SELECT lgpd, criticidade FROM dado WHERE nome = 'Salário base'").get()).toEqual({ lgpd: 'PESSOAL', criticidade: 'ALTA' });
    expect(conta('SELECT COUNT(*) n FROM relatorio r JOIN sistema s ON s.id = r.sistema_id')).toBe(1);
    expect(conta('SELECT COUNT(*) n FROM indicador_relatorio')).toBe(1); // Origem: dashboard pela aba Vínculos
    // Classificação e Categoria aceitam o rótulo da lista (sem diferenciar maiúsculas/acentos) e gravam o código.
    expect(amb.db.sql.prepare("SELECT classificacao, categoria FROM indicador WHERE nome = 'Turnover'").get()).toEqual({
      classificacao: 'INDICADOR',
      categoria: 'RETENCAO_MOVIMENTACAO',
    });
    expect(conta('SELECT COUNT(*) n FROM indicador_dado')).toBe(1);
    expect(conta("SELECT COUNT(*) n FROM dado_sistema WHERE papel = 'ORIGEM' AND fonte_oficial = 1")).toBe(1);
    expect(conta("SELECT COUNT(*) n FROM auditoria WHERE acao = 'IMPORTACAO'")).toBe(1);
    expect(conta("SELECT COUNT(*) n FROM auditoria WHERE acao = 'INCLUSAO' AND tipo_ativo <> 'PESSOA'")).toBe(8);
  });

  it('relatório aponta duplicidades (catálogo e arquivo) e erros por linha; com erro, nada é gravado', async () => {
    await amb.chamar('POST', '/dados', { nome: 'Admissões', area_id: 'rh' });
    const a = arquivo();
    a.abas.dados.push({ _linha: 4, nome: 'salário base', area: 'RH' });
    a.abas.sistemas.push({ _linha: 3, nome: 'Ponto', area: 'Inexistente', criticidade: 'Alta' });
    a.abas.dashboards.push({ _linha: 3, nome: 'Outro', area: 'RH', plataforma: 'Nenhum' });
    const v = await amb.chamar('POST', '/importacao/validar', a, 'curadora');
    const erro = (aba: string, linha: number) => v.json.resultados.find((r: { aba: string; linha: number }) => r.aba === aba && r.linha === linha)?.erro;
    expect(erro('dados', 3)).toBe('nome_duplicado_na_area');
    expect(erro('dados', 4)).toBe('duplicado_no_arquivo');
    expect(erro('sistemas', 3)).toBe('area_invalida');
    expect(erro('dashboards', 3)).toBe('plataforma_invalido');
    expect(v.json.pode_confirmar).toBe(false);
    const c = await amb.chamar('POST', '/importacao/confirmar', a, 'curadora');
    expect(c.status).toBe(409);
    expect(conta('SELECT COUNT(*) n FROM dado')).toBe(1);
  });

  it('confere permissão por área, valores de lista e o tamanho do arquivo', async () => {
    const v = await amb.chamar(
      'POST',
      '/importacao/validar',
      { abas: { dados: [{ _linha: 2, nome: 'Receita', area: 'Financeiro' }, { _linha: 3, nome: 'X', area: 'RH', criticidade: 'Altíssima' }] } },
      'curadora',
    );
    expect(v.json.resultados.map((r: { erro?: string }) => r.erro)).toEqual(['acesso_negado', 'criticidade_invalido']);
    const muitas = Array.from({ length: 501 }, (_, i) => ({ nome: `D${i}`, area: 'RH' }));
    expect((await amb.chamar('POST', '/importacao/validar', { abas: { dados: muitas } }, 'curadora')).json.erro).toBe('importacao_muito_grande');
    expect((await amb.chamar('POST', '/importacao/validar', { abas: {} }, 'curadora')).json.erro).toBe('importacao_vazia');
  });

  it('vínculo só entre pares permitidos, com papel válido e sem repetir o que já existe', async () => {
    await amb.chamar('POST', '/importacao/confirmar', arquivo(), 'curadora');
    const v = await amb.chamar(
      'POST',
      '/importacao/validar',
      {
        abas: {
          vinculos: [
            { tipo_a: 'Dashboard', nome_a: 'Painel RH', area_a: 'RH', tipo_b: 'Sistema', nome_b: 'Folha', area_b: 'RH' },
            { tipo_a: 'Dado', nome_a: 'Admissões', area_a: 'RH', tipo_b: 'Sistema', nome_b: 'Folha', area_b: 'RH', papel: 'Leitura' },
            { tipo_a: 'Dado', nome_a: 'Admissões', area_a: 'RH', tipo_b: 'Informação', nome_b: 'Turnover', area_b: 'RH' },
          ],
        },
      },
      'curadora',
    );
    expect(v.json.resultados.map((r: { erro?: string }) => r.erro)).toEqual(['vinculo_nao_permitido', 'papel_invalido', 'vinculo_ja_existe']);
  });

  it('vínculo Informação–Dado exige a informação editável: não altera informação de outra área (#43)', async () => {
    amb.db.sql.exec("INSERT INTO indicador (id, nome, area_id) VALUES ('i-fin', 'Margem', 'fin')");
    const v = await amb.chamar(
      'POST',
      '/importacao/validar',
      {
        abas: {
          dados: [{ nome: 'Custo', area: 'RH' }],
          vinculos: [{ tipo_a: 'Dado', nome_a: 'Custo', area_a: 'RH', tipo_b: 'Informação', nome_b: 'Margem', area_b: 'Financeiro' }],
          informacoes: [{ nome: 'Nova', area: 'RH' }, null],
        },
      },
      'curadora',
    );
    expect(v.json.resultados.filter((r: { aba: string }) => r.aba !== 'dados').map((r: { erro?: string }) => r.erro)).toEqual([undefined, 'linha_invalida', 'acesso_negado']);
  });
});
