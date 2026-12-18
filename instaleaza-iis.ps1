# Instaleaza interfata radarului in IIS, ca sa ruleze continuu (si inainte de logare), pe http://localhost:5178
#
# IIS porneste node prin "ASP.NET Core Module V2" (functioneaza cu orice program, nu doar .NET),
# il tine pornit, il reporneste daca se opreste si face o rulare a radarului la pornirea serverului.
#
# Ruleaza dintr-un PowerShell deschis ca ADMINISTRATOR, in folderul proiectului:
#   powershell -ExecutionPolicy Bypass -File instaleaza-iis.ps1
# Dezinstalare:
#   powershell -ExecutionPolicy Bypass -File instaleaza-iis.ps1 -Dezinstaleaza
param(
  [int]$Port = 5178,
  [switch]$Dezinstaleaza
)
$ErrorActionPreference = 'Continue'   # erorile importante sunt verificate explicit mai jos
function Stop-WithMessage($msg) { Write-Host $msg -ForegroundColor Red; exit 1 }

$SiteName = 'Radar apartamente'
$PoolName = 'RadarApartamente'
$root     = Split-Path -Parent $MyInvocation.MyCommand.Path
$siteDir  = Join-Path $root 'iis'
$logDir   = Join-Path $root 'rezultate\iis'
$appcmd   = "$env:windir\System32\inetsrv\appcmd.exe"

$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) { Stop-WithMessage 'Ruleaza scriptul dintr-un PowerShell deschis ca Administrator (click-dreapta > Run as administrator).' }
if (-not (Test-Path $appcmd)) { Stop-WithMessage 'IIS nu este instalat.' }

# appcmd: comanda care trebuie sa reuseasca / comanda care poate esua fara probleme (ex. "opreste" ceva deja oprit)
function Invoke-AppCmd { $out = & $appcmd @args 2>&1 | Out-String; if ($LASTEXITCODE -ne 0) { Stop-WithMessage "appcmd $($args -join ' ') a esuat: $out" } }
function Invoke-AppCmdQuiet { & $appcmd @args 2>&1 | Out-Null }
function Test-AppCmd($kind, $name) { & $appcmd list $kind $name 2>&1 | Out-Null; return $LASTEXITCODE -eq 0 }

# ---------- dezinstalare ----------
if ($Dezinstaleaza) {
  if (Test-AppCmd site $SiteName) { Invoke-AppCmd delete site $SiteName }
  if (Test-AppCmd apppool $PoolName) { Invoke-AppCmd delete apppool $PoolName }
  Write-Output "Am scos '$SiteName' din IIS. Datele din data\ au ramas neatinse."
  Write-Output "Daca vrei inapoi pornirea la logare: powershell -ExecutionPolicy Bypass -File programeaza.ps1"
  exit 0
}

# ---------- verificari ----------
if (-not (Test-Path "$env:ProgramFiles\IIS\Asp.Net Core Module\V2\aspnetcorev2.dll")) {
  Stop-WithMessage 'Lipseste "ASP.NET Core Module V2". Instaleaza "ASP.NET Core Hosting Bundle" de pe https://dotnet.microsoft.com/download/dotnet si ruleaza din nou.'
}
$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { Stop-WithMessage 'Nu gasesc node.exe in PATH.' }
Write-Output "node: $node"

# Application Initialization: porneste interfata odata cu IIS (la boot), fara sa astepte prima vizita
$appInit = Get-WindowsOptionalFeature -Online -FeatureName IIS-ApplicationInit
if ($appInit.State -ne 'Enabled') {
  Write-Output 'Activez functia IIS "Application Initialization"...'
  Enable-WindowsOptionalFeature -Online -FeatureName IIS-ApplicationInit -All -NoRestart | Out-Null
}

