# Sobe a API do DataMap só em 127.0.0.1:8787 (acesso externo passa pelo Caddy).
# Configuração do ambiente (ENTRA_*, ADMIN_INICIAL_OID, CORS_ORIGIN) fica em api/.dev.vars,
# que não é versionado. Ver docs/08_publicacao_rede_interna.md.
param([string]$DataMapHome = 'C:\DataMap')
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$logs = Join-Path $DataMapHome 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

Set-Location (Join-Path $repo 'api')
npx wrangler dev --ip 127.0.0.1 --port 8787 *>> (Join-Path $logs 'api.log')
