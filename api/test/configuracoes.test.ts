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
    for (const chave of ['revisao_padrao', 'notificar_fila', 'notificar_revisao', 'alertas_dias']) expect((await param(chave, '1')).status, chave).toBe(404);
    const cfg = await amb.chamar('GET', '/config', undefined, 'leitor');
    expect(cfg.status).toBe(200);
    expect(cfg.json).toEqual({ produto_nome: expect.any(String), pagina_inicial: 'mapa' });
    expect((await amb.chamar('PUT', '/admin/parametros/pagina_inicial', { valor: 'fontes' }, 'dona')).status).toBe(403);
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
