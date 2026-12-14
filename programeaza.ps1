# Programeaza radarul sa ruleze zilnic (implicit la 08:00) prin Task Scheduler din Windows.
# Folosire:   powershell -ExecutionPolicy Bypass -File programeaza.ps1 [-Ora 08:00]
# Stergere:   powershell -ExecutionPolicy Bypass -File programeaza.ps1 -Sterge
param(
  [string]$Ora = "08:00",
  [switch]$Sterge
)

$TaskName = "Radar apartamente"

if ($Sterge) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Output "Am sters programarea '$TaskName'."
  exit 0
}

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = (Get-Command node -ErrorAction Stop).Source

$action   = New-ScheduledTaskAction -Execute $node -Argument "src\radar.mjs --open" -WorkingDirectory $root
$trigger  = New-ScheduledTaskTrigger -Daily -At $Ora
# StartWhenAvailable: daca PC-ul era oprit la ora programata, ruleaza imediat ce porneste
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
  -Description "Cauta zilnic apartamente noi (Storia, OLX, Imoradar24) dupa config.json" -Force | Out-Null

Write-Output "Programat: '$TaskName' zilnic la $Ora (folder: $root)."
