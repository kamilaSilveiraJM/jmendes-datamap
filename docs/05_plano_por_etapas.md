# Plano de Desenvolvimento por Etapas — J. Mendes DataMap (v1.1)

Data: 08/12/2026 · v1.1 (mesmo dia): módulos reestruturados por decisão da responsável pelo produto · Substitui a "Ordem sugerida de construção" de `03_backlog.md`.
Foco: **disponibilizar na aplicação web todos os módulos e campos do modelo de dados**, um módulo por vez.

## 1. Regra de avanço (gate por etapa)

1. Cada etapa tem **uma Issue-mãe** e, em regra, **um PR**.
2. O PR só é aberto com a **Definição de Pronto** (seção 2) cumprida e com deploy de preview.
3. A etapa é **validada pela Kamila** no preview, com o login simulado (#77), seguindo o roteiro de validação da etapa.
4. Só após o **"validado, pode fazer o merge"** o PR é integrado e a **próxima etapa é iniciada**. Não há trabalho em paralelo entre etapas.
5. Ajustes pedidos na validação entram no mesmo PR; novas ideias viram Issue para etapa futura.

## 2. Definição de Pronto (vale para todo módulo)

| # | Critério |
|---|---|
| P1 | Item no menu abre a tela real (sem "Em construção") |
| P2 | Lista com filtros (área, situação, criticidade, ativo/inativo) e busca por nome |
| P3 | Formulário com **todos os campos da tabela** em `0001_modelo_inicial.sql`, com listas controladas onde houver |
| P4 | Regras de obrigatoriedade conferidas **na submissão** (AV-08), com tela de pendências |
| P5 | Responsáveis (Dono, Curador, Técnico) pelo painel já existente (#25/#74) |
| P6 | Workflow (submeter, revisar, devolver, aprovar, nova revisão) estendido ao tipo |
| P7 | Relacionamentos do módulo editáveis nos dois sentidos (ex.: Dado ↔ Sistema na ficha do dado e do sistema) |
| P8 | Aparece na Pesquisa, na ficha do ativo e na exportação Excel |
| P9 | Auditoria de inclusão, alteração e inativação; sem exclusão física |
| P10 | Testes da API (permissões e regras) e CI verde |
| P11 | Manual do usuário atualizado (seção do módulo) |
| P12 | Aviso "não registre dados pessoais" em campos livres (AV-21) |

## 3. Módulos da aplicação (decisão de 08/12/2026)

| Menu | Base no banco | Situação |
|---|---|---|
| Painel Executivo (página inicial) | `vw_dashboard_resumo` | Ambiente e perfis hoje; números executivos na etapa 11 |
| Informação | `indicador` (o nome "Indicador" saiu da tela; a base não muda) | Disponível |
| Dado | `dado` | Disponível |
| Sistema | `sistema`, `dado_sistema` | Etapa 1 (PR #80) |
| Planilha | `planilha` e vínculos | Etapa 3 ✅ |
| Dashboard (catálogo de dashboards) | `relatorio` (tipo interno RELATORIO) e vínculos | Etapa 4 ✅ |
| Áreas | `area` | Etapa 5 (em validação) |
| Mapa | `grafo_aresta` (API #29 pronta) | Etapa 6 |
| Governança | responsáveis, workflow, revisões | Disponível |
| Oportunidades | `oportunidade` | V2 |
| Administração | áreas, pessoas, perfis, listas | Disponível |

- **Pesquisa** saiu do menu e virou a caixa de busca do topo (abre a mesma tela de resultados, ficha e exportação).
- **Removidos do produto e do banco** (migration 0012): Processo, Integração e Regra, com seus vínculos e o campo "processo" do Dado e da Oportunidade. Relatório deixa de existir como módulo; a tabela `relatorio` passa a guardar o catálogo de Dashboards.
- Issues encerradas: #21 (Processos), #33 (Integrações), #34 (Regras). AV-02, AV-27 e AV-28 deixam de se aplicar.

## 4. Etapas

### Etapa 0 — Consolidar o que está pronto ✅
- PRs #75, #76, #77 e #79 integrados; itens sem tela aparecem como "Em breve".

### Etapa 1 — Sistema (#19, #20) ✅ PR #80 integrado
- Cadastro completo, nome único por área (AV-26), Responsável Técnico na submissão, vínculo Dado ↔ Sistema com papel e fonte oficial (conflito só alerta, decidido em 08/12/2026).

### Etapa 2 — Reestruturação dos módulos ✅ PR #81 integrado
- Menu conforme a seção 3; "Indicador" passa a "Informação" na tela; Pesquisa no topo; Painel Executivo como página inicial; remoção de Processo, Integração e Regra do banco e da API.

### Etapa 3 — Planilha (#23) ✅ PR #82 integrado
- Campos: nome, finalidade, área, **localização (somente referência; nunca o conteúdo)**, frequência, criticidade, risco.
- Vínculos: Dado ↔ Planilha, Informação ↔ Planilha, Planilha ↔ Sistema.
- **Decidido (08/12/2026):** AV-26 — nome único por área.
- Na submissão: localização e criticidade, além do Dono. Risco em texto curto (sem lista controlada).

### Etapa 4 — Dashboard (#22) ✅ PR #83 integrado
- Catálogo de dashboards: nome, finalidade, audiência, área, frequência, plataforma (sistema, ex.: Power BI), criticidade.
- Vínculos: Informação ↔ Dashboard, Dashboard ↔ Dado, e o campo "dashboard de origem" na informação.
- **Decidido (08/12/2026):** sem campo "tipo" (AV-04), todos são dashboards e a ferramenta é a Plataforma; nome único por área (AV-26).
- Na submissão: plataforma e criticidade, além do Dono.

### Etapa 5 — Áreas (consulta) — em validação
- Árvore Gerência → Área e, ao selecionar, os ativos e responsáveis da área. Só leitura (manutenção segue na Administração).
- Premissas: ao abrir uma Gerência, entram também os ativos das áreas ligadas a ela; responsáveis mostram só o nome (sem e-mail), com os papéis nos ativos e os perfis na área.

### Etapa 6 — Mapa Corporativo de Informações (#30)
- Iniciar por qualquer ativo (busca), expandir por clique, ficha lateral, filtros por tipo. A API (#29) já existe.

### Etapa 7 — Importação Excel (#28)
- Só após os campos estarem estáveis e validados. Template por módulo, pré-validação, relatório de duplicidades, confirmação.

### Etapa 8 — Fechamento do MVP
- Revisão de segurança e privacidade (#43), manual completo (#45), workshop de validação com o RH (`04_pauta_workshop_validacao.md`).
- **Gate MVP:** aceite formal antes de iniciar V1. Pendente: AV-23 (aprovação corporativa do Cloudflare).

### Etapas V1 (após o Gate MVP, mesma regra de avanço)
| Etapa | Módulo | Issue | Decisão pendente |
|---|---|---|---|
| 9 | Classificação e riscos (regras de bloqueio por parâmetro) | #32 | AV-05 |
| 10 | Recertificação e alertas 30/15/5 | #35 | AV-14 |
| 11 | Painel Executivo: números do catálogo por área, exportação Excel/PDF | #36 | — |
| 12 | Consulta de auditoria; exportação completa e backup | #37, #38 | AV-23 |
| 13 | Mapa: filtros, caminho, linhagem, impacto | #31 | — |

### Etapas V2
| Etapa | Módulo | Issue | Decisão pendente |
|---|---|---|---|
| 14 | Oportunidades: cadastro, vínculos, classificação, status | #39, #41 | AV-16 |
| 15 | Prioridade e painel do backlog | #40, #42 | AV-10 |

## 5. Riscos e premissas
- **Premissa:** o padrão de tela de Informação/Dado/Sistema é reaproveitado nas etapas 3 e 4.
- **Premissa:** a tabela `relatorio` e o código interno RELATORIO foram mantidos para o Dashboard; renomear exigiria recriar gatilhos do mapa e da busca sem ganho para o usuário.
- **Risco:** capacidade compartilhada do desenvolvedor — o gate por etapa evita trabalho parcial acumulado.
- **Risco:** decisões A Validar travarem a etapa — cada uma é pedida **antes** de iniciar a etapa correspondente.
