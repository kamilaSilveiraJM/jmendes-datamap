# J. Mendes DataMap

Plataforma corporativa de governança e descoberta de informações: indicadores, dados, sistemas, integrações, planilhas, dashboards, responsáveis e áreas — com o **Mapa Corporativo de Informações**.

- Contexto, análise e arquitetura: [`docs/00_START.md`](docs/00_START.md)
- Regras de contribuição: [`CONTRIBUTING.md`](CONTRIBUTING.md)

**Stack (inicial):** Cloudflare (Pages + Workers + D1), React + TypeScript. Auth: Microsoft Entra ID.
**Catálogo guarda apenas metadados — nunca dados pessoais ou conteúdo operacional.**

## Desenvolvimento local

Pré-requisitos: Node 20+ e conta Cloudflare (a conta da J. Mendes).

```bash
npm install                     # gera package-lock.json (commitar na primeira execução)
npm run typecheck && npm test
npx wrangler login              # uma vez
npx wrangler d1 create jmendes-datamap   # copiar o database_id para api/wrangler.toml
npm run db:migrate:local        # aplica db/migrations no D1 local
npm run dev:api                 # http://localhost:8787/api/v1/health
npm run dev:web                 # http://localhost:5173
```

`npm run db:check` valida as migrations em SQLite sem Cloudflare.

### Login simulado (enquanto o Entra ID não está registrado)

Para ver e testar as telas sem o login corporativo:

```bash
npm run dev:simulado:preparar   # cria api/.dev.vars (AUTH_SIMULADO=1) e semeia o D1 LOCAL
npm run dev:api
npm run dev:web                 # no topo, "Entrar como…" lista os usuários fictícios
```

- Usuários fictícios, um por perfil (Admin, Curador, Dono, Entrevistador, Segurança e Privacidade, Consulta), e catálogo
  fictício de 200 ativos. O Curador e o Dono fictícios respondem pelos itens `ci0`–`ci4` e `cd0`–`cd4`, em rascunho,
  para testar o fluxo de aprovação.
- Travas: só funciona com `AUTH_SIMULADO=1` (apenas no `.dev.vars`, fora do Git e do deploy) **e** com a requisição
  chegando em `localhost`/`127.0.0.1`; fora disso a API responde 503 `autenticacao_simulada_bloqueada`. No build de
  produção do front o seletor não existe (`import.meta.env.DEV`). Só aceita pessoas `simulado-*` já semeadas.
- Para voltar ao Entra ID local, apague `AUTH_SIMULADO` do `api/.dev.vars`. Para zerar o banco local, apague `api/.wrangler/state`.

### Login por senha (modo atual da rede interna)

Com `AUTH_SENHA=1` a API usa login próprio por e-mail e senha, e o site mostra a tela "Entrar". Primeiro Admin:
`node scripts/senha/definir_senha.mts --email <e-mail> --nome "<Nome>" --admin` (senha provisória exibida uma vez).
Detalhes e regras em [docs/08_publicacao_rede_interna.md](docs/08_publicacao_rede_interna.md#login-por-senha).

## Deploy (Cloudflare)
- API (Worker): `cd api && npx wrangler deploy` → https://jmendes-datamap-api.kamila-silveira.workers.dev
- Migrations no D1 remoto: `cd api && npx wrangler d1 migrations apply jmendes-datamap --remote`
- Front (Pages): `VITE_API_URL=<url do Worker> npm run build -w web`, depois `cd api && npx wrangler pages deploy ../web/dist --project-name=jmendes-datamap --branch=main` → https://jmendes-datamap.pages.dev
- **Atenção — `web/dist` serve os dois ambientes.** O build para a Cloudflare usa `VITE_API_URL` e fica gravado em `web/dist`, que é a mesma pasta publicada pela rede interna (Caddy). Depois de publicar no Pages, recompile **sem** essa variável antes de atualizar a rede interna (`npm run build -w web`); caso contrário o site interno passa a chamar a API da Cloudflare e mostra "Login ainda não configurado".
- CORS: a API só libera a origem definida em `CORS_ORIGIN` (`api/wrangler.toml`) e os previews `*.jmendes-datamap.pages.dev`.
- Conta Cloudflare provisória até a aprovação da AV-23.
