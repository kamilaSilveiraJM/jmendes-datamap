// Login simulado (dev local): só vale com AUTH_SIMULADO=1 E host localhost. Dados fictícios.
import { beforeEach, describe, expect, it } from 'vitest';
import { criarApp } from '../src/index';
import { criarD1 } from './d1-sqlite';

let db: ReturnType<typeof criarD1>;
beforeEach(() => {
  db = criarD1();
  db.sql.exec(`
    INSERT INTO pessoa (id, entra_oid, nome) VALUES ('p1', 'simulado-curador', 'Curador Fictício');
    INSERT INTO pessoa_perfil (pessoa_id, perfil, area_id) VALUES ('p1', 'CURADOR', NULL);
    INSERT INTO pessoa (id, entra_oid, nome) VALUES ('p2', 'oid-real-qualquer', 'Pessoa Comum');
    INSERT INTO pessoa (id, entra_oid, nome, ativo) VALUES ('p3', 'simulado-inativo', 'Inativo Fictício', 0);
  `);
});

async function chamar(url: string, opts: { usuario?: string; simulado?: string } = {}) {
  const r = await criarApp().request(
    url,
    { headers: opts.usuario ? { 'X-Usuario-Simulado': opts.usuario } : {} },
    { DB: db.d1, PRODUCT_NAME: 'x', AUTH_SIMULADO: opts.simulado ?? '1' },
  );
  // biome-ignore lint/suspicious/noExplicitAny: corpo JSON livre nos testes
  return { status: r.status, json: (await r.json()) as any };
}

describe('login simulado', () => {
  it('em localhost, entra como usuário fictício com os perfis dele', async () => {
    const r = await chamar('http://localhost:8787/api/v1/me', { usuario: 'simulado-curador' });
    expect(r.status).toBe(200);
    expect(r.json.nome).toBe('Curador Fictício');
    expect(r.json.perfis).toEqual([{ perfil: 'CURADOR', area_id: null }]);
  });

  it('fora de localhost é recusado, mesmo com o modo ligado', async () => {
    for (const host of ['https://jmendes-datamap-api.workers.dev', 'https://localhost.exemplo.com']) {
      const r = await chamar(`${host}/api/v1/me`, { usuario: 'simulado-curador' });
      expect(r.status).toBe(503);
      expect(r.json.erro).toBe('autenticacao_simulada_bloqueada');
      expect((await chamar(`${host}/api/v1/simulado/usuarios`)).status).toBe(404);
    }
  });

  it('com o modo desligado, o cabeçalho simulado não autentica', async () => {
    const r = await chamar('http://localhost/api/v1/me', { usuario: 'simulado-curador', simulado: '' });
    expect(r.status).toBe(503);
    expect(r.json.erro).toBe('autenticacao_nao_configurada');
    expect((await chamar('http://localhost/api/v1/simulado/usuarios', { simulado: '' })).status).toBe(404);
  });

  it('só aceita pessoas fictícias já semeadas e ativas', async () => {
    expect((await chamar('http://localhost/api/v1/me')).status).toBe(401);
    expect((await chamar('http://localhost/api/v1/me', { usuario: 'oid-real-qualquer' })).status).toBe(401);
    expect((await chamar('http://localhost/api/v1/me', { usuario: 'simulado-novo' })).status).toBe(401);
    expect((await chamar('http://localhost/api/v1/me', { usuario: 'simulado-inativo' })).status).toBe(403);
    expect(db.sql.prepare("SELECT count(*) AS n FROM pessoa WHERE entra_oid = 'simulado-novo'").get()).toEqual({ n: 0 });
  });

  it('lista só os usuários fictícios ativos para o seletor', async () => {
    const r = await chamar('http://127.0.0.1:8787/api/v1/simulado/usuarios');
    expect(r.status).toBe(200);
    expect(r.json).toEqual([{ oid: 'simulado-curador', nome: 'Curador Fictício', perfis: 'CURADOR' }]);
  });
});
