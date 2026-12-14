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
const status = (tabela: string, id: string) => (amb.db.sql.prepare(`SELECT status FROM ${tabela} WHERE id = ?`).get(id) as { status: string }).status;

beforeEach(async () => {
  amb = await criarAmbiente();
  amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('rh', 'RH')");
  await amb.darPerfil('curadora', 'CURADOR', 'rh');
  await amb.darPerfil('dona', 'DONO', 'rh');
  await amb.darPerfil('outra-dona', 'DONO', 'rh');
  dado = (await amb.chamar('POST', '/dados', { nome: 'Desligamentos', area_id: 'rh', criticidade: 'ALTA', lgpd: 'PESSOAL' })).json.id;
  // Etapa 11: submissão exige ao menos uma fonte para o dado (exigir_vinculo_na_submissao).
  amb.db.sql.exec("INSERT INTO sistema (id, nome, area_id) VALUES ('folha', 'Folha', 'rh')");
  amb.db.sql.prepare("INSERT INTO dado_sistema (dado_id, sistema_id, papel) VALUES (?, 'folha', 'ORIGEM')").run(dado);
  ind = (await amb.chamar('POST', '/indicadores', { nome: 'Turnover', area_id: 'rh' })).json.id;
  await amb.chamar('POST', `/indicadores/${ind}/dados`, { dado_id: dado });
  // Informação não tem responsáveis próprios (14/12/2026): papéis vêm dos perfis na área (curadora e donas de RH).
  await atribuir('DADO', dado, 'curadora', 'CURADOR');
  await atribuir('DADO', dado, 'dona', 'DONO');
});

