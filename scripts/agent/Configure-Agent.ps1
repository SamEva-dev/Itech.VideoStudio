# Windows PowerShell 5.1+, run as the intended non-elevated Windows user.
$ErrorActionPreference = 'Stop'
$root = Join-Path $env:LOCALAPPDATA 'Itech.VideoStudio\Agent'
$origin = Read-Host 'API origin (https://host:port)'
$workspace = Read-Host 'Workspace GUID'
$agent = Read-Host 'Agent GUID'
$ollama = Read-Host 'Ollama URL (blank for default)'
if (!$ollama) { $ollama = 'http://127.0.0.1:11434' }
$uri = [Uri]$origin
if (!$uri.IsAbsoluteUri -or $uri.UserInfo -or $uri.AbsolutePath -ne '/' -or $uri.Query -or $uri.Fragment -or !($uri.Scheme -eq 'https' -or ($uri.Scheme -eq 'http' -and $uri.IsLoopback))) { throw 'Invalid API origin' }
$local = [Uri]$ollama
if (!$local.IsAbsoluteUri -or $local.Scheme -ne 'http' -or $local.Host -notin @('localhost','127.0.0.1','[::1]') -or $local.UserInfo -or $local.AbsolutePath -ne '/' -or $local.Query -or $local.Fragment) { throw 'Invalid Ollama URL' }
$guidPattern = '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
if ($workspace -notmatch $guidPattern -or $agent -notmatch $guidPattern) { throw 'Invalid GUID' }
$key = Read-Host 'Agent key' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($key)
try { if ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) -notmatch '^[0-9a-fA-F]{64}$') { throw 'Invalid agent key' } }
finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
New-Item -ItemType Directory -Force -Path $root | Out-Null
$config = @{origin=$uri.AbsoluteUri;workspace=$workspace;agent=$agent;ollama=$local.AbsoluteUri;protectedKey=($key | ConvertFrom-SecureString)} | ConvertTo-Json
$temp = Join-Path $root ('config-' + [Guid]::NewGuid().ToString() + '.tmp')
try { Set-Content -LiteralPath $temp -Value $config -Encoding UTF8; Move-Item -LiteralPath $temp -Destination (Join-Path $root 'config.json') -Force }
finally { if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }; $key.Dispose() }
Write-Host 'Configuration saved (Windows DPAPI, current user).'
