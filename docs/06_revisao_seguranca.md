# Revisão de segurança e privacidade pré-produção — J. Mendes DataMap (#43)

> **Versão 1.0 — 09/12/2026 (Etapa 13).** Revisão técnica do código, da configuração e das dependências do MVP.
> **Não substitui** a validação da Segurança da Informação e do Encarregado (DPO): os itens marcados **Decisão** e o aceite do Cloudflare (AV-23) devem ser tratados no workshop (`04_pauta_workshop_validacao.md`, bloco 6).

## 1. Escopo e método
- **Código:** API (Worker Hono, `api/src`), banco D1 (`db/migrations`), front React (`web/src`) e CI (`.github/workflows/ci.yml`).
- **Como foi feita:** leitura dirigida por checklist (autenticação, autorização, injeção, cabeçalhos, auditoria, XSS, segredos e dados pessoais), com uma segunda revisão independente. Também foram feitos `npm audit` e testes no navegador com os cabeçalhos aplicados (`wrangler pages dev`).
- **Fora do escopo:** teste de intrusão, revisão da conta Cloudflare e da configuração do Entra ID em produção, que ainda não foram feitas pela TI.

## 2. Resultado
Nenhum achado de severidade **Alta**: nenhuma injeção de SQL, nenhum desvio de autenticação, nenhum XSS e nenhum segredo no repositório.
Seis achados foram corrigidos neste PR. Seis dependem de decisão (seção 5).

## 3. Checklist (critérios de aceite do #43)

### 3.1 LGPD
| Item | Situação |
|---|---|
| Catálogo guarda só metadados (nome, finalidade, localização), nunca o conteúdo | ✅ Por desenho: não há upload. A planilha é só uma referência (link ou caminho validado no servidor). A importação Excel lê o arquivo no navegador e não o guarda |
| Aviso de "não inserir dados pessoais" nos campos livres e na importação | ✅ No manual (seção 1, com exemplos de certo e errado), na tela e no modelo de importação |
| Classificação LGPD do dado | ✅ O campo existe; a exigência na submissão é um parâmetro (AV-05) |
| Varredura automática de padrões (CPF, e-mail) nos campos livres | ⏳ **Decisão AV-21**: hoje só há o aviso |
| Rastreabilidade (quem fez o quê e quando) | ✅ Auditoria append-only (triggers no banco), com antes e depois, em todas as escritas, no fluxo e na importação. Consulta em Configurações > Auditoria |
| Dados pessoais tratados pelo próprio sistema | Nome, e-mail corporativo e objectId do Entra ID das pessoas com acesso ou responsáveis. Base: execução das atividades de governança (a validar pelo DPO) |
| Residência dos dados | ⏳ **AV-23**: D1 na região ENAM (América do Norte), conta Cloudflare individual provisória |

### 3.2 Menor privilégio
| Item | Situação |
|---|---|
| Primeiro acesso entra como Consulta | ✅ |
| Escrita só com perfil de escrita **na área do item** (Curador, Dono, Entrevistador) ou Admin | ✅ Conferido em todas as rotas de escrita e, linha a linha, na importação |
| Segregação no fluxo: só o Curador submete, só o Dono aprova, quem submeteu não aprova | ✅ |
| Auditoria detalhada só para os responsáveis do item, Admin e Segurança/Privacidade | ✅ |
| ADMIN inicial (`ADMIN_INICIAL_OID`) | ✅ **Corrigido:** era reconcedido a cada acesso e sem auditoria. Agora só vale enquanto não existe nenhum ADMIN, e a concessão fica auditada |
| Quem pode entrar no sistema | ⏳ **Decisão:** ver S-07 |

### 3.3 Sem dados pessoais no catálogo e nos exemplos
| Item | Situação |
|---|---|
| Sementes, testes e demonstração | ✅ Só usuários e áreas fictícios (`simulado-*`, `exemplo.com`) |
| Segredos versionados (`.dev.vars`, tokens, chaves) | ✅ Nenhum. `.dev.vars` está no `.gitignore` e nunca entrou no histórico. Tenant e Client ID não são segredos |
| Nome da responsável pelo produto e conta em `README`, `CONTRIBUTING` e docs | ℹ️ Uso legítimo. Rever se o repositório for aberto |

