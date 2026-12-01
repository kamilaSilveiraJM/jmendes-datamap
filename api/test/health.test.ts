import { describe, it, expect } from 'vitest';
import { app, origemPermitida } from '../src/index';

const dbOk = { prepare: () => ({ first: async () => ({ 1: 1 }) }) } as unknown as D1Database;
const dbFalha = { prepare: () => ({ first: async () => { throw new Error('x'); } }) } as unknown as D1Database;

describe('GET /api/v1/health', () => {
  it('retorna 200 quando o banco responde', async () => {
    const r = await app.request('/api/v1/health', {}, { DB: dbOk, PRODUCT_NAME: 'J. Mendes DataMap' });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: 'ok', produto: 'J. Mendes DataMap', db: 'ok' });
  });
  it('retorna 503 quando o banco falha', async () => {
    const r = await app.request('/api/v1/health', {}, { DB: dbFalha, PRODUCT_NAME: 'x' });
    expect(r.status).toBe(503);
  });
});

describe('CORS', () => {
  const front = 'https://jmendes-datamap.pages.dev';
  const env = { DB: dbOk, PRODUCT_NAME: 'x', CORS_ORIGIN: front };
  it('libera o front oficial', async () => {
    const r = await app.request('/api/v1/health', { headers: { Origin: front } }, env);
    expect(r.headers.get('access-control-allow-origin')).toBe(front);
  });
  it('libera preview do mesmo projeto Pages', () => {
    expect(origemPermitida('https://abc123.jmendes-datamap.pages.dev', front)).toBe('https://abc123.jmendes-datamap.pages.dev');
  });
  it('bloqueia outras origens', async () => {
    const r = await app.request('/api/v1/health', { headers: { Origin: 'https://evil.example' } }, env);
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
    expect(origemPermitida('https://x.outro.pages.dev', front)).toBeNull();
    expect(origemPermitida('https://jmendes-datamap.pages.dev.evil.com', front)).toBeNull();
  });
});
