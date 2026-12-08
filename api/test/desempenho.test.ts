import { beforeAll, describe, expect, it } from 'vitest';
import { criarAmbiente } from './apoio';
import { type Catalogo, semearCatalogo } from './carga/semente';

/**
 * Testes de desempenho (#44, BRD 7): consulta ≤ 3 s e pesquisa ≤ 2 s.
 * Roda a API real (Hono + autenticação + SQL das migrations) sobre um catálogo fictício em SQLite na memória.
 * Mede o custo da própria API; a latência do D1 em produção vem da POC (docs/poc_d1.md) e do script HTTP
 * (scripts/carga/carga_http.mjs). Volume: CARGA_ATIVOS (padrão 2.000 no CI, ~7 vezes o catálogo do RH).
 * O relatório fica em docs/desempenho.md.
 */

const ATIVOS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.CARGA_ATIVOS ?? 2000);
const REPETICOES = 20;
const META = { consulta: 3000, pesquisa: 2000 }; // ms, BRD 7

let amb: Awaited<ReturnType<typeof criarAmbiente>>;
let cat: Catalogo;
const resultados: { cenario: string; meta: number; p50: number; p95: number; max: number }[] = [];

const percentil = (v: number[], p: number) => {
  const o = [...v].sort((a, b) => a - b);
  return o[Math.min(o.length - 1, Math.ceil((p / 100) * o.length) - 1)];
};

/** Chama o caminho REPETICOES vezes, confere status 200 e registra p50/p95/máx em ms. */
async function medir(cenario: string, caminho: () => string, meta: number, oid = 'leitor') {
  const tempos: number[] = [];
  for (let i = 0; i < REPETICOES; i++) {
    const t0 = performance.now();
    const r = await amb.chamar('GET', caminho(), undefined, oid);
    tempos.push(performance.now() - t0);
    expect(r.status, `${cenario}: ${JSON.stringify(r.json)?.slice(0, 200)}`).toBe(200);
  }
  const linha = { cenario, meta, p50: Math.round(percentil(tempos, 50)), p95: Math.round(percentil(tempos, 95)), max: Math.round(Math.max(...tempos)) };
  resultados.push(linha);
  return linha;
}

let n = 0;
const umDe = (l: string[]) => l[n++ % l.length];

describe(`desempenho com ${ATIVOS} ativos fictícios (BRD 7)`, () => {
  beforeAll(async () => {
    amb = await criarAmbiente();
    cat = semearCatalogo(amb.db.sql, ATIVOS);
    await amb.chamar('GET', '/me', undefined, 'leitor'); // primeiro acesso fora da medição
  }, 300_000);

  it.each([
    ['lista de indicadores', () => '/indicadores'],
    ['indicadores de uma área', () => `/indicadores?area_id=${umDe(cat.areas)}`],
    ['busca em indicadores', () => '/indicadores?q=margem'],
    ['dados de um indicador', () => `/indicadores/${umDe(cat.indicadores)}/dados`],
    ['lista de dados com filtro de LGPD', () => '/dados?lgpd=PESSOAL'],
    ['indicadores que usam um dado', () => `/dados/${umDe(cat.dados)}/indicadores`],
    ['ficha de um dado', () => `/pesquisa/ficha/DADO/${umDe(cat.dados)}`],
    ['mapa a partir de um indicador (2 níveis)', () => `/grafo/INDICADOR/${umDe(cat.indicadores)}?profundidade=2`],
    ['mapa a partir do sistema mais usado (2 níveis)', () => `/grafo/SISTEMA/${cat.sistemaMaisUsado}?profundidade=2`],
  ])('consulta: %s ≤ 3 s', async (cenario, caminho) => {
    const r = await medir(cenario, caminho, META.consulta);
    expect(r.p95).toBeLessThan(META.consulta);
  }, 120_000);

  it.each([
    ['pesquisa global por texto', () => '/pesquisa?q=custo'],
    ['pesquisa global por prefixo', () => '/pesquisa?q=head'],
    ['pesquisa global com filtros', () => '/pesquisa?tipo=DADO&criticidade=ALTA&q=folha'],
    ['pesquisa global sem texto', () => '/pesquisa?tipo=INDICADOR'],
  ])('pesquisa: %s ≤ 2 s', async (cenario, caminho) => {
    const r = await medir(cenario, caminho, META.pesquisa);
    expect(r.p95).toBeLessThan(META.pesquisa);
  }, 120_000);

  it('fila de aprovação do Admin (todos os itens em análise) ≤ 3 s', async () => {
    const r = await medir('fila de aprovação (Admin)', () => '/workflow/fila', META.consulta, 'admin');
    expect(r.p95).toBeLessThan(META.consulta);
  }, 120_000);

  it('20 usuários simultâneos misturando consultas e pesquisas ≤ 3 s cada', async () => {
    const caminhos = [
      () => '/indicadores',
      () => '/pesquisa?q=custo',
      () => `/grafo/INDICADOR/${umDe(cat.indicadores)}?profundidade=2`,
      () => `/dados/${umDe(cat.dados)}/indicadores`,
    ];
    const tempos = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const t0 = performance.now();
        const r = await amb.chamar('GET', caminhos[i % caminhos.length](), undefined, 'leitor');
        expect(r.status).toBe(200);
        return performance.now() - t0;
      }),
    );
    resultados.push({ cenario: '20 requisições simultâneas', meta: META.consulta, p50: Math.round(percentil(tempos, 50)), p95: Math.round(percentil(tempos, 95)), max: Math.round(Math.max(...tempos)) });
    expect(Math.max(...tempos)).toBeLessThan(META.consulta);
    // Relatório no log do teste (CI e execução local): p50/p95/máx em ms.
    console.table(resultados);
  }, 120_000);
});
