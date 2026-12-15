# Modelo de Dados — J. Mendes DataMap (v0.1)

Banco: **Cloudflare D1 (SQLite)**. Scripts: `db/migrations/0001..0003`. Issue #3.
Princípio: **só metadados** (planilha guarda *referência* de localização, nunca conteúdo).

> **Reestruturação (08/12/2026, migration 0012):** Processo, Integração e Regra saíram do produto e do banco (tabelas `processo`, `integracao`, `regra`, `indicador_processo`, `sistema_processo`, `dado_integracao`, `regra_vinculo` e colunas `dado.processo_id`, `oportunidade.processo_id`). Na tela, Indicador chama-se **Informação** e `relatorio` é o catálogo de **Dashboards**; os nomes internos não mudaram. O diagrama e a tabela abaixo já refletem a remoção.

## 1. Diagrama (núcleo)

```mermaid
erDiagram
  AREA ||--o{ INDICADOR : "responsável"
  AREA ||--o{ DADO : ""
  AREA ||--o{ SISTEMA : "proprietária"
  AREA ||--o{ PESSOA : "lotação"
  INDICADOR }o--o{ DADO : indicador_dado
  INDICADOR }o--o{ AREA : "indicador_consumidor (área ou equipe)"
  EQUIPE ||--o{ EQUIPE_MEMBRO : "equipe_membro"
  EQUIPE }o--o{ INDICADOR : "indicador_consumidor / ativo_responsavel"
  INDICADOR }o--o{ RELATORIO : indicador_relatorio
  INDICADOR }o--o{ PLANILHA : indicador_planilha
  DADO }o--o{ SISTEMA : "dado_sistema (origem/destino/consumo, fonte_oficial, modulo_id, responsavel_atualizacao_id)"
  SISTEMA ||--o{ SISTEMA_MODULO : "sistema_modulo"
  DADO }o--o{ PLANILHA : dado_planilha
  DADO }o--o{ RELATORIO : relatorio_dado
  PLANILHA }o--o{ SISTEMA : planilha_sistema
  PESSOA }o--o{ INDICADOR : "ativo_responsavel (Dono/Curador/Técnico/Atualização)"
  OPORTUNIDADE }o--o{ INDICADOR : oportunidade_vinculo
```

## 2. Tabelas

| Grupo | Tabelas |
|---|---|
| Configuração | `config_lista`, `config_parametro` |
| Organização | `area` (Gerência→Área via `parent_id`), `pessoa`, `pessoa_perfil` |
| Ativos | `indicador` (Informação), `dado`, `sistema`, `relatorio` (Dashboard), `planilha` |
| Relacionamentos | `indicador_dado`, `indicador_consumidor`, `indicador_relatorio`, `indicador_planilha`, `dado_sistema`, `dado_planilha`, `relatorio_dado`, `planilha_sistema`, `sistema_modulo`, `equipe_membro`, `ativo_responsavel`* |
| Governança | `revisao`, `workflow_evento`, `recertificacao`, `alerta`, `auditoria` |
| Backlog (V2) | `oportunidade`, `oportunidade_vinculo`* |
| Busca | `busca_fts` (FTS5, sem acento) |
| Views | `vw_grafo_nos`, `vw_grafo_arestas`, `vw_dashboard_resumo`, `vw_vencidos` |

\* polimórficas (`tipo_ativo` + `ativo_id`), **sem FK** para o ativo — integridade validada na API (ADR-015). Necessário para uma única tabela de responsáveis servir a todos os tipos.

Colunas comuns a todo ativo: `status` (Rascunho→Submetido→Em Revisão→Devolvido→Aprovado→Publicado), `revisao`, `ativo`, `freq_recertificacao`, `ultima_revisao`, `proxima_revisao`, auditoria de criação/atualização.

## 3. Onde cada regra é garantida

