#!/usr/bin/env node
// Teste de carga HTTP da API publicada (#44, BRD 7): consulta ≤ 3 s, pesquisa ≤ 2 s, disponibilidade 99,5%.
// Só faz GET (não altera nada). Rode contra um ambiente de homologação, nunca contra o D1 principal com dados de teste.
//
// Uso (Node 22+):
//   CARGA_URL=https://<api-homologacao> CARGA_TOKEN=<token de acesso do Entra> node scripts/carga/carga_http.mjs
// Opcionais: CARGA_USUARIOS (padrão 10), CARGA_SEGUNDOS (padrão 60), CARGA_TERMO (padrão "custo").
// O token é lido só do ambiente: nunca o coloque em arquivo, commit ou log.

const URL_BASE = (process.env.CARGA_URL ?? '').replace(/\/+$/, '');
const TOKEN = process.env.CARGA_TOKEN ?? '';
const USUARIOS = Number(process.env.CARGA_USUARIOS ?? 10);
const SEGUNDOS = Number(process.env.CARGA_SEGUNDOS ?? 60);
const TERMO = process.env.CARGA_TERMO ?? 'custo';
const META = { consulta: 3000, pesquisa: 2000, disponibilidade: 99.5 };

if (!/^https:\/\//.test(URL_BASE) || !TOKEN) {
  console.error('Defina CARGA_URL (https) e CARGA_TOKEN no ambiente.');
  process.exit(2);
}

const cabecalhos = { Authorization: `Bearer ${TOKEN}` };
async function get(caminho) {
  const t0 = performance.now();
  try {
    const r = await fetch(`${URL_BASE}/api/v1${caminho}`, { headers: cabecalhos });
    const corpo = r.ok ? await r.json() : null;
    return { ok: r.ok, status: r.status, ms: performance.now() - t0, corpo };
  } catch {
    return { ok: false, status: 0, ms: performance.now() - t0, corpo: null };
  }
}

// Descobre ids reais para variar as consultas.
const inds = (await get('/indicadores')).corpo ?? [];
const dados = (await get('/dados')).corpo ?? [];
if (!inds.length && !dados.length) {
  console.error('A API não devolveu indicadores nem dados: confira a URL, o token e se o catálogo tem itens.');
  process.exit(2);
}
const um = (l) => l[Math.floor(Math.random() * l.length)];

const CENARIOS = [
  { nome: 'lista de indicadores', tipo: 'consulta', caminho: () => '/indicadores' },
  { nome: 'lista de dados', tipo: 'consulta', caminho: () => '/dados' },
  ...(inds.length
    ? [
        { nome: 'dados de um indicador', tipo: 'consulta', caminho: () => `/indicadores/${um(inds).id}/dados` },
        { nome: 'mapa de um indicador (2 níveis)', tipo: 'consulta', caminho: () => `/grafo/INDICADOR/${um(inds).id}?profundidade=2` },
      ]
    : []),
  ...(dados.length ? [{ nome: 'ficha de um dado', tipo: 'consulta', caminho: () => `/pesquisa/ficha/DADO/${um(dados).id}` }] : []),
  { nome: 'pesquisa global', tipo: 'pesquisa', caminho: () => `/pesquisa?q=${encodeURIComponent(TERMO)}` },
];

const medidas = new Map(CENARIOS.map((c) => [c.nome, { ...c, tempos: [], falhas: 0 }]));
const fim = Date.now() + SEGUNDOS * 1000;
await Promise.all(
  Array.from({ length: USUARIOS }, async (_, u) => {
    for (let i = u; Date.now() < fim; i++) {
      const m = medidas.get(CENARIOS[i % CENARIOS.length].nome);
      const r = await get(m.caminho());
      m.tempos.push(r.ms);
      // 4xx de autorização/validação também contam como falha: o cenário deveria responder 200.
      if (!r.ok) m.falhas++;
    }
  }),
);

const pct = (v, p) => {
  const o = [...v].sort((a, b) => a - b);
  return o.length ? o[Math.min(o.length - 1, Math.ceil((p / 100) * o.length) - 1)] : 0;
};
let total = 0;
let falhas = 0;
const linhas = [...medidas.values()].map((m) => {
  total += m.tempos.length;
  falhas += m.falhas;
  const p95 = pct(m.tempos, 95);
  const meta = META[m.tipo];
  return {
    cenario: m.nome,
    requisicoes: m.tempos.length,
    falhas: m.falhas,
    p50_ms: Math.round(pct(m.tempos, 50)),
    p95_ms: Math.round(p95),
    p99_ms: Math.round(pct(m.tempos, 99)),
    meta_ms: meta,
    atende: p95 <= meta ? 'sim' : 'NÃO',
  };
});
const disponibilidade = total ? ((total - falhas) / total) * 100 : 0;
console.log(`Carga: ${USUARIOS} usuários simultâneos por ${SEGUNDOS} s em ${new URL(URL_BASE).host}`);
console.table(linhas);
console.log(`Disponibilidade no teste: ${disponibilidade.toFixed(2)}% (${falhas} falhas em ${total}); meta ${META.disponibilidade}%`);
process.exit(linhas.every((l) => l.atende === 'sim') && disponibilidade >= META.disponibilidade ? 0 : 1);
