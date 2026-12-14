import { beforeEach, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';

/** Etapa 11 — Configurações: parâmetros novos, exigências na submissão, revisão periódica, sino e auditoria geral. */
let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let ind: string;
let dado: string;

const pessoa = (oid: string) => (amb.db.sql.prepare('SELECT id FROM pessoa WHERE entra_oid = ?').get(oid) as { id: string }).id;
const atribuir = async (tipo: string, id: string, oid: string, papel: string) =>
  expect((await amb.chamar('POST', '/responsaveis', { tipo_ativo: tipo, ativo_id: id, pessoa_id: pessoa(oid), papel })).status).toBe(201);
const agir = (tipo: string, id: string, acao: string, oid: string, corpo?: unknown) => amb.chamar('POST', `/workflow/${tipo}/${id}/${acao}`, corpo, oid);
const param = (chave: string, valor: unknown) => amb.chamar('PUT', `/admin/parametros/${chave}`, { valor });
const linha = (sql: string, ...p: unknown[]) => amb.db.sql.prepare(sql).get(...p) as Record<string, unknown>;
const publicarDado = async () => {
  expect((await agir('dado', dado, 'submeter', 'curadora')).status).toBe(200);
  expect((await agir('dado', dado, 'aprovar', 'dona')).status).toBe(200);
};

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  await amb.darPerfil('dona', 'DONO', 'rh');
  await amb.darPerfil('outra-dona', 'DONO', 'rh');
  dado = (await amb.chamar('POST', '/dados', { nome: 'Desligamentos', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' })).json.id;
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  // Informação não tem responsáveis próprios (14/12/2026): vale o perfil na área.
  await atribuir('DADO', dado, 'curadora', 'CURADOR');
  await atribuir('DADO', dado, 'dona', 'DONO');
  // Exigência de vínculo é o padrão: o dado precisa de uma fonte para ser submetido.
  const sis = (await amb.chamar('POST', '/sistemas', { nome: 'Folha', area_id: 'rh' })).json.id;
  amb.db.sql.prepare('INSERT INTO dado_sistema (dado_id, sistema_id, papel) VALUES (?, ?, ?)').run(dado, sis, 'ORIGEM');
});

describe('Configurações (Etapa 11)', () => {
  it('parâmetros novos validam valores e só a página inicial e o nome ficam públicos', async () => {
    expect((await param('pagina_inicial', 'mapa')).status).toBe(200);
    expect((await param('pagina_inicial', 'admin')).status).toBe(400);
    expect((await param('revisao_padrao', 'MENSAL')).status).toBe(400);
    expect((await param('notificar_fila', 'talvez')).status).toBe(400);
    const cfg = await amb.chamar('GET', '/config', undefined, 'leitor');
    expect(cfg.status).toBe(200);
    expect(cfg.json).toEqual({ produto_nome: expect.any(String), pagina_inicial: 'mapa' });
    expect((await amb.chamar('PUT', '/admin/parametros/pagina_inicial', { valor: 'fontes' }, 'dona')).status).toBe(403);
  });

  it('exigências na submissão seguem os parâmetros (vínculo e Responsável técnico)', async () => {
    let r = await agir('indicador', ind, 'submeter', 'curadora');
    expect(r.status).toBe(409);
    expect(r.json.pendencias).toContain('dados');
    await param('exigir_vinculo_na_submissao', '0');
    await param('exigir_tecnico_na_submissao', '1');
    // Responsável técnico vale para itens com responsáveis (o dado); a informação não tem mais (14/12/2026).
    r = await agir('dado', dado, 'submeter', 'curadora');
    expect(r.json.pendencias).toEqual(['tecnico']);
    await atribuir('DADO', dado, 'outra-dona', 'TECNICO');
    expect((await agir('dado', dado, 'submeter', 'curadora')).status).toBe(200);
    expect((await agir('indicador', ind, 'submeter', 'curadora')).status).toBe(200);
  });

  it('dado sem fonte não é submetido enquanto o vínculo for exigido', async () => {
    amb.db.sql.prepare('DELETE FROM dado_sistema WHERE dado_id = ?').run(dado);
    const r = await agir('dado', dado, 'submeter', 'curadora');
    expect(r.json.pendencias).toContain('fonte');
  });

  it('publicação calcula a próxima revisão pela periodicidade padrão; confirmação recalcula', async () => {
    await param('revisao_padrao', 'SEMESTRAL');
    await publicarDado();
    const esperado = linha("SELECT date('now', '+6 months') AS d").d;
    expect(linha('SELECT proxima_revisao FROM dado WHERE id = ?', dado).proxima_revisao).toBe(esperado);

    // Item com periodicidade própria prevalece sobre a padrão.
    amb.db.sql.prepare("UPDATE dado SET freq_recertificacao = 'TRIMESTRAL', proxima_revisao = date('now', '-1 day') WHERE id = ?").run(dado);
    expect((await agir('dado', dado, 'confirmar-revisao', 'curadora')).status).toBe(403);
    const r = await agir('dado', dado, 'confirmar-revisao', 'dona', { comentario: 'Sem mudanças' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(r.json).toMatchObject({ status: 'PUBLICADO', proxima_revisao: linha("SELECT date('now', '+3 months') AS d").d });
    expect(linha("SELECT resultado FROM recertificacao WHERE ativo_id = ? AND tipo_ativo = 'DADO'", dado).resultado).toBe('CONFIRMADO');
    expect((await agir('indicador', ind, 'confirmar-revisao', 'dona')).status).toBe(409); // só publicado
  });

  it('sino: fila para o Dono e revisões vencidas só para Dono e Curador do item', async () => {
    await agir('dado', dado, 'submeter', 'curadora');
    let n = (await amb.chamar('GET', '/workflow/notificacoes', undefined, 'dona')).json;
    expect(n.itens).toEqual([expect.objectContaining({ motivo: 'APROVACAO', id: dado })]);
    await agir('dado', dado, 'aprovar', 'dona');
    amb.db.sql.prepare("UPDATE dado SET proxima_revisao = date('now', '-2 days') WHERE id = ?").run(dado);
    for (const oid of ['dona', 'curadora']) {
      n = (await amb.chamar('GET', '/workflow/notificacoes', undefined, oid)).json;
      expect(n.itens).toEqual([expect.objectContaining({ motivo: 'REVISAO_VENCIDA', tipo_ativo: 'DADO', id: dado })]);
    }
    expect((await amb.chamar('GET', '/workflow/notificacoes', undefined, 'outra-dona')).json.total).toBe(0);

    // A vencer dentro do lembrete aparece; fora dele, não.
    await param('alertas_dias', '10');
    amb.db.sql.prepare("UPDATE dado SET proxima_revisao = date('now', '+9 days') WHERE id = ?").run(dado);
    expect((await amb.chamar('GET', '/workflow/notificacoes', undefined, 'dona')).json.itens[0].motivo).toBe('REVISAO_A_VENCER');
    amb.db.sql.prepare("UPDATE dado SET proxima_revisao = date('now', '+20 days') WHERE id = ?").run(dado);
    expect((await amb.chamar('GET', '/workflow/notificacoes', undefined, 'dona')).json.total).toBe(0);

    await param('notificar_revisao', '0');
    amb.db.sql.prepare("UPDATE dado SET proxima_revisao = date('now', '-2 days') WHERE id = ?").run(dado);
    expect((await amb.chamar('GET', '/workflow/notificacoes', undefined, 'dona')).json.total).toBe(0);
  });

  it('Visão geral aponta revisões vencidas', async () => {
    await publicarDado();
    amb.db.sql.prepare("UPDATE dado SET proxima_revisao = date('now', '-1 day') WHERE id = ?").run(dado);
    const v = (await amb.chamar('GET', '/visao-geral', undefined, 'leitor')).json;
    expect(v.atencao.revisoes_vencidas).toEqual({ total: 1, nomes: ['Desligamentos'] });
  });

  it('auditoria geral: só Admin, com filtros por ação e data', async () => {
    await param('pagina_inicial', 'mapa');
    const r = await amb.chamar('GET', '/admin/auditoria?acao=ALTERACAO&objeto=config_parametro');
    expect(r.status).toBe(200);
    expect(r.json[0]).toMatchObject({ acao: 'ALTERACAO', objeto: 'CONFIG_PARAMETRO', mudancas: [{ campo: 'valor', antes: 'visao-geral', depois: 'mapa' }] });
    expect((await amb.chamar('GET', '/admin/auditoria?acao=APAGAR')).status).toBe(400);
    expect((await amb.chamar('GET', '/admin/auditoria?de=ontem')).status).toBe(400);
    expect((await amb.chamar('GET', '/admin/auditoria?de=2000-01-01&ate=2000-01-02')).json).toEqual([]);
    expect((await amb.chamar('GET', '/admin/auditoria', undefined, 'dona')).status).toBe(403);
  });
});