# ---------- web.config (generat, cu caile de pe acest calculator) ----------
New-Item -ItemType Directory -Force $siteDir, $logDir | Out-Null
$serverJs = Join-Path $root 'src\server.mjs'
$webConfig = @"
<?xml version="1.0" encoding="utf-8"?>
<!-- Generat de instaleaza-iis.ps1. Nu-l edita manual: ruleaza din nou scriptul. -->
<configuration>
  <system.webServer>
    <handlers>
      <add name="aspNetCore" path="*" verb="*" modules="AspNetCoreModuleV2" resourceType="Unspecified" />
    </handlers>
    <aspNetCore processPath="$node"
                arguments="&quot;$serverJs&quot; --run-on-start"
                hostingModel="OutOfProcess"
                startupTimeLimit="60"
                shutdownTimeLimit="20"
                rapidFailsPerMinute="5"
                stdoutLogEnabled="true"
                stdoutLogFile="$logDir\node">
      <environmentVariables>
        <environmentVariable name="NODE_ENV" value="production" />
      </environmentVariables>
    </aspNetCore>
    <applicationInitialization doAppInitAfterRestart="true">
      <add initializationPage="/" />
    </applicationInitialization>
    <httpErrors existingResponse="PassThrough" />
    <security>
      <requestFiltering removeServerHeader="true" />
    </security>
  </system.webServer>
</configuration>
"@
Set-Content -Path (Join-Path $siteDir 'web.config') -Value $webConfig -Encoding UTF8

# ---------- application pool: mereu pornit, fara reciclari ----------
if (Test-AppCmd apppool $PoolName) { Invoke-AppCmdQuiet stop apppool $PoolName } else { Invoke-AppCmd add apppool /name:$PoolName }
Invoke-AppCmd set apppool $PoolName /managedRuntimeVersion: /startMode:AlwaysRunning /autoStart:true `
  /processModel.idleTimeout:00:00:00 /recycling.periodicRestart.time:00:00:00 /processModel.loadUserProfile:true

# ---------- site: doar localhost, pe portul $Port ----------
if (Test-AppCmd site $SiteName) { Invoke-AppCmd delete site $SiteName }
Invoke-AppCmd add site /name:$SiteName /physicalPath:$siteDir "/bindings:http/*:${Port}:localhost,http/*:${Port}:127.0.0.1"
Invoke-AppCmd set app "$SiteName/" /applicationPool:$PoolName /preloadEnabled:true
Invoke-AppCmd set site $SiteName /serverAutoStart:true

# ---------- drepturi: contul IIS al aplicatiei poate citi proiectul si scrie in data\ si rezultate\ ----------
$identity = "IIS AppPool\$PoolName"
icacls $root /grant "${identity}:(OI)(CI)RX" /T /Q | Out-Null
foreach ($d in 'data', 'rezultate') {
  $p = Join-Path $root $d
  New-Item -ItemType Directory -Force $p | Out-Null
  icacls $p /grant "${identity}:(OI)(CI)M" /T /Q | Out-Null
}

# ---------- pornirea la logare din Task Scheduler nu mai e necesara (ar dubla rularea) ----------
if (Get-ScheduledTask -TaskName $SiteName -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $SiteName -ErrorAction SilentlyContinue
  Unregister-ScheduledTask -TaskName $SiteName -Confirm:$false
  Write-Output "Am sters programarea din Task Scheduler (IIS o inlocuieste)."
}
# o interfata pornita manual ar ocupa portul
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*src\server.mjs*' -or $_.CommandLine -like '*src/server.mjs*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Output "Am oprit interfata pornita manual (PID $($_.ProcessId))." }

# ---------- pornire si verificare ----------
Invoke-AppCmdQuiet start apppool $PoolName
Invoke-AppCmdQuiet start site $SiteName
Start-Sleep -Seconds 4
try {
  $r = Invoke-WebRequest "http://localhost:$Port/api/last-check" -UseBasicParsing -TimeoutSec 60
  Write-Output "Gata: interfata ruleaza in IIS pe http://localhost:$Port (raspuns $($r.StatusCode))."
  Write-Output "In ~10 secunde porneste o rulare a radarului (vezi rezultate\radar.log)."
} catch {
  Write-Warning "Site-ul e creat, dar nu raspunde inca: $($_.Exception.Message)"
  Write-Warning "Vezi jurnalele din $logDir si Event Viewer > Windows Logs > Application (sursa: IIS AspNetCore Module V2)."
}
