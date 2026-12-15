param([switch]$RemoveConfiguration)
$ErrorActionPreference='Stop'
$name='Itech.VideoStudio.Agent.'+[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
if (Get-ScheduledTask -TaskName $name -ErrorAction SilentlyContinue) { Stop-ScheduledTask -TaskName $name; Unregister-ScheduledTask -TaskName $name -Confirm:$false }
if ($RemoveConfiguration) { Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'Itech.VideoStudio\Agent\config.json') -Force -ErrorAction SilentlyContinue }
Write-Host 'Task removed. Revoke the agent in VideoStudio separately.'