| Regra | Garantia |
|---|---|
| RN-IND-001/002 nome único por área | Índice único `(area_id, nome NOCASE)` ✔ testado; a API (#14) também compara sem diferenciar maiúsculas acentuadas ("Ç" = "ç"), que o NOCASE não cobre |
| Cadastro de indicador (#14) | Área obrigatória já no rascunho; escrita por Curador, Dono ou Entrevistador da área (ou global) e Admin; leitura por qualquer autenticado; edição só em Rascunho/Devolvido; sem exclusão (inativar) |
| RN-IND-007 consumidor não repetido | PK composta |
| Cadastro de dado (#17) | Nome único por área (AV-26 decidida; índice `ux_dado_area_nome`, migration 0006, e comparação acentuada na API); mesmas permissões e fluxo do indicador; Dono, Curador e LGPD conferidos na submissão (criticidade deixou de ser exigida) (`GET /dados/:id/pendencias`; LGPD conforme `exigir_lgpd_na_submissao`, AV-05); fonte oficial em `dado_sistema` (#20) |
| Responsáveis por ativo (#25) | Decidido em 03/12/2026: atribui/remove quem edita o ativo (Curador, Dono ou Entrevistador da área, ou global, e Admin); **um único Dono** (índice parcial `ux_ativo_responsavel_dono`, migration 0007; troca com `substituir: true`), Curadores e Técnicos sem limite; Dono/Curador precisam ter o perfil na área do ativo ou global, Técnico qualquer pessoa ativa; troca permitida em qualquer situação, sempre auditada. Consulta por ativo, por pessoa e ativos sem Dono (`/responsaveis`), sem expor e-mail. **Etapa 9 (migration 0016):** papel `ATUALIZACAO` (só em dados); responsável pessoa **ou** equipe (`pessoa_id`/`equipe_id`, CHECK de exatamente um), equipe só em `TECNICO`/`ATUALIZACAO`; lista para a tela em `GET /responsaveis/vinculos`. Cadastro `equipe` + `equipe_membro` (só Admin, `/equipes`). `indicador_consumidor` aceita área ou equipe, com `finalidade` e `forma_consumo` (lista `forma_consumo`); lista em `GET /consumidores`. Grafo: nó `EQUIPE` e arestas de responsável/consumidor para equipe |
| RN-IND-003/004/005 (área, responsável, ≥1 dado) | API **na submissão** (AV-08): área obrigatória já no rascunho; ≥1 responsável de qualquer papel (AV-12) e ≥1 dado ativo conferidos por `GET /indicadores/:id/pendencias` (#15), aplicados pelo workflow (#26) |
| RF-IND-002 dados do indicador (#15) | `indicador_dado` (PK composta, sem repetição); dado ativo de qualquer área; mesma regra de escrita do indicador; inclusão e remoção auditadas |
| Pesquisa global e ficha (#24) | `busca_fts` sincronizada por gatilhos (migration 0008: inclusão, alteração de nome/texto livre e exclusão nos 7 tipos de ativo, com carga inicial); cada termo vira prefixo (FTS5 não radicaliza o português), sem acento, todos os termos exigidos; só ativos ativos; filtros por tipo, área, criticidade e situação; até 200 resultados; ficha com campos, responsáveis e ligações diretas (`vw_grafo_arestas`, sem Pessoa); exportação .xlsx no navegador (`write-excel-file`, carregada só ao exportar); qualquer autenticado consulta |
| RF-DAD-002 navegação dado ↔ indicador (#18) | Mesma tabela `indicador_dado` nos dois sentidos: `GET /dados/:id/indicadores`, `GET /indicadores/:id/dados` e filtros `?dado_id=` / `?indicador_id=` nas listas; o vínculo é mantido no indicador |
| RF-WKF-001 workflow (#26) | `POST /workflow/{indicador|dado}/:id/{submeter|iniciar-revisao|devolver|aprovar}`: só o Curador atribuído ao item submete (sem pendências e com Dono atribuído); só o Dono atribuído revisa, devolve (comentário obrigatório) ou aprova; Admin também age; quem submeteu não aprova. Aprovar grava Aprovado e Publicado em `workflow_evento`, snapshot em `revisao` e `ultima_revisao`. Histórico em `GET /workflow/:tipo/:id/historico`; fila pessoal em `GET /workflow/fila` |
| RN-DAD-001..004 (Dono, Curador, LGPD; criticidade não é mais exigida) | API na submissão; LGPD ativável por `exigir_lgpd_na_submissao` (AV-05) |
| RN-SIS-001/002 e cadastro de sistema (#19) | Nome único por área proprietária (AV-26, decidido em 08/12/2026; `ux_sistema_area_nome`, migration 0011, e comparação acentuada na API); área proprietária obrigatória já no rascunho; Responsável Técnico conferido na submissão (`GET /sistemas/:id/pendencias`) e Dono exigido pelo workflow; mesmas permissões e fluxo do indicador e do dado |
| Dashboard (#22) | Tabela `relatorio` (tipo interno `RELATORIO`, rota `/dashboards`). **Sem campo tipo** (AV-04, decidido em 08/12/2026: todos são dashboards; a ferramenta é a Plataforma `sistema_id`), coluna e lista `tipo_relatorio` removidas na migration 0014; nome único por área (AV-26, `ux_relatorio_area_nome`); audiência em texto curto; na submissão, plataforma e criticidade (`GET /dashboards/:id/pendencias`) e Dono pelo workflow. Vínculos `indicador_relatorio` e `relatorio_dado` pelos dois lados (`/dashboards/:id/{indicadores,dados}` e `/{indicadores,dados}/:id/dashboards`), auditados como `INDICADOR_RELATORIO` e `RELATORIO_DADO` e guardados no snapshot; `indicador.relatorio_origem_id` (dashboard de origem) editável na informação |
| Planilha (#23) | Nome único por área (AV-26, decidido em 08/12/2026; `ux_planilha_area_nome`, migration 0013, e comparação acentuada na API); `localizacao` aceita só referência (link http/https, caminho de rede `\\servidor\…` ou de unidade `X:\…`, uma linha, até 500 caracteres) — nunca o conteúdo; `risco` em texto curto; na submissão, localização e criticidade (`GET /planilhas/:id/pendencias`) e Dono pelo workflow. Vínculos `dado_planilha`, `indicador_planilha`, `planilha_sistema` mantidos pelos dois lados (`api/src/vinculos.ts`: `/planilhas/:id/{dados,indicadores,sistemas}` e `/{dados,indicadores,sistemas}/:id/planilhas`), auditados como `DADO_PLANILHA`, `INDICADOR_PLANILHA`, `PLANILHA_SISTEMA` e guardados no snapshot publicado |
| RF-SIS-002 dado ↔ sistema (#20) | `dado_sistema` (PK dado+sistema+papel ORIGEM/DESTINO/CONSUMO; `fonte_oficial`), mantido pelos dois lados (`/dados/:id/sistemas`, `/sistemas/:id/dados`) com o item do lado editado em Rascunho/Devolvido; mais de um sistema como fonte oficial do mesmo dado é **sinalizado** (`conflito_fonte_oficial`), sem bloquear (**decidido em 08/12/2026: só alertar**); auditado como `DADO_SISTEMA` e visível na auditoria dos dois itens; filtros `?dado_id=` / `?sistema_id=`. Etapa 8 (migration 0015): `modulo_id` (módulo de origem, de `sistema_modulo` do mesmo sistema) e `responsavel_atualizacao_id` (pessoa ativa), opcionais; módulos em `/sistemas/:id/modulos` (nome único por sistema, remoção bloqueada se em uso, auditado como `SISTEMA_MODULO`); lista unificada e vínculos em `GET /fontes` e `GET /fontes/:tipo/:id/vinculos` |
| RN-WKF-001/002 (só Dono aprova, só Curador submete) | API (papel em `ativo_responsavel` + `pessoa_perfil`) |
| RN-WKF-003 nova revisão ao editar publicado (#27) | Publicado não se edita direto: `POST /workflow/:tipo/:id/nova-revisao` (Curador ou Dono atribuído, ou Admin) volta o item a Rascunho com `revisao` N+1; a versão N fica no snapshot de `revisao`. Versões publicadas em `GET /workflow/:tipo/:id/revisoes[/:numero]` (qualquer usuário); auditoria do item e vínculos, campo a campo, em `GET /workflow/:tipo/:id/auditoria` (responsáveis do item, Admin, Segurança/Privacidade). Inativar indicador/dado é auditado como EXCLUSAO. `revisao` e `workflow_evento` imutáveis por trigger (0010) |
| RN-REC-001..004 | Cron Trigger gera `alerta` (30/15/5, único por destinatário); `vw_vencidos` |
| Auditoria | `auditoria` append-only (triggers bloqueiam UPDATE/DELETE) ✔ testado |

## 4. Mapa Corporativo

`vw_grafo_arestas` unifica todas as relações (origem, destino, relação). A API navega de forma **não-direcionada** com profundidade limitada (CTE recursiva, testada).
**Implementado na #29:** `GET /api/v1/grafo/{tipo}/{id}?profundidade=1..3&tipos=...` lê `grafo_aresta` (migration 0009), tabela materializada e indexada nos dois sentidos, mantida por 66 gatilhos que espelham as 22 fontes da view (gerados por `scripts/gerar_0009_grafo.py`; teste de consistência garante tabela = view). Um passo recursivo por sentido; só nós ativos, conferidos pela chave primária de cada tabela (a junção com `vw_grafo_nos`, que é uma união, custava até 10× mais); até 500 nós por resposta, os mais próximos primeiro, com aviso `truncado`. Premissas ajustáveis: profundidade padrão 1 e máxima 3. Medido com a carga da POC (50 mil ativos, SQLite local): 0,2 a 35 ms p50, máximo 98 ms no sistema mais conectado.
**Achado:** `AREA` e `PESSOA` são nós-hub: expandir através deles traz ativos sem relação direta (ex.: um processo só por estar na mesma área). Regra da API: **não atravessar AREA/PESSOA** durante a expansão; eles aparecem como folhas e só expandem por clique explícito.

## 5. Dados semente

`0003` contém **apenas** o que está na documentação; `0004` traz as listas **propostas** (AV-25): categorias de sistema (ERP, ALFRESCO, HCM), frequências de recertificação, 8 categorias de oportunidade e parâmetros (alertas 30/15/5). Nada além disso foi inventado.

## 6. A Validar (novos)

| ID | Item |
|---|---|
| AV-25 | **Resolvido por delegação (26/11/2026):** valores propostos em `0004_seed_listas_propostas.sql` (criticidade, frequência, LGPD, confidencialidade, qualidade, confiabilidade, tipo de consumo, tipo de relatório, ciclo de vida). Revisar no workshop de validação com Segurança/Privacidade |
| AV-26 | Unicidade de Dado, Sistema e Planilha (BRD só define para Indicador). **Dado: nome único por área (decidido em #17)**; **Sistema: nome único por área proprietária (decidido em 08/12/2026, #19)**; **Planilha: nome único por área (decidido em 08/12/2026, #23)**; **Dashboard: nome único por área (decidido em 08/12/2026, #22)** |
| AV-27 | ~~Cardinalidade Processo↔Dado~~ **Não se aplica (08/12/2026):** Processo saiu do produto (migration 0012) |
| AV-28 | ~~Regra (premissa/exceção)~~ **Não se aplica (08/12/2026):** Regra saiu do produto (migration 0012) |
| AV-24 | **POC concluída (#9, `docs/poc_d1.md`):** D1 mantido. Grafo deve usar tabela de arestas materializada e indexada (a CTE sobre a view leva ~750 ms com 50 mil ativos). **Resolvido (03/12/2026):** volume do RH (27/11/2026): 39 indicadores, 200 dados, 11 sistemas, 32 planilhas e 25 dashboards (~300 ativos) |