### 3.4 Aceite de risco do Cloudflare (AV-23)
⏳ **Pendente de assinatura.** Riscos a aceitar ou mitigar:
1. Metadados corporativos fora do ambiente Microsoft, em conta Cloudflare **individual** (provisória), e não corporativa.
2. Residência dos dados nos EUA (D1, região ENAM).
3. Dependência de fornecedor, mitigada por API documentada e exportação (backup completo previsto na V1, #38).

| Papel | Nome | Decisão | Data |
|---|---|---|---|
| Segurança da Informação | | | |
| Privacidade (DPO) | | | |
| TI | | | |
| Responsável pelo produto | | | |

## 4. Achados corrigidos neste PR
| # | Severidade | Achado | Correção |
|---|---|---|---|
| S-01 | Média | `ADMIN_INICIAL_OID` recebia ADMIN de volta a cada requisição (a remoção não valia) e sem auditoria | Concessão só enquanto não há nenhum ADMIN; auditada (`auth.ts`). Teste novo |
| S-02 | Média | Sem cabeçalhos de segurança: sem CSP e sem proteção contra clickjacking. Os tokens MSAL ficam no `sessionStorage` | Front: `web/public/_headers` com CSP restrita, `frame-ancestors 'none'`, `nosniff`, `no-referrer` e HSTS. API: `secureHeaders` e `Cache-Control: no-store`. Testado no navegador, sem violações |
| S-03 | Média | A importação permitia ligar um dado novo a uma Informação **publicada de outra área**, coisa que a tela não permite | O vínculo na importação segue a regra da rota de cada par: Informação–Dado exige a informação editável; Dado–Sistema, o dado. Teste novo |
| S-04 | Baixa | Entradas forjadas (`constructor`) davam erro 500 no fluxo, nos responsáveis e na pesquisa; linha nula na importação também | `Object.hasOwn` nas tabelas de consulta; linha inválida tratada. Teste novo (importação) |
| S-05 | Baixa | Leitor Excel: tamanho declarado no zip podia mentir, e um índice de linha ou coluna enorme travava a aba | Confere o tamanho real descompactado e limita linhas (2.000) e colunas (60) |
| S-06 | Moderada (dependência) | `fflate@0.8.2`: laço infinito com ZIP64 malformado | Atualizada para `0.8.4`. `npm audit --omit=dev`: **0 vulnerabilidades** |

## 5. Pontos que dependem de decisão (para o workshop)
| # | Severidade | Achado | Proposta |
|---|---|---|---|
| S-07 | Média | Qualquer conta do diretório, inclusive convidados B2B, entra como Consulta e lê o catálogo inteiro | No Entra ID, "Atribuição necessária" = **Sim**, com um grupo do DataMap (`docs/entra_id.md`). Opcional: recusar convidados na API |
| S-08 | Média | Tirar o perfil Dono ou Curador de uma pessoa **não** tira o papel dela nos itens: ela continua aprovando ou submetendo | Escolher: (a) o fluxo exige também o perfil vigente na área; ou (b) ao remover o perfil, retirar ou sinalizar os papéis da pessoa, com auditoria |
| S-09 | Média | Vínculos "mantidos pelos dois lados" (planilha, sistema, dashboard) permitem alterar o vínculo de um item **publicado** ou de **outra área** a partir do outro lado | Exigir os dois lados editáveis, ou bloquear quando o outro lado estiver em fluxo ou publicado |
| S-10 | Baixa | Qualquer perfil de escrita da área (inclusive Entrevistador) troca o Dono de um item já submetido, escolhendo quem aprova. A troca é auditada | Bloquear a troca de Dono e Curador com o item em fluxo, ou restringi-la ao Admin ou ao Dono atual |
| S-11 | Baixa | O vínculo do pré-cadastro com a conta usa `preferred_username`, que pode mudar, e a ligação não é auditada | Usar o e-mail/UPN verificado e auditar a ligação |
| S-12 | Baixa | O CORS aceita os previews `*.jmendes-datamap.pages.dev` (inclusive de PRs). O risco é baixo: o token é por origem e a API não usa cookie | Em produção, aceitar só a origem oficial |

## 6. Riscos residuais e recomendações operacionais
- **Dependências de desenvolvimento:** `npm audit` aponta 14 itens (2 críticos) em ferramentas que **não vão para produção**: `wrangler` 3, `vitest`, `vite` e `miniflare`. A correção exige atualizações maiores e merece um PR próprio, com os testes de regressão.
- **Login simulado:** só funciona com `AUTH_SIMULADO=1`, no `.dev.vars` local, **e** com o host local. Nunca rode `wrangler dev --ip 0.0.0.0` ou atrás de um túnel com o modo simulado ligado. Antes de usar `wrangler dev --remote`, configure um `preview_database_id`, para não apontar para o D1 de produção.
- **CSP:** se a URL da API mudar (domínio próprio ou conta corporativa), atualize `connect-src` em `web/public/_headers`.
- **Backup:** antes de aplicar as migrations acumuladas no D1 remoto, faça `wrangler d1 export` (plano, seção 5).
- **Proteção da `main`:** ainda é possível enviar commits direto para a `main`. Recomenda-se exigir PR com o CI aprovado.
