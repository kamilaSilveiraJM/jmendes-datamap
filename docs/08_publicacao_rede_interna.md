# Publicação provisória na rede interna — `datamap.jmendes.com.br`

> Solução **provisória**: o DataMap roda numa estação de trabalho e fica acessível **só pela rede interna**.
> O ambiente definitivo segue o [Gate MVP](07_gate_mvp.md). Registrar a data prevista de migração com a TI.

## Arquitetura

```
Navegador (rede interna)
   │  https://datamap.jmendes.com.br  (DNS interno → IP desta máquina)
   ▼
Caddy :443  (certificado curinga *.jmendes.com.br; :80 só redireciona)
   ├── /api/*  → wrangler dev em 127.0.0.1:8787  (API + D1 local)
   └── demais  → web/dist  (front compilado, SPA)
```

Front e API ficam na mesma origem; a API não fica exposta na rede (escuta só em 127.0.0.1).
O Host original é repassado à API, então o login simulado (restrito a `localhost`) fica desligado.

Arquivos: [deploy/interno/](../deploy/interno/) — `Caddyfile`, `iniciar-api.ps1`, `iniciar-caddy.ps1`, `instalar-servicos.ps1`.

## 1. Pedido à TI

| Item | Detalhe |
|---|---|
| IP fixo | Reserva de DHCP (ou IP estático) para esta máquina — informar hostname e MAC (`Get-NetAdapter`) |
| DNS interno | Registro **A** `datamap.jmendes.com.br` → IP reservado, na zona interna (AD DNS). **Não** publicar no DNS externo |
| Certificado | Curinga corporativo `*.jmendes.com.br` (GlobalSign AlphaSSL, válido até 04/06/2027), entregue como `.pfx`. Registrar com a TI o uso da chave nesta estação e o responsável pela renovação |
| Entra ID | No registro do app, acrescentar a URI de redirecionamento (SPA) `https://datamap.jmendes.com.br` e informar `ENTRA_TENANT_ID`/`ENTRA_CLIENT_ID` |
| Ciência | Estação usada como servidor provisório; BitLocker ativo no disco |

Por ser um certificado público, os navegadores confiam nele sem instalar nada. O registro `datamap`
continua **só no DNS interno**. Atenção: a chave do curinga vale para todo `*.jmendes.com.br`; não copiá-la
para outros locais.

## 2. Preparar a máquina (uma vez)

1. Copiar o `.pfx` para `C:\DataMap\certs` e, como Administrador, converter para PEM. O script pede a senha
   uma vez, gera `datamap.crt` (servidor + cadeia) e `datamap.key`, confere o par, mostra nomes e validade e
   restringe a pasta a Administradores e SYSTEM:
   ```powershell
   .\deploy\interno\converter-pfx.ps1 -Pfx C:\DataMap\certs\jmendes2026.pfx
   ```
   No Prompt de Comando (cmd), usar `powershell -NoProfile -ExecutionPolicy Bypass -File <caminho do script>`.
   Conferir a cadeia: `findstr /c:"BEGIN CERTIFICATE" C:\DataMap\certs\datamap.crt` deve mostrar 2 linhas ou
   mais. Depois, guardar o `.pfx` onde a TI indicar e removê-lo da pasta e do OneDrive.
2. Baixar o Caddy **do site oficial** (caddyserver.com / GitHub `caddyserver/caddy`), conferir o checksum
   publicado e salvar como `C:\DataMap\caddy.exe`.
3. Criar `C:\DataMap\api.vars` (fora do repositório; o `api\.dev.vars` continua sendo o de desenvolvimento):
   ```
   CORS_ORIGIN=https://datamap.jmendes.com.br
   ENTRA_TENANT_ID=<da TI>
   ENTRA_CLIENT_ID=<da TI>
   ADMIN_INICIAL_OID=<oid do primeiro admin>
   ```
   O `iniciar-api.ps1` passa cada linha como `--var` (precedência sobre o `.dev.vars`) e força
   `AUTH_SIMULADO=0`. Enquanto `ENTRA_*` estiverem vazios, as rotas protegidas respondem 503.
4. Instalar dependências, aplicar migrações locais e compilar o front:
   ```powershell
   npm ci
   npm run db:migrate:local
   npm run build -w web
   ```
5. Em PowerShell **como Administrador**:
   ```powershell
   .\deploy\interno\instalar-servicos.ps1
   ```
   Registra as tarefas `DataMap-API` e `DataMap-Caddy` (iniciam com o Windows, conta SYSTEM, reinício
   automático), libera 80/443 só no perfil **Domínio** do firewall e desativa suspensão/hibernação na tomada.

## 3. Validar

De **outra** máquina da rede:

```powershell
Resolve-DnsName datamap.jmendes.com.br
```
```powershell
Invoke-WebRequest https://datamap.jmendes.com.br/api/v1/health -UseBasicParsing
```

Depois abrir `https://datamap.jmendes.com.br` no navegador: sem alerta de certificado, login pelo Entra ID
e uma tela que consulta a API. Logs em `C:\DataMap\logs` (`api.log`, `caddy-acesso.log`).

## 4. Operação

- **Atualizar versão**: `git pull`, `npm ci`, `npm run db:migrate:local`, `npm run build -w web`, depois
  `Stop-ScheduledTask DataMap-API; Start-ScheduledTask DataMap-API` (como Administrador).
- **Backup**: copiar diariamente `api\.wrangler\state` (banco D1 local) para local autorizado pela TI.
- **Renovação do certificado** (vence em 04/06/2027): rodar o `converter-pfx.ps1` com o novo `.pfx` e reiniciar `DataMap-Caddy`.
- **Desligar**: `Disable-ScheduledTask DataMap-API, DataMap-Caddy` e parar as tarefas.

## Riscos e mitigação

| Risco | Mitigação |
|---|---|
| Máquina desligada/reiniciada/fora da rede → sistema indisponível | Tarefas sobem com o Windows; combinar janela de atualizações; não usar notebook que sai da rede |
| Dados (LGPD) em disco de estação | BitLocker, backup diário, acesso restrito ao perfil do Windows |
| `wrangler dev` é modo de desenvolvimento | Aceito como provisório; migrar ao ambiente definitivo após o Gate MVP |
| Certificado expirado | Registrar a data de validade e responsável pela renovação |
