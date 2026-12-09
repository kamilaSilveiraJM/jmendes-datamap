# Autenticação: Microsoft Entra ID (Issue #10)

## 1. Como funciona

1. O front (React + MSAL) faz login no Entra ID por **OIDC com PKCE** (sem segredo no navegador) e pede um access token com o escopo `api://<client-id>/acesso`.
2. A API (Worker) valida o token a cada chamada: assinatura (chaves públicas do Entra), emissor (`https://login.microsoftonline.com/<tenant>/v2.0`), audiência (`<client-id>` ou `api://<client-id>`), tenant (`tid`), validade e escopo `acesso`. Tokens de aplicação (sem usuário) são recusados.
3. **Primeiro acesso:** a pessoa é cadastrada automaticamente em `pessoa` com o mínimo necessário (nome, e-mail e `oid` do Entra) e recebe o perfil **Consulta** (só leitura). O cadastro é registrado em `auditoria`. Se o Admin já tiver pré-cadastrado a pessoa pelo e-mail, o `oid` é vinculado a esse cadastro.
4. **Perfis** vêm da tabela `pessoa_perfil` no D1 (ADR 007, revisada). Um perfil pode valer para todas as áreas (`area_id` nulo) ou só para uma área. **Admin** acessa tudo. Pessoa inativa recebe 403.
5. **Primeiro Admin:** a variável `ADMIN_INICIAL_OID` (no `api/wrangler.toml`) indica o `oid` de quem recebe Admin no primeiro acesso. Depois disso, os perfis são administrados no próprio sistema (#12).
6. **Administração (#12, só Admin):** em `/api/v1/admin` e na tela Administração. O Admin pode:
   - manter áreas e gerências (hierarquia Gerência → Área, AV-13);
   - pré-cadastrar pessoas pelo e-mail corporativo (o `oid` é vinculado no primeiro login);
   - alterar nome, cargo, área e situação;
   - atribuir ou remover perfis, globais ou por área.
   - manter as listas controladas (#13): incluir itens, mudar rótulo e ordem, inativar. Itens não são apagados nem têm o código alterado, e toda lista mantém pelo menos um item ativo;
   - alterar os parâmetros conhecidos (#13, ADR 014): nome do produto, dias dos alertas de recertificação e exigência de LGPD na submissão.

   Os itens ativos das listas ficam disponíveis para qualquer usuário autenticado em `GET /api/v1/listas`.

   Nada é apagado: áreas e pessoas são inativadas. Toda alteração grava `auditoria` com antes e depois. Ninguém remove o próprio Admin nem inativa a si mesmo, então sempre resta um Admin ativo.
7. **Sincronização completa com o Entra ID (Microsoft Graph)** não faz parte do MVP: exigiria permissão `User.Read.All` e um segredo de aplicação. No MVP a pessoa é criada no primeiro login ou pelo pré-cadastro.

Rotas: `GET /api/v1/health` é pública. Todas as demais em `/api/v1/*` exigem token; perfis por rota com `exigirPerfil([...])`.

## 2. Registro do app no Entra ID (para a TI)

No portal do Entra ID (**Registros de aplicativo → Novo registro**):

| Item | Valor |
|---|---|
| Nome | `J. Mendes DataMap` |
| Tipos de conta | Somente contas deste diretório organizacional (single tenant) |
| Plataforma | **Aplicativo de página única (SPA)** |
| URIs de redirecionamento | `https://jmendes-datamap.pages.dev` e `http://localhost:5173` (desenvolvimento) |
| Expor uma API | URI do ID do aplicativo `api://<client-id>`; escopo **`acesso`**, "Administradores e usuários", descrição "Acessar o DataMap" |
| Permissões de API | O próprio escopo `acesso` (conceder consentimento do administrador) |
| Token | Versão do access token **v2** (manifesto: `"requestedAccessTokenVersion": 2`) |
| Segredos/certificados | **Nenhum** (o fluxo SPA com PKCE não usa segredo) |
| Atribuição de usuários (**recomendado**, #43) | "Atribuição necessária" = **Sim**, com um grupo do DataMap. Sem isso, qualquer conta do diretório, inclusive convidados (B2B), entra como Consulta e lê o catálogo inteiro |

A TI devolve ao time: **Tenant ID** e **Client ID** (não são segredos) e o **objectId** da pessoa que será o primeiro Admin.

## 3. Ativar depois do registro

1. `api/wrangler.toml`: preencher `ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID` e `ADMIN_INICIAL_OID`; publicar com `cd api && npx wrangler deploy`.
2. Front: build com `VITE_ENTRA_TENANT_ID`, `VITE_ENTRA_CLIENT_ID` e `VITE_API_URL`; publicar no Pages (ver README).
3. Entrar com a conta do primeiro Admin e conferir os perfis exibidos na página inicial.

Enquanto o registro não existir, o site mostra "Login corporativo ainda não configurado" e as rotas protegidas respondem **503**.

## 4. Segurança e LGPD

- Sem senhas locais e sem segredos no repositório; o token fica em `sessionStorage` (some ao fechar a aba).
- Dados pessoais guardados: só nome, e-mail corporativo e `oid` (finalidade: identificar o responsável por ativos e auditar ações).
- Menor privilégio: o primeiro acesso recebe só **Consulta**.
- Pendente na revisão pré-produção (#43): rotação de sessão, logs de acesso negado e revisão periódica de perfis.
