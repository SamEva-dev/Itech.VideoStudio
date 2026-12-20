@echo off
setlocal
rem Run only after verifying the provenance and contents of Start-Agent.ps1.
set "IVS_AGENT_START_SCRIPT=%~dp0Start-Agent.ps1"
if not exist "%IVS_AGENT_START_SCRIPT%" (
    echo ERROR: Start-Agent.ps1 not found. >&2
    exit /b 1
)
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$ErrorActionPreference = 'Stop'; Unblock-File -LiteralPath $env:IVS_AGENT_START_SCRIPT"
if errorlevel 1 exit /b %errorlevel%
echo Start-Agent.ps1 unblocked.
exit /b 0
