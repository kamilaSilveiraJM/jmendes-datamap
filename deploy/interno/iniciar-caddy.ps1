# Sobe o Caddy (HTTPS 443 + redirecionamento 80) com o Caddyfile desta pasta.
param([string]$DataMapHome = 'C:\DataMap')
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$env:DATAMAP_HOME = $DataMapHome -replace '\\', '/'
$env:DATAMAP_WEB_DIST = (Join-Path $repo 'web\dist') -replace '\\', '/'
New-Item -ItemType Directory -Force (Join-Path $DataMapHome 'logs') | Out-Null

& (Join-Path $DataMapHome 'caddy.exe') run --config (Join-Path $PSScriptRoot 'Caddyfile') --adapter caddyfile
