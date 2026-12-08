# Plano de Desenvolvimento por Etapas — J. Mendes DataMap (v1.0)

Data: 08/12/2026 · Substitui a "Ordem sugerida de construção" de `03_backlog.md`.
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

## 3. Situação atual (revisão em 08/12/2026)

**Entregue (main):** fundação (scaffold, CI, deploy, Entra ID/RBAC, UI base), Administração (áreas/gerências, pessoas, perfis, listas, parâmetros), **Indicadores** (#14–16), **Dados** (#17–18), Responsáveis (#25), Workflow (#26), Revisões/auditoria (#27), Pesquisa/ficha/Excel (#24), API do grafo (#29), desempenho (#44), manual v0.1.

**Aguardando validação/merge:** PR #75 (troca de responsáveis, #74), PR #76 (`.gitignore` da `.claude/`), PR #77 (login simulado).

**Lacunas na web:**

| Menu | Situação |
|---|---|
| Dashboard, Áreas, Sistemas, Processos, Relatórios, Oportunidades | "Em construção" |
| Planilhas, Integrações, Regras, Mapa | Sem item no menu |
| Indicador | Faltam `relatorio_origem_id` e vínculos com relatório, processo e planilha (dependem dos módulos) |
| Dado | Faltam `processo_id` e vínculos com sistema, planilha e integração |
| Workflow | Só Indicador e Dado |

## 4. Etapas

### Etapa 0 — Consolidar o que está pronto
- Validar e integrar PRs #75, #76, #77.
- Roteiro: com o login simulado, percorrer Indicadores, Dados, Governança, Pesquisa e Administração por perfil (Admin, Dono, Curador, Consulta).
- **Decisão pedida:** itens de menu sem tela ficam ocultos até a etapa deles, ou visíveis como "Em breve"?

### Etapa 1 — Sistemas (#19, #20)
- Campos: nome, fabricante, categoria (lista), finalidade, área proprietária, criticidade, ciclo de vida, frequência de recertificação.
- Obrigatórios na submissão: área proprietária e Responsável Técnico (RN-SIS-001/002).
- Vínculo Dado ↔ Sistema com papel (origem/destino/consumo) e **fonte oficial**, nas fichas do dado e do sistema.
- **Decisão pedida:** AV-26 — nome de sistema único (global ou por área)?

### Etapa 2 — Processos (#21)
- Campos: nome, finalidade, área, entradas/saídas, frequência de recertificação.
- Vínculos: Dado → Processo (`dado.processo_id`), Indicador ↔ Processo, Sistema ↔ Processo.
- **Decisão pedida:** AV-27 — um dado pertence a um único processo ou a vários?

### Etapa 3 — Relatórios e Dashboards (#22)
- Campos: nome, tipo (Dashboard, Relatório…), finalidade, audiência, área, frequência, plataforma (sistema), criticidade.
- Vínculos: Indicador ↔ Relatório, Relatório ↔ Dado, e o campo "relatório de origem" no indicador.

### Etapa 4 — Planilhas críticas (#23)
- Campos: nome, finalidade, área, **localização (somente referência; nunca o conteúdo)**, frequência, criticidade, risco.
- Vínculos: Dado ↔ Planilha, Indicador ↔ Planilha, Planilha ↔ Sistema.
- **Decisão pedida:** AV-26 — unicidade do nome da planilha.

### Etapa 5 — Áreas (consulta)
- Tela "Áreas": árvore Gerência → Área e, ao selecionar, os ativos e responsáveis da área. Só leitura (manutenção segue na Administração).

### Etapa 6 — Mapa Corporativo de Informações (#30)
- Entra depois das etapas 1–4 para já ter todos os tipos de nó do MVP.
- Iniciar por qualquer ativo (busca), expandir por clique, ficha lateral, filtros por tipo. A API (#29) já existe.

### Etapa 7 — Importação Excel (#28)
- Só após os campos estarem estáveis e validados. Template por módulo, pré-validação, relatório de duplicidades, confirmação.

### Etapa 8 — Fechamento do MVP
- Revisão de segurança e privacidade (#43), manual completo (#45), workshop de validação com o RH (`04_pauta_workshop_validacao.md`).
- **Gate MVP:** aceite formal antes de iniciar V1. Pendente: AV-23 (aprovação corporativa do Cloudflare).

### Etapas V1 (após o Gate MVP, mesma regra de avanço)
| Etapa | Módulo | Issue | Decisão pendente |
|---|---|---|---|
| 9 | Integrações/fluxos e linhagem (menu + campos + Dado ↔ Integração) | #33 | AV-02 |
| 10 | Regras relevantes (premissa/regra/exceção) | #34 | AV-28 |
| 11 | Classificação e riscos (regras de bloqueio por parâmetro) | #32 | AV-05 |
| 12 | Recertificação e alertas 30/15/5 | #35 | AV-14 |
| 13 | Dashboard executivo | #36 | — |
| 14 | Consulta de auditoria; exportação completa e backup | #37, #38 | AV-23 |
| 15 | Mapa: filtros, caminho, linhagem, impacto | #31 | — |

### Etapas V2
| Etapa | Módulo | Issue | Decisão pendente |
|---|---|---|---|
| 16 | Oportunidades: cadastro, vínculos, classificação, status | #39, #41 | AV-16 |
| 17 | Prioridade e dashboard do backlog | #40, #42 | AV-10 |

## 5. Riscos e premissas
- **Premissa:** o padrão de tela de Indicadores/Dados é reaproveitado (componentes genéricos de lista, formulário e vínculos) a partir da Etapa 1, reduzindo o esforço das etapas 2–4.
- **Risco:** capacidade compartilhada do desenvolvedor — o gate por etapa evita trabalho parcial acumulado.
- **Risco:** decisões A Validar travarem a etapa — cada uma é pedida **antes** de iniciar a etapa correspondente.
