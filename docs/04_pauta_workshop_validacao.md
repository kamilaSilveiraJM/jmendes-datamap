# Pauta — Workshop de validação do MVP (J. Mendes DataMap)

> **Rascunho para a responsável pelo produto ajustar.** Data, participantes e horários são sugestões.
> Fonte: registro A Validar em `docs/00_START.md` e Issues com o rótulo `a-validar` (situação em 08/12/2026).

## Objetivo
Tomar as decisões que hoje bloqueiam o restante do MVP: **#19, #20, #21, #22, #23, #28, #30 e #43**.
Cada bloco termina com uma decisão registrada: o quê, quem decidiu e a data. Sem consenso, sai com um responsável e um prazo.

## Participantes sugeridos
| Papel | Por quê |
|---|---|
| Responsável pelo produto (Kamila Silveira) | Conduz e decide escopo |
| RH: Dono e Curador de dados | Área piloto (~300 ativos); valida cadastros e o template de coleta |
| TI / Sistemas | Sistemas, integrações e fonte oficial |
| Segurança da Informação e Privacidade (Encarregado/DPO) | LGPD, listas de classificação, aceite do Cloudflare |
| Desenvolvimento | Demonstra o que está pronto e estima o impacto das decisões |

**Duração:** cerca de 3 h, com um intervalo. **Formato:** demonstração curta, seguida de decisão por item.

## Pré-leitura (enviar 2 dias antes)
- Este documento.
- `docs/00_START.md`, seção "A Validar".
- Listas propostas em `db/migrations/0004_seed_listas_propostas.sql` (versão legível no anexo A).

## Roteiro

| # | Bloco | Tempo | Itens A Validar | Desbloqueia |
|---|---|---|---|---|
| 1 | Abertura e demonstração do que já está pronto | 15 min | — | — |
| 2 | Sistemas, planilhas e fonte oficial | 40 min | AV-03, AV-06, AV-26 | #19, #20, #23 |
| 3 | Processos e relatórios | 25 min | AV-27, AV-04 | #21, #22 |
| 4 | Mapa corporativo no MVP | 20 min | AV-19 | #30 |
| — | Intervalo | 10 min | — | — |
| 5 | Coleta e importação (template Excel) | 25 min | AV-20 | #28 |
| 6 | Segurança, privacidade e acessos | 40 min | AV-21, AV-23, AV-25, AV-11, AV-05 | #43 |
| 7 | Itens fora do MVP: só registrar responsável e prazo | 10 min | AV-14, AV-22, AV-28, AV-10 | V1/V2 |
| 8 | Encerramento: decisões, responsáveis e próximos passos | 10 min | — | — |

### 1. Abertura e demonstração (15 min)
**MVP completo (Etapas 1 a 12, atualizado em 09/12/2026):** Informações e Dados; Fontes (sistemas com módulos, planilhas e dashboards) e seus vínculos; Responsáveis, Equipes e Consumidores; fluxo de aprovação com revisões, versões e revisão periódica; Visão geral com pontos de atenção; Mapa de informações; Pesquisa com exportação Excel; Configurações (parâmetros, perfis, listas, notificações no sino e auditoria); Importação Excel em duas etapas.
Usar só dados fictícios na demonstração (login simulado e banco local; `npm run dev:simulado:preparar`).

**Roteiro sugerido da demonstração (15 min):**
1. Visão geral: números, pontos de atenção e fila de aprovação.
2. Cadastrar uma informação fictícia, ligar um dado e uma fonte, atribuir Dono e Curador.
3. Submeter (Curador) e aprovar (Dono), mostrando o sino e o histórico.
4. Abrir o Mapa da informação e exportar a imagem.
5. Baixar o modelo de importação e mostrar a pré-validação de um arquivo com um erro proposital.

### 2. Sistemas, planilhas e fonte oficial (40 min)
| Decisão | Proposta atual | Pergunta ao grupo |
|---|---|---|
| **AV-03** Planilha é entidade própria ou categoria de Sistema? | Entidade própria. Categorias de Sistema: ERP, ALFRESCO, HCM | Confirmar e completar as categorias de Sistema |
| **AV-26** Unicidade de Sistema e Planilha | Sistema: nome único no catálogo. Planilha: nome único por área | Confirmar |
| **AV-06** Relação Dado ↔ Sistema | N:N com papel (Origem, Destino, Consumo) e marca "fonte oficial" | Um dado pode ter mais de uma fonte oficial? Conflito: **decidido em 08/12/2026, só alertar** (não bloqueia a submissão) |
| #19 Obrigatórios do Sistema | Responsável técnico e área proprietária | Falta algum? |
| #23 Planilha só como referência | Localização controlada, owner, risco e frequência; **nunca** o conteúdo | Que tipos de localização valem (SharePoint, rede, OneDrive)? |

### 3. Processos e relatórios (25 min)
| Decisão | Proposta atual | Pergunta ao grupo |
|---|---|---|
| **AV-27** Cardinalidade Processo ↔ Dado | O BRD exige 1 processo por dado | Um dado pode servir a vários processos? A proposta é N:N |
| #21 Campos de Processo | Área, finalidade, entradas e saídas; vínculo com sistemas e indicadores | Confirmar os campos mínimos |
| **AV-04** Dashboard ou Relatório | Entidade "Relatório" com tipo (Dashboard, Relatório gerencial, Operacional) | **Decidido em 08/12/2026:** sem tipo, todos são dashboards (plataforma = sistema). Confirmar os vínculos com indicadores, dados e sistema de execução |

