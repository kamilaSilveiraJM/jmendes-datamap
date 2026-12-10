# Gate MVP — J. Mendes DataMap

> Pacote do aceite formal do MVP (plano por etapas, Etapa 13). Situação em 10/12/2026.
> Sem o Gate MVP aprovado, a V1 (Etapas 14 a 18) não começa.

## 1. Situação
- **Desenvolvimento do MVP concluído:** Etapas 1 a 13 integradas na `main` (última: PR #92).
- **Ainda não está em produção:** o D1 remoto tem só as migrations antigas, e o login corporativo depende do registro no Entra ID.
- **Faltam quatro passos, nesta ordem:**
  1. Workshop de validação.
  2. Aceite de risco do Cloudflare (AV-23).
  3. Registro do app no Entra ID pela TI.
  4. Deploy em produção com os testes de aceite.

## 2. Critérios do Gate (checklist)
| # | Critério | Evidência | Situação |
|---|---|---|---|
| G1 | Módulos do MVP entregues e validados por etapa | `05_plano_por_etapas.md`, PRs #77 a #92 | ✅ |
| G2 | Testes automatizados e CI verdes | GitHub Actions `verificar` na `main` | ✅ |
| G3 | Desempenho dentro da meta (p95 da consulta < 3 s; da pesquisa < 2 s) | `desempenho.md`. Com 50 mil ativos, o pior p95 foi 66 ms na consulta e 200 ms na pesquisa | ✅ local; falta medir via HTTP em produção (G9) |
| G4 | Revisão de segurança e privacidade sem achado Alto | `06_revisao_seguranca.md`, issue #43 fechada | ✅ |
| G5 | Manual do usuário | `manual_do_usuario.md` v1.0, issue #45 fechada | ✅ |
| G6 | Decisões do workshop registradas (AV-03, 04, 05, 06, 11, 19, 20, 21, 25, 26, 27 e riscos S-07 a S-12) | `04_pauta_workshop_validacao.md`, seção "Registro de decisões" | ⏳ workshop |
| G7 | Aceite de risco do Cloudflare assinado (AV-23) | `06_revisao_seguranca.md`, tabela de aceite | ⏳ assinaturas |
| G8 | App registrado no Entra ID, com acesso restrito a um grupo (S-07) | `entra_id.md`, seção 2 | ⏳ TI |
| G9 | Deploy em produção com testes de aceite (seção 4) | Este documento, seção 5 | ⏳ após G7 e G8 |
| G10 | Aceite formal da responsável pelo produto | Seção 6 | ⏳ |

## 3. Passos antes do deploy

### 3.1 Workshop (G6)
- Seguir `04_pauta_workshop_validacao.md`. A demonstração usa o login simulado, em ambiente local, com dados fictícios.
- Cada decisão que mudar o sistema vira issue com o rótulo `mvp`, para corrigir **antes** do deploy, ou `v1`, para depois do Gate. A decisão sobre o que fica antes ou depois é da responsável pelo produto.
- Os riscos S-07 a S-12 também são decididos no workshop. O S-07 já está atendido pelo registro proposto no Entra ID (G8).

### 3.2 Aceite do Cloudflare (G7)
- **Quem assina:** Segurança da Informação, Privacidade (DPO), TI e responsável pelo produto, na tabela de `06_revisao_seguranca.md`.
- **Ponto a decidir:** a conta atual é **individual e provisória**. Se o aceite exigir conta corporativa, migrar **antes** do deploy. Nesse caso:
  - Criar um D1 novo e trocar o `database_id`.
  - Atualizar a URL da API no `connect-src` de `web/public/_headers` e no `CORS_ORIGIN`.

### 3.3 Pedido à TI (G8)
Texto sugerido, para a responsável pelo produto enviar:

> Assunto: Registro de aplicativo no Entra ID — J. Mendes DataMap
>
> Olá. Para colocar em produção o J. Mendes DataMap (catálogo corporativo de informações), precisamos do registro de um
> aplicativo no Entra ID, conforme o passo a passo em `docs/entra_id.md` (seção 2) no repositório do projeto. Em resumo:
> - Aplicativo de locatário único (single tenant), plataforma SPA, sem segredo de cliente.
> - URIs de redirecionamento: `https://jmendes-datamap.pages.dev` e `http://localhost:5173`.
> - API exposta `api://<client-id>`, escopo `acesso`, tokens v2.
> - "Atribuição necessária" = Sim, com um grupo "DataMap - Usuários" (inicialmente, as pessoas do RH da área piloto).
>
> Precisamos de volta o **Client ID**, o **Tenant ID** e o **objectId** da pessoa que será a primeira administradora.
> Nenhum segredo é necessário. Obrigada.

## 4. Testes de aceite em produção (G9)
Com o deploy feito (seção 5), conferir com contas reais da área piloto:

| # | Teste | Esperado |
|---|---|---|
| A1 | `GET /api/v1/health` | `ok`, banco `ok` |
| A2 | Login com conta do grupo | Entra; a primeira pessoa (`ADMIN_INICIAL_OID`) vira Admin, as demais entram como Consulta |
| A3 | Login com conta **fora** do grupo | Bloqueado pelo Entra ID |
| A4 | Admin atribui Curador e Dono na área piloto | Perfis valem na hora; ficam na auditoria |
| A5 | Curador cadastra uma Informação **fictícia de teste**, submete; Dono aprova | Publicada, com histórico e revisão; depois inativar o item de teste |
| A6 | Consulta tenta editar | Recusado (403) |
| A7 | Cabeçalhos de segurança no site e na API | CSP, `frame-ancestors 'none'`, `no-store` na API |
| A8 | Modo simulado em produção | `GET /api/v1/simulado/usuarios` devolve 404 |
| A9 | Carga HTTP: `CARGA_URL=<api> CARGA_TOKEN=<token de teste> node scripts/carga/carga_http.mjs` | p95 dentro da meta (G3); o token não é salvo em arquivo nem no histórico |
| A10 | Disponibilidade nos primeiros 7 dias | ≥ 99,5% (painel do Cloudflare) |

## 5. Roteiro de deploy
Executar por quem tem acesso à conta Cloudflare aprovada, **só depois de G7 e G8**:

1. **Congelar:** nenhum merge na `main` durante o deploy. Anotar o commit implantado.
2. **Backup do D1 remoto:**
   ```powershell
   cd api; npx wrangler d1 export jmendes-datamap --remote --output=../backup-pre-gate.sql
   ```
   Guarde o arquivo fora do repositório, em local aprovado pela TI. Não commitar.
3. **Conferir as migrations pendentes:**
   ```powershell
   npx wrangler d1 migrations list jmendes-datamap --remote
   ```
   O esperado é a lista de 0005 a 0017.
4. **Aplicar as migrations:**
   ```powershell
   npx wrangler d1 migrations apply jmendes-datamap --remote
   ```
5. **Preencher no `api/wrangler.toml`** (não são segredos), via PR:
   - `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` e `ADMIN_INICIAL_OID`.
   - Para o S-12, se decidido, restringir o CORS à origem oficial.
6. **API:**
   ```powershell
   npx wrangler deploy
   ```
7. **Front:**
   - Fazer o build com `VITE_API_URL`, `VITE_ENTRA_CLIENT_ID` e `VITE_ENTRA_TENANT_ID`.
   - Publicar com `npx wrangler pages deploy ../web/dist --project-name=jmendes-datamap --branch=main`.
8. **Testes de aceite A1 a A9** (seção 4). Registrar o resultado no PR do deploy.
9. **Reversão, se algum teste crítico (A1 a A6, A8) falhar:**
   - Voltar o Worker com `npx wrangler rollback`.
   - Voltar o Pages ao deploy anterior pelo painel.
   - Se as migrations corromperem dados, restaurar o backup do passo 2 num D1 novo e apontar o `database_id` para ele.

## 6. Aceite formal
| Item | Responsável | Decisão | Data |
|---|---|---|---|
| Gate MVP aprovado; V1 pode começar | Responsável pelo produto (Kamila Silveira) | | |
| Ressalvas aceitas (issues `mvp` abertas, se houver) | Responsável pelo produto | | |

## 7. Depois do Gate
- **V1, na ordem do plano:**
  - Etapa 14: classificação e riscos (#32).
  - Etapa 15: recertificação e alertas (#35).
  - Etapa 16: Visão geral com exportação (#36).
  - Etapa 17: auditoria e backup (#37, #38).
  - Etapa 18: Mapa avançado (#31).
- **Recomendações técnicas fora do Gate (`06_revisao_seguranca.md`, seção 6):**
  - Atualizar as dependências de desenvolvimento (`wrangler` 3, `vite`, `vitest`).
  - Exigir PR com CI aprovado para mudar a `main`.
- **Issue #95 (`fflate` 0.8.4):** mantida como exceção à regra de supply chain; conferir em 14/12/2026 e fechar.
