# POC D1: carga realista, grafo e busca (Issue #9, AV-24)

Data: 01/12/2026. Script: `scripts/poc_d1/poc.py`. Dados **100% fictícios** (sem pessoas reais, e-mails ou conteúdo operacional).

## 1. Decisão

**Manter o Cloudflare D1.** O plano B (Postgres + Hyperdrive) **não é necessário** para o volume testado (até 50 mil ativos).
Condição: a vizinhança do Mapa deve ler uma **tabela de arestas materializada e indexada nos dois sentidos**, percorrida com **um passo recursivo por sentido** (variante C). A CTE sobre a view `vw_grafo_arestas` (modelo atual, variante A) cumpre a meta de 3 s hoje, mas cresce de forma linear (~750 ms no D1 com 50 mil ativos) e consome CPU do D1 a cada clique no Mapa.

| Critério de aceite (#9) | Resultado |
|---|---|
| Medido com volume estimado | 3 cenários: 1 mil, 10 mil e 50 mil ativos; o volume real do RH (~300 ativos) fica abaixo do menor (ver §5) |
| Consulta do grafo ≤ 3 s (BRD 7) | ✅ Variante C: ≤ 57 ms p50 no D1 com 50 mil ativos (A: ~790 ms) |
| Pesquisa ≤ 2 s (BRD 7) | ✅ FTS5: ≤ 8 ms p50 no D1 com 50 mil ativos |
| Decisão D1 x Postgres+Hyperdrive registrada | ✅ D1, com a condição acima |

## 2. Cenários

Distribuição por ativo: indicador 20%, dado 35%, sistema 3%, processo 10%, relatório 12%, planilha 12%, integração 8%. Áreas = máx(20, N/250); pessoas = máx(50, N/20). Relações: 3 dados por indicador, 3 dados por relatório, 1 a 2 consumidores, origem oficial + 50% consumo por dado, Dono e Curador por ativo etc. Os sistemas recebem ligações com viés (poucos sistemas muito usados), como acontece com ERPs.

| Ativos | Linhas | Arestas | Banco (MB) | Linhas gravadas no D1 (com índices) | Carga no D1 |
|---:|---:|---:|---:|---:|---:|
| 1.000 | 6.632 | 5.922 | 1,7 | 33.890 | 7 s |
| 10.000 | 66.276 | 59.336 | 13,6 | 345.510 | 7 s |
| 50.000 | 331.669 | 296.969 | 67,1 | 1.762.445 | 14 s |

O tamanho fica muito abaixo do limite de 10 GB por banco D1.

## 3. Variantes da vizinhança do grafo

Regra de negócio igual em todas: navegação não direcionada, profundidade limitada, sem atravessar `AREA`/`PESSOA` (aparecem como folhas).

- **A, view + CTE atual:** une os dois sentidos da `vw_grafo_arestas` numa CTE com `UNION ALL` e faz a recursão sobre ela. O SQLite materializa tudo a cada consulta e não usa índice.
- **B, view + 2 passos recursivos:** um passo por sentido, ainda sobre a view. Ganho pequeno, porque a view é uma união de 22 consultas.
- **C, tabela materializada + 2 passos recursivos:** `poc_aresta` com índices em `(origem_tipo, origem_id)` e `(destino_tipo, destino_id)`. Cada passo é uma busca por índice.

## 4. Resultados

### 4.1 D1 remoto (banco temporário `jmendes-datamap-poc`, região ENAM)

Tempo de SQL no servidor D1 (`meta.duration`), 5 execuções, em ms. A ida e volta pelo Wrangler CLI (~4 s) é custo da ferramenta e não representa a chamada Worker → D1.

| Consulta | 1 mil p50 | 10 mil p50 | 50 mil p50 / máx | Nós (50 mil) |
|---|---:|---:|---:|---:|
| A: indicador prof. 2 | 15,9 | 132,5 | 722,1 / 777,6 | 46 |
| A: indicador prof. 3 | 15,8 | 140,6 | 763,2 / 796,2 | 952 |
| A: sistema-hub prof. 2 | 15,9 | 150,7 | 789,5 / 876,6 | 6.836 |
| B: indicador prof. 2 | 13,2 | 128,1 | 729,8 / 774,5 | 46 |
| B: indicador prof. 3 | 13,2 | 123,6 | 697,2 / 708,4 | 952 |
| B: sistema-hub prof. 2 | 15,4 | 137,3 | 783,8 / 821,2 | 6.836 |
| **C: indicador prof. 2** | **0,7** | **0,7** | **0,7 / 10,0** | 46 |
| **C: indicador prof. 3** | **3,6** | **4,7** | **8,0 / 57,7** | 952 |
| **C: sistema-hub prof. 2** | **3,9** | **20,6** | **56,2 / 156,9** | 6.836 |
| FTS: prefixo `receit*` | 0,5 | 1,4 | 7,3 / 43,4 | 50 |
| FTS: `analise previsao` (sem acento) | 0,4 | 0,8 | 1,9 / 10,3 | 50 |
| Dashboard resumo | 0,7 | 3,9 | 18,4 / 56,0 | 1 |

### 4.2 SQLite local (Python 3.14, SQLite 3.50, limite de 5 termos compostos do D1)

15 execuções, p50 / p95 em ms.

| Consulta | 1 mil | 10 mil | 50 mil |
|---|---:|---:|---:|
| A: indicador prof. 2 | 13,5 / 17,4 | 208,1 / 257,7 | 2.146,6 / 2.367,4 |
| A: indicador prof. 3 | 22,8 / 41,9 | 201,7 / 223,8 | 2.393,6 / 2.893,2 |
| A: sistema-hub prof. 2 | 22,0 / 32,0 | 227,1 / 335,5 | 2.175,3 / 2.528,6 |
| B: indicador prof. 2 | 15,2 / 19,2 | 159,9 / 209,2 | 1.234,9 / 1.687,9 |
| B: indicador prof. 3 | 17,3 / 31,5 | 197,3 / 215,3 | 1.150,7 / 1.820,1 |
| B: sistema-hub prof. 2 | 14,5 / 16,5 | 215,2 / 239,3 | 1.449,4 / 1.894,6 |
| C: indicador prof. 2 | 0,2 / 1,0 | 0,2 / 1,3 | 0,1 / 1,1 |
| C: indicador prof. 3 | 1,7 / 4,4 | 3,0 / 5,8 | 7,0 / 8,8 |
| C: sistema-hub prof. 2 | 2,1 / 3,6 | 17,4 / 31,9 | 63,1 / 82,6 |
| FTS: prefixo `receit*` | 0,3 / 1,0 | 0,8 / 1,7 | 3,4 / 6,3 |
| FTS: `analise previsao` | 0,1 / 0,1 | 0,2 / 0,5 | 0,9 / 1,2 |
| Dashboard resumo | 0,2 / 0,4 | 2,7 / 4,4 | 29,1 / 32,3 |

O SQLite local foi mais lento que o D1 na variante A. O D1 roda em servidores dedicados, e a variação no local vem da máquina de desenvolvimento. A **ordem de grandeza entre as variantes é a mesma** nos dois ambientes.

## 5. Premissas e riscos

| Item | Detalhe | Tratamento |
|---|---|---|
| Volume estimado | **Confirmado:** volume do RH (27/11/2026): 39 indicadores, 200 dados, 11 sistemas, 32 planilhas e 25 dashboards (~300 ativos). Processos, integrações, pessoas e áreas não foram informados | Os cenários de 1 mil a 50 mil ativos cobrem com folga esse volume e futuras ondas; AV-24 resolvida |
| Latência Worker → D1 | Medido o tempo de SQL no D1; a chamada a partir do Worker soma rede interna (normalmente dezenas de ms) | Medir na API real da #29 (Mapa) |
| Busca em português | FTS5 `unicode61 remove_diacritics 2` ignora acentos, mas **não faz radicalização** ("receitas" ≠ "receita") | Na API, buscar por prefixo (`termo*`) em cada palavra; dicionário de sinônimos só se o uso pedir |
| Manutenção da tabela de arestas | A tabela materializada precisa ficar em sincronia com as tabelas de relacionamento | Triggers no D1 (INSERT/DELETE nas 13 tabelas de relação e nas colunas de FK) ou gravação pela API na mesma transação (`batch`); decidir na #29 |
| Nós-hub | Sistema muito conectado traz até 6.836 nós em prof. 2 (50 mil ativos); o tempo fica baixo, mas a tela não comporta isso | Limitar nós por expansão na API e paginar/agrupar na UI (#29/#30) |
| Escritas no D1 | Carga de 50 mil ativos = 1,76 milhão de linhas gravadas; o plano gratuito limita 100 mil/dia | Cargas grandes (importação Excel, #28) em lotes; confirmar o plano da conta na AV-23 |

## 6. Próximos passos

1. **#29 (API do grafo):** criar migration com `grafo_aresta` (tabela + 2 índices + sincronização) no lugar da leitura direta da view e implementar a CTE de 2 passos.
2. **#24 (pesquisa):** busca por prefixo em cada termo e `ORDER BY rank`.
3. **#44 (desempenho):** repetir este roteiro pela API publicada, com o volume confirmado.

## 7. Como reproduzir

```powershell
python3 -I scripts/poc_d1/poc.py local
```

Para medir no D1 remoto, use **sempre um banco temporário**, nunca o `jmendes-datamap`: crie o banco, aplique as migrations, carregue com `poc.py gerar N arquivo.sql` + `wrangler d1 execute <banco> --remote --file`, meça com `poc.py remoto N <banco> <config>` e apague o banco no final.
