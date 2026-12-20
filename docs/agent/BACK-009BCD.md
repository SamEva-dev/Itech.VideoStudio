# BACK-009B/C/D — Windows agent (incremental patch)

Requires BACK-009A and earlier CONSOL patches. Merge the two project folders without deleting existing sources. No database migration or AuthGate change. API must be rebuilt before the new agent sends GPU metadata. Old clients remain compatible.

## Windows prerequisites
- Windows PowerShell 5.1, Node >=22.16 (installed separately), npm ci in the engine root; existing FFmpeg, Ollama and NVIDIA driver utilities as applicable.
- Keep the engine in a stable local directory owned by the intended Windows user. Use a trusted distribution and inspect scripts before running. Do not turn off certificate validation or organizational script policies.
- Use the existing Agents page to create a dedicated agent and obtain the workspace ID, agent ID and one-time key. The key must be revoked server-side if lost or compromised.

From the engine root, under the intended Windows account (not another administrator account):

```powershell
npm ci
npm test
Get-ExecutionPolicy -List
# Only after inspecting the trusted scripts and confirming group policy permits:
Unblock-File -LiteralPath .\scripts\agent\Configure-Agent.ps1
Unblock-File -LiteralPath .\scripts\agent\Start-Agent.ps1
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\agent\Configure-Agent.ps1
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\agent\Start-Agent.ps1
```

RemoteSigned applies to the child process only. If MachinePolicy or UserPolicy requires signed scripts, a trusted signature or administrator intervention is necessary. Do not use global Bypass. Unblock-File only removes the downloaded-file marker from the specified, reviewed script. If the agent is already configured, skip Configure-Agent.ps1.

Verify heartbeat in UI, then Ctrl+C. To register and start the scheduled task, ensure your Windows execution policy also permits the launcher when it is started by Task Scheduler:

```powershell
.\scripts\agent\Install-Agent.ps1
```

It runs under the interactive user with limited privileges at logon. This is not a Windows Service; it does not run before logon. Task Scheduler may require local policy permission. No auto-restart on fatal exit (revocation should stop it); worker retries transient network errors. Do not launch manually while the task is active. The task is single-instance, but manual launches are not locked. Stop the task before reconfiguring or moving the engine. Use Task Scheduler to check status. No persistent log collection is included yet.

```powershell
.\scripts\agent\Uninstall-Agent.ps1
# Or additionally delete local configuration:
.\scripts\agent\Uninstall-Agent.ps1 -RemoveConfiguration
```

Revoke the identity in the SaaS separately. Uninstall does not uninstall Node, Ollama, models, or engine files.

## Security and diagnostic semantics
Configuration is in `%LOCALAPPDATA%\Itech.VideoStudio\Agent\config.json`. Only the key is encrypted with Windows PowerShell SecureString/DPAPI (current Windows account and machine). It is decrypted in memory and passed in the child process environment, not command line. Same-user malware or an administrator can still access it. Keep the configuration and executable directory private; do not copy this configuration to another PC or Windows account. The origin and IDs are non-secret but their integrity relies on the user's Windows file permissions. No custom ACL hardening or signed installer is included. HTTPS is required outside loopback and TLS validation stays enabled.

GPU query uses NVIDIA nvidia-smi with a bounded timeout. Null means unknown/unavailable, not zero GPUs. AMD and Intel enumeration are not implemented. Hardware is self-reported and must not be used as trusted authorization or billing evidence. Playwright/Kokoro package checks remain presence-only. GPU metadata is visible in the existing raw capability details; no new UI is included. API validates up to eight NVIDIA GPUs, names and positive bounded memory. JSON storage is unchanged.

## Validation
Node test suite: 314 passed, 0 failed on Linux Node 22.16. GPU parser tests use sample outputs, not physical hardware. Windows PowerShell, DPAPI, scheduled-task lifecycle, real GPU, and .NET compilation/tests have not been executed in this environment. Validate these locally before marking the lot accepted. A graphical signed installer, dependency bundling, persistent logs, full engine smoke tests and job execution remain open.
