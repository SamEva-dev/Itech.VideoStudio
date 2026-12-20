@echo off
setlocal
rem Run only after verifying the provenance and contents of the scripts.
call "%~dp0Unblock-Agent.cmd"
if errorlevel 1 exit /b %errorlevel%
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0Start-Agent.ps1" %*
exit /b %errorlevel%
