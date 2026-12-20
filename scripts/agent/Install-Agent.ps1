param([switch]$RemoteReview,[switch]$AllowAutomaticNavigation,[switch]$AllowDemoInput)
$ErrorActionPreference = 'Stop'
if (($AllowAutomaticNavigation -or $AllowDemoInput) -and !$RemoteReview) { throw 'Specify -RemoteReview for background capture.' }
if ($AllowDemoInput -and !$AllowAutomaticNavigation) { throw '-AllowDemoInput requires -AllowAutomaticNavigation.' }
$node = (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source
& $node -e "if(Number(process.versions.node.split('.')[0])<22 || (Number(process.versions.node.split('.')[0])===22 && Number(process.versions.node.split('.')[1])<16))process.exit(1)"
if ($LASTEXITCODE -ne 0) { throw 'Node 22.16+ required' }
$launcher = (Resolve-Path (Join-Path $PSScriptRoot 'Start-Agent.ps1')).Path
if ($launcher.Contains('"') -or $node.Contains('"')) { throw 'Invalid launcher path' }
$root=Join-Path $env:LOCALAPPDATA 'Itech.VideoStudio\Agent'
if (!(Test-Path -LiteralPath (Join-Path $root 'config.json'))) { throw 'Run Configure-Agent.ps1 first' }
$user=[System.Security.Principal.WindowsIdentity]::GetCurrent().Name
$taskName='Itech.VideoStudio.Agent.' + [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$arguments='-NoProfile -NonInteractive -File "'+$launcher+'" -NodePath "'+$node+'"'
if ($RemoteReview) { $arguments='-WindowStyle Hidden '+$arguments+' -RemoteReview -Background' }
if ($AllowAutomaticNavigation) { $arguments+=' -AllowAutomaticNavigation' }
if ($AllowDemoInput) { $arguments+=' -AllowDemoInput' }
$action=New-ScheduledTaskAction -Execute (Join-Path $PSHOME 'powershell.exe') -Argument $arguments
$trigger=New-ScheduledTaskTrigger -AtLogOn -User $user
$principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
Start-ScheduledTask -TaskName $taskName
Write-Host 'Agent scheduled at user logon. Check Task Scheduler and VideoStudio heartbeat.'