### 4. Mapa corporativo no MVP (20 min)
| Decisão | Proposta atual | Pergunta ao grupo |
|---|---|---|
| **AV-19** Mapa básico já no MVP? | Sim. Começa por qualquer elemento, expande e recolhe nós, e o clique abre a ficha. A API já está pronta (#29) | Confirmar a entrada no MVP |
| Limites de navegação | Profundidade padrão 1 (máx. 3), até 500 nós; Área e Pessoa não são atravessadas | Os limites atendem ao uso esperado? |

### 5. Coleta e importação (25 min)
| Decisão | Proposta atual | Pergunta ao grupo |
|---|---|---|
| **AV-20** Template de coleta | Um Excel com uma aba por tipo de ativo, alinhado às fichas do roteiro | Quem preenche (Entrevistador ou a área)? |
| Importação | **Pronta (Etapa 12):** pré-validação, relatório de duplicidades e confirmação em duas etapas; tudo entra como Rascunho e segue o fluxo normal; até 500 linhas por arquivo | O modelo cobre as fichas do roteiro? Responsáveis devem entrar no modelo? |
| Carga inicial do RH | Cerca de 300 ativos (39 indicadores, 200 dados, 11 sistemas, 32 planilhas e 25 dashboards) | Prazo e responsável pelo preenchimento |

### 6. Segurança, privacidade e acessos (40 min)
| Decisão | Proposta atual | Pergunta ao grupo |
|---|---|---|
| **AV-23** Aprovação corporativa do Cloudflare | Aceite de risco formal: metadados fora do ambiente Microsoft e residência dos dados | Quem assina e até quando? Isso bloqueia a produção |
| **AV-21** Dados pessoais em campos livres | Sem upload no MVP, com aviso de "não inserir dados pessoais" nos campos livres | Basta o aviso ou é preciso varredura de padrões (CPF, e-mail)? |
| **AV-25** Listas controladas | Valores propostos (anexo A) | Validar com Segurança e Privacidade |
| **AV-05** LGPD obrigatória na submissão do Dado | Campo existe; a regra é ativável por parâmetro | Ligar já no MVP? |
| **AV-11** Matriz de perfis | Admin, Dono, Curador, Entrevistador, Consulta e Segurança/Privacidade, por área ou globais; primeiro acesso como Consulta | Validar a matriz (anexo B) |
| Ratificar (#27) | A auditoria detalhada (antes/depois) só é vista pelos responsáveis do item, Admin e Segurança/Privacidade | Confirmar |
| #43 Checklist pré-produção | Revisão técnica feita em `docs/06_revisao_seguranca.md` (LGPD, menor privilégio, sem dados pessoais nos exemplos, dependências) | Aceitar os riscos residuais listados e assinar o aceite do Cloudflare |

### 7. Fora do MVP: só registrar (10 min)
| Item | Tema | Registrar |
|---|---|---|
| AV-14 | Canal dos alertas de recertificação (notificação interna, e-mail ou Teams) | Responsável e prazo (V1) |
| AV-22 | Metas de recertificação ("a calibrar no Gate 1") | Responsável e prazo (V1) |
| AV-28 | Regras (premissas e exceções) do TAP | Entra na V1? (#34) |
| AV-10 | Fórmula de prioridade do Backlog IA (faixa 15–20 inalcançável) | Recalibrar até a V2 |

### 8. Encerramento (10 min)
Ler as decisões em voz alta, confirmar os responsáveis e os prazos, e combinar a data da próxima checagem.

## Registro de decisões (preencher no workshop)
| Item | Decisão | Quem decidiu | Data | Issue atualizada? |
|---|---|---|---|---|
| AV-03 | | | | |
| AV-06 | | | | |
| AV-26 | | | | |
| AV-27 | | | | |
| AV-04 | | | | |
| AV-19 | | | | |
| AV-20 | | | | |
| AV-23 | | | | |
| AV-21 | | | | |
| AV-25 | | | | |
| AV-05 | | | | |
| AV-11 | | | | |
| #43 (riscos residuais) | | | | |

## Anexo A — Listas controladas propostas (AV-25)
Valores atuais em `db/migrations/0003_seed_listas.sql` e `0004_seed_listas_propostas.sql`:
criticidade, frequência, LGPD, confidencialidade, qualidade percebida, confiabilidade, tipo de consumo, tipo de relatório e ciclo de vida.
Para a pré-leitura, extrair os rótulos com a tela **Configurações** (Admin) ou com a consulta `SELECT lista, rotulo FROM config_lista ORDER BY lista, ordem`.

## Anexo B — Matriz de perfis (AV-11)
| Perfil | Escopo | Pode |
|---|---|---|
| Consulta | Global | Ver catálogo, pesquisa, mapa e versões publicadas |
| Curador | Por área | Cadastrar e editar na área; submeter itens em que é Curador; abrir nova revisão |
| Dono | Por área | Cadastrar e editar na área; ser atribuído como Dono; revisar, devolver e aprovar seus itens; abrir nova revisão |
| Entrevistador | Por área | Cadastrar e editar na área (papel na coleta a confirmar no bloco 5) |
| Segurança/Privacidade | Global | Ver a auditoria detalhada; validar a classificação |
| Admin | Global | Administrar áreas, pessoas, perfis e listas; agir no fluxo (sem aprovar o que ele mesmo submeteu) |
