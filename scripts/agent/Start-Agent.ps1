param([string]$NodePath)
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Itech.VideoStudio\Agent'
$engine = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$node = if ($NodePath) { (Resolve-Path -LiteralPath $NodePath).Path } else { (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source }
$config = Get-Content -LiteralPath (Join-Path $root 'config.json') -Raw | ConvertFrom-Json
$env:IVS_OLLAMA_URL=$config.ollama
& $node (Join-Path $engine 'scripts\preflight.mjs') --agent
if ($LASTEXITCODE -ne 0) { throw 'Preflight failed. Run npm run preflight or npm run setup from the engine directory.' }
$key = ConvertTo-SecureString $config.protectedKey
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($key)
try {
 $env:IVS_API_ORIGIN=$config.origin; $env:IVS_WORKSPACE_ID=$config.workspace; $env:IVS_AGENT_ID=$config.agent; $env:IVS_OLLAMA_URL=$config.ollama
 $env:IVS_AGENT_KEY=[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
 [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $ptr=[IntPtr]::Zero
 & $node --experimental-strip-types (Join-Path $engine 'src\agent\worker.ts')
 $code=$LASTEXITCODE
} finally {
 if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
 Remove-Item Env:IVS_AGENT_KEY -ErrorAction SilentlyContinue; $key.Dispose()
}
exit $code
