// Login próprio por e-mail e senha (AUTH_SENHA=1). Dados fictícios.
import { beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../src/index';
import { gerarHash } from '../src/senha-hash';
import { criarD1 } from './d1-sqlite';

let db: ReturnType<typeof criarD1>;
const SENHA = 'Provisoria123';

beforeEach(async () => {
  db = criarD1();
  db.sql.exec(`
    INSERT INTO pessoa (id, nome, email) VALUES ('p1', 'Admin Fictício', 'admin@exemplo.com');
    INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p1', 'ADMIN', NULL);
    INSERT INTO pessoa (id, nome, email) VALUES ('p2', 'Consulta Fictício', 'consulta@exemplo.com');
    INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p2', 'CONSULTA', NULL);
    INSERT INTO pessoa (id, nome, email, ativo) VALUES ('p3', 'Inativo Fictício', 'inativo@exemplo.com', 0);
  `);
  for (const [id, trocar] of [['p1', 0], ['p3', 0]] as const) {
    const h = await gerarHash(SENHA);
    db.sql.prepare('INSERT INTO credencial (pessoa_id, hash, sal, iteracoes, trocar_senha) VALUES (?, ?, ?, ?, ?)').run(id, h.hash, h.sal, h.iteracoes, trocar);
  }
});

const ENV = () => ({ DB: db.d1, PRODUCT_NAME: 'x', AUTH_SENHA: '1' });
async function chamar(caminho: string, o: { metodo?: string; corpo?: unknown; token?: string; env?: object } = {}) {
  const r = await criarApp().request(
    `https://datamap.exemplo.com${caminho}`,
    {
      method: o.metodo ?? 'GET',
      headers: { ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}), ...(o.corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: o.corpo ? JSON.stringify(o.corpo) : undefined,
    },
    o.env ?? ENV(),
  );
  // biome-ignore lint/suspicious/noExplicitAny: corpo JSON livre nos testes
  return { status: r.status, json: (r.status === 204 ? null : await r.json()) as any };
}
const entrar = (email: string, senha: string) => chamar('/api/v1/auth/login', { metodo: 'POST', corpo: { email, senha } });

describe('login por senha', () => {
  it('informa o modo ao front', async () => {
    expect((await chamar('/api/v1/auth/modo')).json.modo).toBe('senha');
    expect((await chamar('/api/v1/auth/modo', { env: { DB: db.d1, PRODUCT_NAME: 'x' } })).json.modo).toBe('nenhum');
  });

  it('entra com e-mail e senha corretos e acessa as rotas protegidas', async () => {
    const l = await entrar('ADMIN@exemplo.com ', SENHA);
    expect(l.status).toBe(200);
    expect(l.json.trocar_senha).toBe(false);
    const me = await chamar('/api/v1/me', { token: l.json.token });
    expect(me.status).toBe(200);
    expect(me.json.nome).toBe('Admin Fictício');
    expect(me.json.perfis).toEqual([{ perfil: 'ADMIN', area_id: null }]);
    // O banco guarda só o hash do token.
    expect(db.sql.prepare('SELECT count(*) AS n FROM sessao WHERE token_hash = ?').get(l.json.token)).toEqual({ n: 0 });
  });

  it('recusa com a mesma resposta senha errada, e-mail inexistente e pessoa inativa', async () => {
    for (const [email, senha] of [['admin@exemplo.com', 'errada1234'], ['ninguem@exemplo.com', SENHA], ['inativo@exemplo.com', SENHA]]) {
      const r = await entrar(email, senha);
      expect(r.status).toBe(401);
      expect(r.json).toEqual({ erro: 'credenciais_invalidas' });
    }
  });

  it('bloqueia por 15 min após 5 falhas seguidas, mesmo com a senha certa', async () => {
    for (let i = 0; i < 5; i++) expect((await entrar('admin@exemplo.com', 'errada1234')).status).toBe(401);
    const r = await entrar('admin@exemplo.com', SENHA);
    expect(r.status).toBe(429);
    expect(r.json.erro).toBe('conta_bloqueada');
  });

  it('sem token, com token inválido ou depois do logout, recusa', async () => {
    expect((await chamar('/api/v1/me')).status).toBe(401);
    expect((await chamar('/api/v1/me', { token: 'inventado' })).status).toBe(401);
    const { token } = (await entrar('admin@exemplo.com', SENHA)).json;
    expect((await chamar('/api/v1/auth/logout', { metodo: 'POST', token })).status).toBe(204);
    expect((await chamar('/api/v1/me', { token })).status).toBe(401);
  });

  it('sessão vencida não vale', async () => {
    const { token } = (await entrar('admin@exemplo.com', SENHA)).json;
    db.sql.exec(`UPDATE sessao SET expira_em = '2000-01-01T00:00:00.000Z'`);
    expect((await chamar('/api/v1/me', { token })).status).toBe(401);
  });

  it('com o modo desligado, o login não existe', async () => {
    const env = { DB: db.d1, PRODUCT_NAME: 'x' };
    expect((await chamar('/api/v1/auth/login', { metodo: 'POST', corpo: { email: 'admin@exemplo.com', senha: SENHA }, env })).status).toBe(404);
  });
});

describe('senha provisória e troca obrigatória', () => {
  it('Admin gera senha provisória; a pessoa só acessa o resto depois de trocar', async () => {
    const admin = (await entrar('admin@exemplo.com', SENHA)).json.token;
    const g = await chamar('/api/v1/admin/pessoas/p2/senha', { metodo: 'POST', token: admin });
    expect(g.status).toBe(200);
    const provisoria = g.json.senha_provisoria as string;
    expect(provisoria).toHaveLength(14);
    expect(db.sql.prepare("SELECT count(*) AS n FROM auditoria WHERE tipo_ativo = 'CREDENCIAL' AND ativo_id = 'p2'").get()).toEqual({ n: 1 });

    const l = await entrar('consulta@exemplo.com', provisoria);
    expect(l.json.trocar_senha).toBe(true);
    const token = l.json.token;
    expect((await chamar('/api/v1/me', { token })).json.trocar_senha).toBe(true);
    const bloqueada = await chamar('/api/v1/config', { token });
    expect(bloqueada.status).toBe(403);
    expect(bloqueada.json.erro).toBe('troca_senha_obrigatoria');

    expect((await chamar('/api/v1/conta/senha', { metodo: 'POST', token, corpo: { atual: 'errada', nova: 'NovaSenha2026' } })).json.erro).toBe('senha_atual_incorreta');
    expect((await chamar('/api/v1/conta/senha', { metodo: 'POST', token, corpo: { atual: provisoria, nova: 'curta1' } })).json.erro).toBe('senha_curta');
    expect((await chamar('/api/v1/conta/senha', { metodo: 'POST', token, corpo: { atual: provisoria, nova: 'somenteletras' } })).json.erro).toBe('senha_fraca');
    expect((await chamar('/api/v1/conta/senha', { metodo: 'POST', token, corpo: { atual: provisoria, nova: 'NovaSenha2026' } })).status).toBe(204);

    expect((await chamar('/api/v1/config', { token })).status).toBe(200);
    expect((await entrar('consulta@exemplo.com', provisoria)).status).toBe(401);
    expect((await entrar('consulta@exemplo.com', 'NovaSenha2026')).status).toBe(200);
  });

  it('nova senha provisória encerra as sessões abertas da pessoa', async () => {
    const admin = (await entrar('admin@exemplo.com', SENHA)).json.token;
    const p1 = (await chamar('/api/v1/admin/pessoas/p2/senha', { metodo: 'POST', token: admin })).json.senha_provisoria;
    const sessao = (await entrar('consulta@exemplo.com', p1)).json.token;
    await chamar('/api/v1/admin/pessoas/p2/senha', { metodo: 'POST', token: admin });
    expect((await chamar('/api/v1/me', { token: sessao })).status).toBe(401);
  });

  it('só Admin gera senha, e não para pessoa inativa', async () => {
    const admin = (await entrar('admin@exemplo.com', SENHA)).json.token;
    expect((await chamar('/api/v1/admin/pessoas/p3/senha', { metodo: 'POST', token: admin })).json.erro).toBe('pessoa_inativa');
    const p = (await chamar('/api/v1/admin/pessoas/p2/senha', { metodo: 'POST', token: admin })).json.senha_provisoria;
    const consulta = (await entrar('consulta@exemplo.com', p)).json.token;
    await chamar('/api/v1/conta/senha', { metodo: 'POST', token: consulta, corpo: { atual: p, nova: 'NovaSenha2026' } });
    expect((await chamar('/api/v1/admin/pessoas/p1/senha', { metodo: 'POST', token: consulta })).status).toBe(403);
  });
});
