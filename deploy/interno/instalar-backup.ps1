# Registra a tarefa DataMap-Backup: cópia diária do banco local às 02:00 (conta SYSTEM). Executar como Administrador.
# O destino padrão fica no mesmo disco; para proteger de falha do disco, aponte -Destino para um local autorizado pela TI.
param(
  [string]$DataMapHome = 'C:\DataMap',
  [string]$Destino = (Join-Path $DataMapHome 'backup\diario'),
  [int]$Dias = 14,
  [string]$Horario = '02:00'
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$estado = Join-Path $repo 'api\.wrangler\state'
$node = (Get-Command node).Source
if (-not (Test-Path $estado)) { throw "Pasta do banco não encontrada: $estado" }
New-Item -ItemType Directory -Force $Destino, (Join-Path $DataMapHome 'logs') | Out-Null
$log = Join-Path $DataMapHome 'logs\backup.log'

$comando = "& '$node' '$PSScriptRoot\backup-diario.mjs' '$estado' '$Destino' $Dias *>> '$log'"
$acao = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -Command `"$comando`""
$gatilho = New-ScheduledTaskTrigger -Daily -At $Horario
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
$opcoes = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Hours 1)
Register-ScheduledTask -TaskName 'DataMap-Backup' -Action $acao -Trigger $gatilho -Principal $principal -Settings $opcoes -Force | Out-Null
Start-ScheduledTask -TaskName 'DataMap-Backup'
Write-Host "Tarefa DataMap-Backup registrada (diária às $Horario, guarda $Dias dias). Cópias em $Destino; log em $log"
