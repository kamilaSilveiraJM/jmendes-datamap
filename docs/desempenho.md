# Desempenho e disponibilidade (Issue #44, BRD 7)

Data: 08/12/2026. Dados **100% fictícios** (gerados por `api/test/carga/semente.ts`).

## 1. Resultado

As metas de tempo do BRD são atendidas com folga, inclusive com 50 mil ativos, cerca de 170 vezes o catálogo do RH (~300 ativos, AV-24). A disponibilidade de 99,5% só pode ser medida com a API publicada: o script HTTP está pronto, mas o deploy depende do registro no Entra ID.

| Meta (BRD 7) | Resultado | Situação |
|---|---|---|
| Consulta ≤ 3 s | Pior p95 da API: 66 ms (Mapa a partir do sistema mais usado, 50 mil ativos). No D1 remoto, a POC mediu ≤ 57 ms p50 no grafo | ✅ |
| Pesquisa ≤ 2 s | Pior p95 da API: 200 ms (pesquisa por texto, 50 mil ativos). No D1 remoto, a POC mediu ≤ 8 ms p50 no FTS | ✅ |
| Disponibilidade 99,5% | A medir no ambiente publicado (seção 4) | Pendente do deploy |

## 2. Testes automatizados de carga

`api/test/desempenho.test.ts` roda a API real (Hono, autenticação, SQL das migrations) sobre um catálogo fictício em SQLite na memória e falha se algum p95 passar da meta.

- **No CI:** a cada PR, com 2 mil ativos (cerca de 5 s de execução).
- **Local, com outro volume:** `CARGA_ATIVOS=50000 npx vitest run test/desempenho.test.ts` (na pasta `api`), cerca de 35 s.
- **Cenários:** 14 consultas e pesquisas, cada uma repetida 20 vezes, mais 20 requisições simultâneas misturadas. A tabela de p50/p95/máximo sai no log do teste.
- **Distribuição do catálogo:** a mesma da POC (`docs/poc_d1.md`): indicador 20%, dado 35%, sistema 3%, 3 dados por indicador, Dono e Curador por ativo, poucos sistemas concentrando as ligações.

### 2.1 Medição com 50 mil ativos (ms)

Máquina local, Node 26, SQLite em memória. Mede o custo da API e do SQL; a latência de rede e do D1 entra na seção 4.

| Cenário | Meta | p50 | p95 | Máx. |
|---|---:|---:|---:|---:|
| Lista de indicadores | 3.000 | 37 | 44 | 44 |
| Indicadores de uma área | 3.000 | 7 | 9 | 10 |
| Busca em indicadores | 3.000 | 32 | 39 | 43 |
| Dados de um indicador | 3.000 | 8 | 15 | 16 |
| Lista de dados com filtro de LGPD | 3.000 | 39 | 44 | 46 |
| Indicadores que usam um dado | 3.000 | 7 | 10 | 13 |
| Ficha de um dado | 3.000 | 8 | 9 | 11 |
| Mapa a partir de um indicador (2 níveis) | 3.000 | 11 | 24 | 35 |
| Mapa a partir do sistema mais usado (2 níveis) | 3.000 | 54 | 66 | 70 |
| Fila de aprovação do Admin | 3.000 | 27 | 29 | 32 |
| Pesquisa global por texto | 2.000 | 192 | 200 | 205 |
| Pesquisa global por prefixo | 2.000 | 187 | 199 | 203 |
| Pesquisa global com filtros | 2.000 | 62 | 64 | 64 |
| Pesquisa global sem texto | 2.000 | 43 | 46 | 47 |
| 20 requisições simultâneas | 3.000 | 673 | 1.098 | 1.099 |

As 20 requisições simultâneas rodam num único processo, uma atrás da outra; no Cloudflare cada requisição tem sua própria execução, então esse número é um limite superior.

## 3. Ajuste feito nesta issue

A **ficha do ativo** lia as ligações pela view `vw_grafo_arestas`, uma união de 22 consultas sem índice, o mesmo padrão que a POC mediu em ~750 ms no D1 com 50 mil ativos. Passou a ler a tabela indexada `grafo_aresta` (#29) e a buscar o nome de cada vizinho pela chave da sua tabela: **234 ms → 8 ms** (p50, 50 mil ativos), com o mesmo resultado (testes da pesquisa e do grafo).

**Ponto de atenção, sem ação agora:** a pesquisa global por texto junta o FTS à view `vw_grafo_nos` e leva ~200 ms com 50 mil ativos (10% da meta). Com o volume do RH, fica abaixo de 25 ms. Se o catálogo crescer muito, o mesmo ajuste da ficha resolve.

## 4. Carga HTTP no ambiente publicado e disponibilidade

`scripts/carga/carga_http.mjs` mede o caminho completo (rede, Worker, D1) com usuários simultâneos. Só faz GET, então não altera nada.

```powershell
$env:CARGA_URL = "https://<api-de-homologacao>"; $env:CARGA_TOKEN = "<token de acesso do Entra>"; node scripts/carga/carga_http.mjs
```

- **Opções:** `CARGA_USUARIOS` (padrão 10), `CARGA_SEGUNDOS` (padrão 60) e `CARGA_TERMO`.
- **Token:** lido só do ambiente. Nunca o salve em arquivo, commit ou log.
- **Saída:** p50/p95/p99 por cenário e a disponibilidade no teste (respostas 200 sobre o total). O script termina com erro se alguma meta não for atendida.
- **Onde rodar:** num ambiente de homologação com catálogo fictício, nunca no D1 principal com dados de teste.

A disponibilidade de 99,5% ao longo do tempo é um indicador de operação, não de um teste pontual. Depois do deploy, acompanhar pelo painel do Cloudflare (Workers e D1: taxa de erro e latência) e registrar o resultado mensal. Isso fica como pendência de sustentação.

## 5. Pendências

- [ ] Rodar `carga_http.mjs` em homologação após o registro no Entra ID e o deploy, e registrar o resultado aqui.
- [ ] Definir quem acompanha a disponibilidade no painel do Cloudflare e com que frequência.
