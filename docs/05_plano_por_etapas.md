# Plano de Desenvolvimento por Etapas — J. Mendes DataMap (v1.2)

Data: 08/12/2026 · v1.1 (mesmo dia): módulos reestruturados por decisão da responsável pelo produto · v1.2 (mesmo dia): reformulação visual e funcional a partir de 8 telas de referência · Substitui a "Ordem sugerida de construção" de `03_backlog.md`.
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

## 3. Módulos da aplicação (reformulação de 08/12/2026)

Menu definido a partir das telas de referência enviadas pela responsável pelo produto (usadas como inspiração, na identidade visual da J. Mendes; o nome continua "J. Mendes DataMap").

| Menu | Conteúdo | Etapa |
|---|---|---|
| Visão geral (página inicial) | Cartões, status das informações, fontes por tipo, pontos de atenção (inclui a fila de aprovação), acesso rápido | 6 |
| Informações | Informações e, dentro delas, os Dados | 7 (provisório na 6: abas Informações e Dados) |
| Mapa de informações | Rastreabilidade informação → dados → fontes → consumidores (`grafo_aresta`) | 10 |
| Fontes de dados | Sistema, Planilha e Dashboard numa lista só, com detalhe da fonte | 8 (provisório na 6: abas) |
| Responsáveis | Vínculos pessoa ou equipe ↔ item, por papel | 9 (provisório na 6: tela de Governança) |
| Consumidores | Vínculos área ou equipe/grupo ↔ informação, com finalidade e forma de consumo | 9 |
| Configurações | Geral, Cadastros auxiliares (Áreas, Equipes, listas), Perfis e permissões, Notificações, Auditoria | 11 (provisório na 6: abas Áreas e Administração) |

Decisões da reformulação (08/12/2026):
- **Status:** o fluxo de 5 situações continua; a tela agrupa Submetido e Em revisão como **Em validação** e Publicado como **Validada**; Devolvido aparece à parte.
- **Equipes e grupos:** novo cadastro; responsável pode ser pessoa ou equipe e consumidor pode ser área ou equipe/grupo. A aprovação continua exigindo uma pessoa como Dono.
- **Papéis:** somados aos atuais. Na tela, Dono = "Responsável pela informação", Técnico = "Responsável técnico" e há um papel novo "Atualização do dado"; Dono e Curador seguem no fluxo.
- **Módulos do sistema:** o sistema ganha uma lista de módulos; o vínculo dado ↔ fonte ganha módulo de origem e responsável pela atualização.
- **Consumo:** o vínculo de consumidor ganha Finalidade de uso e Forma de consumo (lista editável); tipo de consumo e frequência ficam no detalhe.
- **Avisos:** só dentro do DataMap (sino do topo e pontos de atenção); e-mail fica para etapa futura (serviço da TI e avaliação de LGPD).
- **Fora do menu:** Áreas vai para Configurações; a fila da Governança vai para a Visão geral; Oportunidades fica para a V2.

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

### Etapa 5 — Áreas (consulta) ✅ PR #84 integrado
- Árvore Gerência → Área e, ao selecionar, os ativos e responsáveis da área. Só leitura (manutenção segue na Administração).
- Premissas: ao abrir uma Gerência, entram também os ativos das áreas ligadas a ela; responsáveis mostram só o nome (sem e-mail), com os papéis nos ativos e os perfis na área.

### Reformulação pelas telas de referência (Etapas 6 a 11)

