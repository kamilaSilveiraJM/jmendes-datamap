# Registra API e Caddy como tarefas agendadas que sobem com o Windows (conta SYSTEM)
# e libera as portas 80/443 só no perfil de Domínio. Executar em PowerShell como Administrador.
# Pré-requisitos: caddy.exe em $DataMapHome, certificado em $DataMapHome\certs, web compilado.
param(
  [string]$DataMapHome = 'C:\DataMap'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$webDist = Join-Path $repo 'web\dist'
$caddy = Join-Path $DataMapHome 'caddy.exe'

foreach ($p in @($caddy, (Join-Path $DataMapHome 'certs\datamap.crt'), (Join-Path $DataMapHome 'certs\datamap.key'), (Join-Path $webDist 'index.html'))) {
  if (-not (Test-Path $p)) { throw "Pré-requisito ausente: $p" }
}
New-Item -ItemType Directory -Force (Join-Path $DataMapHome 'logs') | Out-Null

$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$gatilho = New-ScheduledTaskTrigger -AtStartup
$opcoes = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable

$acaoApi = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\iniciar-api.ps1`" -DataMapHome `"$DataMapHome`""
$acaoCaddy = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSScriptRoot\iniciar-caddy.ps1`" -DataMapHome `"$DataMapHome`""

Register-ScheduledTask -TaskName 'DataMap-API' -Action $acaoApi -Trigger $gatilho -Principal $principal -Settings $opcoes -Force | Out-Null
Register-ScheduledTask -TaskName 'DataMap-Caddy' -Action $acaoCaddy -Trigger $gatilho -Principal $principal -Settings $opcoes -Force | Out-Null

foreach ($regra in @(@{Nome = 'DataMap HTTPS'; Porta = 443 }, @{Nome = 'DataMap HTTP (redireciona)'; Porta = 80 })) {
  if (-not (Get-NetFirewallRule -DisplayName $regra.Nome -ErrorAction SilentlyContinue)) {
    New-NetFirewallRule -DisplayName $regra.Nome -Direction Inbound -Protocol TCP -LocalPort $regra.Porta -Action Allow -Profile Domain | Out-Null
  }
}

# Evita suspensão/hibernação na tomada
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

Start-ScheduledTask -TaskName 'DataMap-API'
Start-ScheduledTask -TaskName 'DataMap-Caddy'
Write-Host 'Tarefas DataMap-API e DataMap-Caddy registradas e iniciadas. Logs em' (Join-Path $DataMapHome 'logs')
