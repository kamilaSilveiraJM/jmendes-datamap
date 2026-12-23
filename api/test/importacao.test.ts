import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

/** Etapa 12 — Importação Excel (#28), layout Informações / Dados / Sistemas / Planilhas / Dashboards: modelo, pré-validação, vínculos na linha e confirmação em duas etapas. */
let amb: Awaited<ReturnType<typeof criarAmbiente>>;
const conta = (sql: string) => (amb.db.sql.prepare(sql).get() as { n: number }).n;

const arquivo = () => ({
  abas: {
    informacoes: [
      {
        _linha: 2,
        nome: 'Turnover',
        area: 'RH',
        classificacao: 'Indicador',
        categoria: 'retenção e movimentação',
        frequencia: 'Mensal',
        consumidores: 'Financeiro',
        dados: 'Admissões; Salário base',
        origem: 'Planilha: Controle',
      },
    ],
    dados: [
      { _linha: 2, nome: 'Salário base', area: 'RH', lgpd: 'Dados Pessoais', dono_nome: 'Ana Dona', dono_cargo: 'Gerente', curador_nome: 'Caio Curador', origem: 'Folha', possui_formula: 'Sim', formula_calculo: 'Bruto - descontos' },
      { _linha: 3, nome: 'Admissões', area: 'RH', origem: 'Controle' },
    ],
    sistemas: [{ _linha: 2, nome: 'Folha', area: 'RH', descricao: 'Folha de pagamento', fabricante: 'Fornecedor X', dados: 'Salário base', informacoes: 'Turnover' }],
    planilhas: [{ _linha: 2, nome: 'Controle', area: 'RH', localizacao: 'https://exemplo.com/controle', origem_bruta: 'Extração do ponto', origem_descricao: 'Sistema Ponto, módulo Marcações', dados: 'Admissões', informacoes: 'Turnover' }],
    dashboards: [{ _linha: 2, nome: 'Painel RH', area: 'RH', localizacao: 'https://exemplo.com/painel', origem_bruta: 'Folha', origem_descricao: 'Relatório de headcount' }],
  },
});

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH'), ('fin', 'Financeiro')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  amb.db.sql.exec(`INSERT INTO pessoa (id, nome, cargo, email) VALUES ('p-ana', 'Ana Dona', 'Gerente', 'ana@x.com'), ('p-caio', 'Caio Curador', 'Analista', 'caio@x.com'), ('p-eva', 'Eva Qualquer', 'Analista', 'eva@x.com');
    INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p-ana', 'DONO', 'rh'), ('p-caio', 'CURADOR', NULL)`);
  await amb.chamar('GET', '/me', undefined, 'consulta'); // primeiro acesso: só Consulta
});

