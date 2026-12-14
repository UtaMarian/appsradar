# Porneste radarul automat cand intri in Windows, prin Task Scheduler.
#
# La fiecare logare (cu o intarziere ca sa apuce sa se conecteze internetul):
#   - porneste interfata web in fundal, fara fereastra (http://localhost:5178)
#   - face o rulare a radarului; emailul pleaca doar daca e ceva nou
# In rest, radarul ruleaza doar cand apesi "Ruleaza acum" in interfata.
#
# Folosire:   powershell -ExecutionPolicy Bypass -File programeaza.ps1 [-Intarziere 2]
# Stergere:   powershell -ExecutionPolicy Bypass -File programeaza.ps1 -Sterge
param(
  [int]$Intarziere = 2,   # minute dupa logare
  [switch]$Sterge
)

$TaskName = "Radar apartamente"

if ($Sterge) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false
  Write-Output "Am sters programarea '$TaskName'. (Daca interfata ruleaza acum, se opreste la urmatoarea repornire.)"
  exit 0
}

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$node = (Get-Command node -ErrorAction Stop).Source

# powershell ascuns doar porneste node; asa nu ramane nicio fereastra de consola deschisa
$cmd = "& '$node' 'src\server.mjs' --run-on-start"
$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command `"$cmd`"" -WorkingDirectory $root

$trigger = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$trigger.Delay = "PT$($Intarziere)M"

# fara limita de timp (interfata ramane pornita); reporneste daca se opreste neasteptat
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -MultipleInstances IgnoreNew -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited

Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal `
  -Description "Porneste interfata radarului de apartamente la logare si face o rulare; restul doar din butonul Ruleaza acum" -Force | Out-Null

Write-Output "Programat: '$TaskName' porneste la logare (dupa $Intarziere min): interfata pe http://localhost:5178 + o rulare."
Write-Output "Ca sa-l pornesti acum fara repornire:  Start-ScheduledTask -TaskName '$TaskName'"