describe('workflow (RF-WKF-001)', () => {
  it('ciclo completo: submete, revisa, aprova e publica com snapshot e histórico', async () => {
    expect((await agir('dado', dado, 'submeter', 'curadora')).json.status).toBe('SUBMETIDO');
    expect((await agir('dado', dado, 'iniciar-revisao', 'dona')).json.status).toBe('EM_REVISAO');
    const r = await agir('dado', dado, 'aprovar', 'dona', { comentario: 'Ok' });
    expect(r.status, JSON.stringify(r.json)).toBe(200);
    expect(status('dado', dado)).toBe('PUBLICADO');
    const snap = amb.db.sql.prepare("SELECT numero, snapshot FROM revisao WHERE tipo_ativo = 'DADO'").get() as { numero: number; snapshot: string };
    expect(snap.numero).toBe(1);
    expect(JSON.parse(snap.snapshot)).toMatchObject({ item: { nome: 'Desligamentos', status: 'PUBLICADO' }, indicadores: [{ indicador_id: ind }] });
    const hist = (await amb.chamar('GET', `/workflow/dado/${dado}/historico`, undefined, 'leitor')).json;
    expect(hist.map((h: { para_status: string }) => h.para_status)).toEqual(['SUBMETIDO', 'EM_REVISAO', 'APROVADO', 'PUBLICADO']);
    const acoes = amb.db.sql.prepare("SELECT acao FROM auditoria WHERE tipo_ativo = 'DADO' AND acao IN ('SUBMISSAO','ALTERACAO','APROVACAO','PUBLICACAO') ORDER BY em, rowid").all();
    expect(acoes.map((a) => a.acao)).toEqual(['SUBMISSAO', 'ALTERACAO', 'APROVACAO', 'PUBLICACAO']);
    // Publicado não se edita diretamente: abre-se nova revisão (#27).
    expect((await amb.chamar('PUT', `/dados/${dado}`, { nome: 'X', area_id: 'rh' })).status).toBe(409);
  });

  it('devolução exige comentário e volta para o Curador ajustar e ressubmeter', async () => {
    await agir('indicador', ind, 'submeter', 'curadora');
    expect((await agir('indicador', ind, 'devolver', 'dona')).status).toBe(400);
    expect((await agir('indicador', ind, 'devolver', 'dona', { comentario: 'Falta a fórmula' })).json.status).toBe('DEVOLVIDO');
    expect((await amb.chamar('PUT', `/indicadores/${ind}`, { nome: 'Turnover', area_id: 'rh', formula: 'a/b' }, 'curadora')).status).toBe(200);
    expect((await agir('indicador', ind, 'submeter', 'curadora')).json.status).toBe('SUBMETIDO');
    const hist = (await amb.chamar('GET', `/workflow/indicador/${ind}/historico`)).json;
    expect(hist[1]).toMatchObject({ para_status: 'DEVOLVIDO', comentario: 'Falta a fórmula', pessoa_nome: 'dona' });
  });

  it('só o Curador do item submete e só o Dono do item aprova', async () => {
    expect((await agir('dado', dado, 'submeter', 'dona')).status).toBe(403);
    await agir('dado', dado, 'submeter', 'curadora');
    expect((await agir('dado', dado, 'aprovar', 'curadora')).status).toBe(403);
    // Dono por perfil na área, mas não atribuído ao item, não aprova.
    expect((await agir('dado', dado, 'aprovar', 'outra-dona')).status).toBe(403);
    expect((await agir('dado', dado, 'aprovar', 'leitor')).status).toBe(403);
    expect((await agir('dado', dado, 'aprovar', 'dona')).status).toBe(200);
  });

  it('quem submeteu não aprova o mesmo item, nem sendo Admin', async () => {
    await agir('dado', dado, 'submeter', 'admin');
    expect((await agir('dado', dado, 'aprovar', 'admin')).json.erro).toBe('quem_submeteu_nao_aprova');
    expect((await agir('dado', dado, 'aprovar', 'dona')).status).toBe(200);
  });

  it('submissão confere os obrigatórios (AV-08) e exige Dono atribuído', async () => {
    const novo = (await amb.chamar('POST', '/dados', { nome: 'Faltas', area_id: 'rh' })).json.id;
    await atribuir('DADO', novo, 'curadora', 'CURADOR');
    const r = await agir('dado', novo, 'submeter', 'curadora');
    expect(r.status).toBe(409);
    expect(r.json).toEqual({ erro: 'pendencias_na_submissao', pendencias: ['dono', 'criticidade', 'lgpd', 'fonte'] });

    // Informação: sem dado vinculado não submete; numa área sem perfil Dono, falta quem aprove (dono_area).
    const indNovo = (await amb.chamar('POST', '/indicadores', { nome: 'Absenteísmo', area_id: 'rh' })).json.id;
    expect((await agir('indicador', indNovo, 'submeter', 'curadora')).json.pendencias).toEqual(['dados']);
    expect(status('indicador', indNovo)).toBe('RASCUNHO');
    amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('fin', 'Financeiro')");
    await amb.darPerfil('curadora-fin', 'CURADOR', 'fin');
    const indFin = (await amb.chamar('POST', '/indicadores', { nome: 'Receita', area_id: 'fin' })).json.id;
    await amb.chamar('POST', `/indicadores/${indFin}/dados`, { dado_id: dado });
    expect((await agir('indicador', indFin, 'submeter', 'curadora-fin')).json.pendencias).toEqual(['dono_area']);
  });

  it('informação: Curador da área submete e qualquer Dono da área aprova; outra área não', async () => {
    expect((await agir('indicador', ind, 'submeter', 'dona')).status).toBe(403);
    expect((await agir('indicador', ind, 'submeter', 'curadora')).json.status).toBe('SUBMETIDO');
    expect((await agir('indicador', ind, 'aprovar', 'curadora')).status).toBe(403);
    amb.db.sql.exec("INSERT INTO area (id, nome) VALUES ('fin', 'Financeiro')");
    await amb.darPerfil('dona-fin', 'DONO', 'fin');
    expect((await agir('indicador', ind, 'aprovar', 'dona-fin')).status).toBe(403);
    expect((await agir('indicador', ind, 'aprovar', 'outra-dona')).status).toBe(200);
    // Responsáveis não se atribuem mais à informação.
    const r = await amb.chamar('POST', '/responsaveis', { tipo_ativo: 'INDICADOR', ativo_id: ind, pessoa_id: pessoa('dona'), papel: 'DONO' });
    expect(r.json.erro).toBe('informacao_sem_responsaveis');
  });

  it('transições inválidas, item inativo e rotas desconhecidas', async () => {
    expect((await agir('dado', dado, 'aprovar', 'dona')).status).toBe(409); // ainda em rascunho
    await agir('dado', dado, 'submeter', 'curadora');
    expect((await agir('dado', dado, 'submeter', 'curadora')).status).toBe(409);
    expect((await agir('sistema', dado, 'submeter', 'admin')).status).toBe(404);
    expect((await agir('dado', dado, 'publicar', 'admin')).status).toBe(404);
    expect((await agir('dado', 'nao', 'submeter', 'admin')).status).toBe(404);
    amb.db.sql.exec(`UPDATE indicador SET ativo = 0 WHERE id = '${ind}'`);
    expect((await agir('indicador', ind, 'submeter', 'curadora')).status).toBe(409);
  });

  it('fila: Dono vê o que aguarda aprovação; Curador vê o que foi devolvido', async () => {
    const fila = async (oid: string) => (await amb.chamar('GET', '/workflow/fila', undefined, oid)).json.map((f: { nome: string }) => f.nome);
    await agir('dado', dado, 'submeter', 'curadora');
    await agir('indicador', ind, 'submeter', 'curadora');
    expect((await fila('dona')).sort()).toEqual(['Desligamentos', 'Turnover']);
    // Dado: só o Dono atribuído. Informação: qualquer Dono da área.
    expect(await fila('outra-dona')).toEqual(['Turnover']);
    expect(await fila('curadora')).toEqual([]);
    await agir('indicador', ind, 'devolver', 'dona', { comentario: 'Ajustar' });
    expect(await fila('curadora')).toEqual(['Turnover']);
    expect((await fila('admin')).sort()).toEqual(['Desligamentos', 'Turnover']);
  });
});
