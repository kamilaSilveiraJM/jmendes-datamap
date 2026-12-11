# Sobe a API do DataMap só em 127.0.0.1:8787 (acesso externo passa pelo Caddy).
# A configuração desta instância fica em <DataMapHome>\api.vars (CHAVE=valor por linha: CORS_ORIGIN, AUTH_SENHA,
# ENTRA_TENANT_ID, ENTRA_CLIENT_ID, ADMIN_INICIAL_OID), fora do repositório. Cada linha vira um --var,
# que tem precedência sobre o api/.dev.vars de desenvolvimento. O login simulado é sempre desligado.
param([string]$DataMapHome = 'C:\DataMap')
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$logs = Join-Path $DataMapHome 'logs'
New-Item -ItemType Directory -Force $logs | Out-Null

$vars = @('AUTH_SIMULADO:0')
$arquivo = Join-Path $DataMapHome 'api.vars'
if (Test-Path $arquivo) {
  foreach ($linha in Get-Content $arquivo) {
    if ($linha -match '^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$' -and $Matches[1] -ne 'AUTH_SIMULADO') {
      $vars += "$($Matches[1]):$($Matches[2])"
    }
  }
}
$argVars = foreach ($v in $vars) { '--var'; $v }

Set-Location (Join-Path $repo 'api')
npx wrangler dev --ip 127.0.0.1 --port 8787 @argVars *>> (Join-Path $logs 'api.log')
