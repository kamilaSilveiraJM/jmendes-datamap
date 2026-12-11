# Converte o certificado .pfx (curinga *.jmendes.com.br) nos arquivos PEM que o Caddy usa:
#   datamap.crt (certificado do servidor + cadeia) e datamap.key (chave privada).
# A senha é pedida uma única vez, fica só na memória deste processo e é apagada ao final.
# Executar em PowerShell como Administrador.
param(
  [string]$Pfx = 'C:\DataMap\certs\jmendes2026.pfx',
  [string]$Destino = 'C:\DataMap\certs'
)
$ErrorActionPreference = 'Stop'
$openssl = 'C:\Program Files\Git\usr\bin\openssl.exe'
if (-not (Test-Path $openssl)) { throw "OpenSSL não encontrado em $openssl" }
if (-not (Test-Path $Pfx)) { throw "Arquivo .pfx não encontrado: $Pfx" }

$crt = Join-Path $Destino 'datamap.crt'
$key = Join-Path $Destino 'datamap.key'
$tmpCadeia = Join-Path $Destino 'cadeia.tmp'

$senha = Read-Host -AsSecureString 'Senha do arquivo .pfx'
$env:PFX_PASS = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
  [Runtime.InteropServices.Marshal]::SecureStringToBSTR($senha))

function Invoke-Pkcs12([string[]]$Opcoes) {
  # Tenta o formato atual e, se falhar, o legado (pfx antigo com RC2/3DES).
  foreach ($legado in @($false, $true)) {
    $arg = @('pkcs12') + $(if ($legado) { @('-legacy') } else { @() }) + @('-in', $Pfx, '-passin', 'env:PFX_PASS') + $Opcoes
    & $openssl @arg 2>$null
    if ($LASTEXITCODE -eq 0) { return }
  }
  throw 'Falha ao ler o .pfx: senha incorreta ou arquivo inválido.'
}

try {
  Invoke-Pkcs12 @('-clcerts', '-nokeys', '-out', $crt)
  Invoke-Pkcs12 @('-cacerts', '-nokeys', '-out', $tmpCadeia)
  Invoke-Pkcs12 @('-nocerts', '-nodes', '-out', $key)

  # Certificado do servidor primeiro, cadeia depois (ordem exigida pelo Caddy).
  if ((Get-Item $tmpCadeia).Length -gt 0) {
    Add-Content -Path $crt -Value (Get-Content -Raw $tmpCadeia) -Encoding ascii
  }
}
finally {
  Remove-Item Env:PFX_PASS -ErrorAction SilentlyContinue
  $senha.Dispose()
  Remove-Item $tmpCadeia -ErrorAction SilentlyContinue
}

# Conferências: par chave/certificado, nomes cobertos e validade.
$pubCrt = (& $openssl x509 -in $crt -noout -pubkey) -join "`n"
$pubKey = (& $openssl pkey -in $key -pubout) -join "`n"
if ($pubCrt -ne $pubKey) { throw 'A chave privada não corresponde ao certificado.' }
Write-Host 'OK: chave corresponde ao certificado.'
& $openssl x509 -in $crt -noout -subject -issuer -dates -ext subjectAltName

# Restringe a pasta a Administradores e SYSTEM (SIDs, independentes do idioma do Windows).
icacls $Destino /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' | Out-Null
Write-Host "Acesso a $Destino restrito a Administradores e SYSTEM."
Write-Host 'Próximo passo: guardar o .pfx onde a TI indicar e removê-lo desta pasta e do OneDrive.'