describe('Importação Excel (Etapa 12)', () => {
  it('modelo traz as 5 abas, as listas, as áreas e só as pessoas elegíveis; Consulta não importa', async () => {
    const r = await amb.chamar('GET', '/importacao/modelo');
    expect(r.status).toBe(200);
    expect(r.json.abas.map((a: { id: string }) => a.id)).toEqual(['informacoes', 'dados', 'sistemas', 'planilhas', 'dashboards']);
    expect(r.json.abas[3].colunas.map((c: { titulo: string }) => c.titulo)).toContain('Origem dos dados brutos');
    expect(r.json.abas[2].colunas.map((c: { chave: string }) => c.chave)).toEqual(['nome', 'descricao', 'area', 'fabricante', 'dados', 'informacoes']);
    expect(r.json.listas.criticidade.map((i: { codigo: string }) => i.codigo)).toContain('ALTA');
    expect(r.json.listas.categoria_informacao).toHaveLength(13);
    expect(r.json.listas.area.map((i: { rotulo: string }) => i.rotulo)).toEqual(['Financeiro', 'RH']);
    // Dono e Curador do dado: qualquer pessoa ativa, sem exigir perfil (#128).
    expect(r.json.listas.responsavel.map((i: { rotulo: string }) => i.rotulo)).toEqual(expect.arrayContaining(['Ana Dona', 'Caio Curador', 'Eva Qualquer']));
    expect((await amb.chamar('GET', '/importacao/modelo', undefined, 'consulta')).status).toBe(403);
  });

  it('validar não grava; confirmar grava tudo como Ativo, com vínculos da linha, responsáveis e auditoria', async () => {
    const v = await amb.chamar('POST', '/importacao/validar', arquivo(), 'curadora');
    expect(v.status).toBe(200);
    expect(v.json.resultados.filter((r: { erro?: string }) => r.erro)).toEqual([]);
    expect(v.json.validos).toMatchObject({ informacoes: 1, dados: 2, sistemas: 1, planilhas: 1, dashboards: 1 });
    expect(conta('SELECT COUNT(*) n FROM dado')).toBe(0);

    const c = await amb.chamar('POST', '/importacao/confirmar', arquivo(), 'curadora');
    expect(c.status).toBe(201);
    expect(conta("SELECT COUNT(*) n FROM dado WHERE status = 'PUBLICADO' AND ativo = 1")).toBe(2);
    expect(amb.db.sql.prepare("SELECT lgpd, possui_formula, formula_calculo FROM dado WHERE nome = 'Salário base'").get()).toEqual({ lgpd: 'PESSOAL', possui_formula: 1, formula_calculo: 'Bruto - descontos' });
    // Classificação e Categoria aceitam o rótulo da lista e gravam o código.
    expect(amb.db.sql.prepare("SELECT classificacao, categoria, frequencia FROM indicador WHERE nome = 'Turnover'").get()).toMatchObject({ classificacao: 'INDICADOR', categoria: 'RETENCAO_MOVIMENTACAO' });
    expect(conta("SELECT COUNT(*) n FROM indicador WHERE status = 'PUBLICADO' AND ativo = 1")).toBe(1);
    expect(conta("SELECT COUNT(*) n FROM sistema WHERE status = 'PUBLICADO' AND ativo = 1 AND nome = 'Folha'")).toBe(1);
    expect(conta("SELECT COUNT(*) n FROM planilha WHERE status = 'PUBLICADO' AND ativo = 1")).toBe(1);
    expect(conta("SELECT COUNT(*) n FROM relatorio WHERE status = 'PUBLICADO' AND ativo = 1")).toBe(1);
    expect(conta('SELECT COUNT(*) n FROM indicador_consumidor')).toBe(1);
    expect(conta('SELECT COUNT(*) n FROM indicador_dado')).toBe(2);
    expect(conta('SELECT COUNT(*) n FROM indicador_sistema')).toBe(1);
    expect(conta('SELECT COUNT(*) n FROM indicador_planilha')).toBe(1);
    // "Folha" aparece no dado e na fonte: o vínculo entra uma vez só (Origem, sem fonte oficial).
    expect(conta("SELECT COUNT(*) n FROM dado_sistema WHERE papel = 'ORIGEM' AND fonte_oficial = 0")).toBe(1);
    expect(conta('SELECT COUNT(*) n FROM dado_planilha')).toBe(1);
    expect(amb.db.sql.prepare('SELECT nome FROM relatorio').get()).toEqual({ nome: 'Painel RH' }); // Plataforma, audiência, workspace e criticidade saíram do módulo Dashboards
    expect(amb.db.sql.prepare("SELECT localizacao, origem_nome, origem_descricao FROM planilha WHERE nome = 'Controle'").get()).toEqual({
      localizacao: 'https://exemplo.com/controle',
      origem_nome: 'Extração do ponto',
      origem_descricao: 'Sistema Ponto, módulo Marcações',
    });
    expect(amb.db.sql.prepare("SELECT origem_descricao FROM relatorio WHERE nome = 'Painel RH'").get()).toEqual({ origem_descricao: 'Relatório de headcount' });
    expect(conta("SELECT COUNT(*) n FROM ativo_responsavel WHERE tipo_ativo = 'DADO' AND ((papel = 'DONO' AND pessoa_id = 'p-ana') OR (papel = 'CURADOR' AND pessoa_id = 'p-caio'))")).toBe(2);
    expect(conta("SELECT COUNT(*) n FROM auditoria WHERE acao = 'IMPORTACAO'")).toBe(1);
  });

  it('Origem do dado aceita Dashboard (do arquivo ou do catálogo) e a descrição da origem é opcional', async () => {
    const a = arquivo();
    a.abas.dados.push({ _linha: 4, nome: 'Headcount', area: 'RH', origem: 'Dashboard: Painel RH' } as never);
    a.abas.planilhas.push({ _linha: 3, nome: 'Sem descrição', area: 'RH', localizacao: 'https://exemplo.com/x' } as never);
    const c = await amb.chamar('POST', '/importacao/confirmar', a, 'curadora');
    expect(c.status, JSON.stringify(c.json)).toBe(201);
    expect(conta('SELECT COUNT(*) n FROM relatorio_dado')).toBe(1);
    expect(amb.db.sql.prepare("SELECT origem_descricao FROM planilha WHERE nome = 'Sem descrição'").get()).toEqual({ origem_descricao: null });
    const longa = arquivo();
    longa.abas.planilhas[0].origem_descricao = 'x'.repeat(501);
    const v = await amb.chamar('POST', '/importacao/validar', longa, 'curadora');
    expect(v.json.resultados.find((r: { aba: string }) => r.aba === 'planilhas').erro).toBe('origem_descricao_invalido');
  });

  it('aponta duplicidades (catálogo e arquivo), referências e regras por linha; com erro, nada é gravado', async () => {
    await amb.chamar('POST', '/dados', { nome: 'Admissões', area_id: 'rh' });
    const a = arquivo();
    a.abas.dados.push({ _linha: 4, nome: 'salário base', area: 'RH' } as never);
    a.abas.sistemas.push({ _linha: 5, nome: 'Ponto', area: 'Inexistente' } as never);
    a.abas.planilhas.push({ _linha: 6, nome: 'Outra', area: 'RH', localizacao: 'texto solto' } as never);
    a.abas.planilhas.push({ _linha: 7, nome: 'Mais', area: 'RH', dados: 'Nenhum' } as never);
    a.abas.informacoes.push({ _linha: 8, nome: 'Duas origens', area: 'RH', origem: 'Folha; Controle' } as never);

    const v = await amb.chamar('POST', '/importacao/validar', a, 'curadora');
    const erro = (aba: string, linha: number) => v.json.resultados.find((r: { aba: string; linha: number }) => r.aba === aba && r.linha === linha)?.erro;
    expect(erro('dados', 3)).toBe('nome_duplicado_na_area');
    expect(erro('dados', 4)).toBe('duplicado_no_arquivo');
    expect(erro('sistemas', 5)).toBe('area_invalida');
    expect(erro('planilhas', 6)).toBe('localizacao_invalida');
    expect(erro('planilhas', 7)).toBe('dado_nao_encontrado');
    expect(erro('informacoes', 8)).toBe('origem_unica');
    expect(v.json.pode_confirmar).toBe(false);
    const c = await amb.chamar('POST', '/importacao/confirmar', a, 'curadora');
    expect(c.status).toBe(409);
    expect(conta('SELECT COUNT(*) n FROM dado')).toBe(1);
  });

  it('confere responsáveis (qualquer pessoa ativa, cargo, um só Dono), permissão por área e o tamanho do arquivo', async () => {
    const v = await amb.chamar(
      'POST',
      '/importacao/validar',
      {
        abas: {
          dados: [
            { nome: 'A', area: 'RH', dono_nome: 'Eva Qualquer', curador_nome: 'Eva Qualquer' },
            { nome: 'B', area: 'RH', dono_nome: 'Ana Dona', dono_cargo: 'Diretora' },
            { nome: 'C', area: 'RH', dono_nome: 'Ana Dona; Caio Curador' },
            { nome: 'D', area: 'RH', curador_nome: 'Fulano' },
            { nome: 'E', area: 'Financeiro' },
            { nome: 'F', area: 'RH', lgpd: 'Inválido' },
          ],
          sistemas: [{ nome: 'G', area: 'Financeiro' }],
        },
      },
      'curadora',
    );
    expect(v.json.resultados.map((r: { erro?: string }) => r.erro)).toEqual([
      undefined,
      'dono_cargo_divergente',
      'dono_unico',
      'curador_nao_encontrado',
      'acesso_negado',
      'lgpd_invalido',
      'acesso_negado',
    ]);
    const muitas = Array.from({ length: 501 }, (_, i) => ({ nome: `D${i}`, area: 'RH' }));
    expect((await amb.chamar('POST', '/importacao/validar', { abas: { dados: muitas } }, 'curadora')).json.erro).toBe('importacao_muito_grande');
    expect((await amb.chamar('POST', '/importacao/validar', { abas: {} }, 'curadora')).json.erro).toBe('importacao_vazia');
  });

  it('nome repetido entre tipos pede o prefixo Tipo: Nome; vínculo exige item editável (#43)', async () => {
    amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('s1', 'Folha', 'rh'); INSERT INTO planilha (id, nome, area_id) VALUES ('pl1', 'Folha', 'rh')");
    amb.db.sql.exec("INSERT INTO dado (id, nome, area_id, status) VALUES ('d-fin', 'Custo', 'fin', 'PUBLICADO')");
    const v = await amb.chamar(
      'POST',
      '/importacao/validar',
      {
        abas: {
          informacoes: [
            { nome: 'I1', area: 'RH', origem: 'Folha' },
            { nome: 'I2', area: 'RH', origem: 'Planilha: Folha' },
          ],
          sistemas: [{ nome: 'Nova', area: 'RH', dados: 'Custo' }],
        },
      },
      'curadora',
    );
    expect(v.json.resultados.map((r: { erro?: string }) => r.erro)).toEqual(['fonte_ambiguo', undefined, 'acesso_negado']);
  });
});