### Etapa 6 — Layout, menu e Visão geral — ✅ concluída (PR #85)
- Barra lateral preta com o menu da seção 3, caminho de navegação no topo, padrão visual de filtros, tabelas e selos de status agrupados.
- Visão geral: filtros por área e status, cartões, status das informações, fontes por tipo, pontos de atenção, informações mapeadas e acesso rápido.
- Telas atuais reaproveitadas em abas até as etapas seguintes; endereços antigos (#/dados, #/sistemas…) continuam abrindo a tela certa.

### Etapa 7 — Informações e Dados — ✅ concluída (PR #86)
- Lista de Informações (filtros por nome, área, consumidor e status; descrição curta, nº de dados, consumidores), detalhe da informação e "Abrir mapa". O cadastro de Dado fica dentro de Informações.
- Entregue: lista paginada com filtros e status agrupado; detalhe com Dados gerais, Dados vinculados, Consumidores, Planilhas e dashboards, Responsáveis e Fluxo e histórico; aba Dados no mesmo padrão.
- Premissas: "Abrir mapa" entra com o Mapa (Etapa 10); o filtro Consumidor usa as áreas até o cadastro de Equipes/Grupos (Etapa 9).

### Etapa 8 — Fontes de dados — ✅ concluída (PR #87)
- Lista única de Sistema, Planilha e Dashboard (filtros por tipo, fonte, dado e informação) e detalhe da fonte com abas Dados gerais, Vínculos e Histórico.
- Banco: módulos do sistema; módulo de origem e responsável pela atualização no vínculo dado ↔ fonte.
- Entregue: aba **Todas as fontes** (lista única com filtros por tipo, fonte, dado, informação, área e status) e detalhe da fonte; módulos do sistema (migration 0015, tabela `sistema_modulo`); módulo de origem e responsável pela atualização no vínculo dado ↔ sistema; "Editar" e "Nova fonte" abrem o cadastro de cada tipo.
- Premissas: módulo e responsável pela atualização valem para o vínculo com **sistema** (planilha e dashboard não têm módulos); o responsável é uma pessoa até o cadastro de Equipes (Etapa 9); as abas Sistemas, Planilhas e Dashboards continuam como cadastro.

### Etapa 9 — Equipes, Responsáveis e Consumidores — ✅ concluída (PR #88)
- Cadastro de Equipe/Grupo; papel "Atualização do dado"; responsável pessoa ou equipe; consumidor área ou equipe/grupo com Finalidade de uso e Forma de consumo.
- Decisões (08/12/2026): equipe só como Responsável técnico ou Atualização do dado (Dono e Curador seguem pessoa); equipe tem membros, que não dão permissão; só o Administrador mantém equipes; Atualização do dado no dado e no vínculo dado ↔ sistema.
- Entregue: Configurações > Equipes e grupos; Responsáveis com abas Vínculos (lista com filtros) e Sem Dono e por pessoa; tela Consumidores; consumidor área ou equipe no detalhe da informação; migration 0016 (recria `ativo_responsavel` e `indicador_consumidor`, mantém o grafo).

### Etapa 10 — Mapa de informações (#30) — em validação
- Informação ao centro, dados com origem e quem atualiza, consumidores com finalidade; painel de detalhes e relacionamentos; zoom, ajustar à tela e exportar.
- Entregue: rota `GET /api/v1/mapa/informacao/:id` (somente leitura, itens ativos; substituída depois por `GET /api/v1/mapa/grafo`, usada no mapa mental); tela Mapa em 4 colunas (depois refeita como mapa mental) (Fontes → Dados → Informação → Consumidores) com destaque das ligações do item selecionado; painel de detalhes; zoom, ajustar à tela, exportar imagem (PNG) e planilha (CSV); botão "Abrir mapa" na lista e no detalhe da informação. Sem migration.

### Etapa 11 — Configurações
- Abas Geral, Cadastros auxiliares, Perfis e permissões, Notificações e Auditoria. Exigências de cadastro, periodicidade de revisão, lembrete e página inicial passam a ser configuráveis; lembretes no sino do topo.
- Entregue: abas Geral, Cadastros auxiliares, Perfis e permissões, Notificações e Auditoria; parâmetros novos (exigir vínculo e Responsável técnico na submissão, periodicidade padrão, página inicial, avisos); próxima revisão calculada na publicação e ação **Confirmar revisão sem alterações** (Dono); sino com fila e revisões a vencer/vencidas (Dono e Curador); revisões vencidas nos Pontos de atenção; `GET /api/v1/config`, `GET /api/v1/workflow/notificacoes`, `GET /api/v1/admin/auditoria`. Migration 0017. E-mail dos avisos segue pendente (AV-14).

### Etapa 12 — Importação Excel (#28)
- Só após os campos estarem estáveis e validados. Template por módulo, pré-validação, relatório de duplicidades, confirmação.
- Entregue (com AV-20 ainda em validação; tudo entra como Rascunho): Configurações > Importação Excel; modelo .xlsx gerado no navegador (uma aba por tipo, Vínculos, Listas e Instruções); leitura no navegador, sem guardar o arquivo; `GET /api/v1/importacao/modelo`, `POST /api/v1/importacao/validar` (pré-validação e duplicidades) e `POST /api/v1/importacao/confirmar` (grava tudo num único batch, auditoria IMPORTACAO). Mesmas regras do cadastro pela tela. Limite de 500 linhas e 5 MB. Responsáveis ficam fora do modelo (seguem pela tela). Sem migration.

### Etapa 13 — Fechamento do MVP
- Revisão de segurança e privacidade (#43), manual completo (#45), workshop de validação com o RH (`04_pauta_workshop_validacao.md`).
- **Gate MVP:** aceite formal antes de iniciar V1. Checklist, pedido à TI, roteiro de deploy e testes de aceite em `07_gate_mvp.md`. Pendente: workshop, AV-23 (aprovação corporativa do Cloudflare) e registro no Entra ID.
- Entregue: revisão técnica de segurança e privacidade (`docs/06_revisao_seguranca.md`) com correções: ADMIN inicial só no bootstrap e auditado; cabeçalhos de segurança na API e no front (CSP, `frame-ancestors`, `no-store`); vínculos na importação com a mesma regra das rotas; endurecimento do leitor Excel; `fflate` 0.8.4 (0 vulnerabilidades nas dependências de produção). Manual v1.0 (guia rápido, privacidade, glossário) e pauta do workshop atualizados. Decisões de acesso e o aceite do Cloudflare ficam para o workshop.

### Etapas V1 (após o Gate MVP, mesma regra de avanço)
| Etapa | Módulo | Issue | Decisão pendente |
|---|---|---|---|
| 14 | Classificação e riscos (regras de bloqueio por parâmetro) | #32 | AV-05 |
| 15 | Recertificação e alertas por e-mail | #35 | AV-14 |
| 16 | Visão geral: exportação Excel/PDF e indicadores por área | #36 | — |
| 17 | Consulta de auditoria; exportação completa e backup | #37, #38 | AV-23 |
| 18 | Mapa: filtros, caminho, linhagem, impacto | #31 | — |

### Etapas V2
| Etapa | Módulo | Issue | Decisão pendente |
|---|---|---|---|
| 19 | Oportunidades: cadastro, vínculos, classificação, status | #39, #41 | AV-16 |
| 20 | Prioridade e painel do backlog | #40, #42 | AV-10 |

## 5. Riscos e premissas
- **Premissa:** o padrão de tela de Informação/Dado/Sistema é reaproveitado nas etapas 3 e 4.
- **Premissa:** os textos e números das telas de referência são fictícios e não entram no banco.
- **Risco:** as etapas 8 e 9 mudam o banco; as migrations acumuladas (0011 em diante) exigem backup (`wrangler d1 export`) antes de aplicar no D1 remoto.
- **Premissa:** a tabela `relatorio` e o código interno RELATORIO foram mantidos para o Dashboard; renomear exigiria recriar gatilhos do mapa e da busca sem ganho para o usuário.
- **Risco:** capacidade compartilhada do desenvolvedor — o gate por etapa evita trabalho parcial acumulado.
- **Risco:** decisões A Validar travarem a etapa — cada uma é pedida **antes** de iniciar a etapa correspondente.
