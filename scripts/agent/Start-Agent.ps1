<#
.SYNOPSIS
    Demarre l'agent local Itech VideoStudio et ses capacites autorisees.
.DESCRIPTION
    Par defaut, utilise la configuration geree par l'API. Les options de capacites
    ne remplacent ni les autorisations du serveur, ni les confirmations de session.
    -All (alias -a) active toutes les capacites interactives compatibles.
    Les modes Background et LegacyEnvironment ne sont pas inclus dans -All.
    Help fonctionne sans configuration, Node.js ni cle d'agent.
.PARAMETER Help
    Affiche cette aide et termine. Alias : -h. Egalement Get-Help .\scripts\agent\Start-Agent.ps1 -Full.
.PARAMETER All
    Alias -a. Active RemoteReview, AllowAutomaticNavigation, AllowDemoInput,
    ManualRecorder, ManualRecorderControl, ManualRecorderAdvanced, ManualRecorderContexts,
    FunctionalContexts, VisualTargets, LiveTakeover et LiveTakeoverAdvanced.
    Incompatible avec Background. Ne change pas les autorisations du serveur.
.PARAMETER DemoAuthProfile
    Profil JSON local termine, exporte depuis le scenario valide en Local/Staging.
    Demande les valeurs de demonstration sans echo. Aucun secret dans le fichier.
    Necessite -All (ou RemoteReview, AllowAutomaticNavigation et AllowDemoInput).
.PARAMETER NodePath
    Chemin facultatif de node.exe. Par defaut, recherche Node.js dans PATH (22.16+).
.PARAMETER LegacyEnvironment
    Mode historique : utilise les variables d'environnement locales au lieu de
    la configuration geree (a reserver aux installations anciennes).
.PARAMETER RemoteReview
    Active les confirmations et la revue des captures masquees dans VideoStudio.
.PARAMETER Background
    Agent en arriere-plan, revue distante uniquement. Necessite RemoteReview.
    Incompatible avec les fonctions qui exigent un bureau interactif.
.PARAMETER AllowAutomaticNavigation
    Autorise localement les navigations controlees sur les routes approuvees.
    Necessite RemoteReview et la politique d'automatisation du serveur.
.PARAMETER AllowDemoInput
    Autorise les saisies fictives pre-validees. Necessite AllowAutomaticNavigation
    et RemoteReview. Aucun mot de passe ni identifiant reel.
.PARAMETER ManualRecorder
    Active l'enregistreur manuel. Necessite RemoteReview et un bureau interactif.
.PARAMETER ManualRecorderControl
    Autorise les commandes de pilotage de l'enregistreur manuel. Necessite ManualRecorder.
.PARAMETER ManualRecorderAdvanced
    Active les boutons et champs fictifs configures de l'enregistreur manuel.
    Necessite ManualRecorderControl et AllowDemoInput.
.PARAMETER ManualRecorderContexts
    Active les contextes d'application de l'enregistreur manuel.
    Necessite ManualRecorderControl.
.PARAMETER FunctionalContexts
    Active la production fonctionnelle multi-contextes (application, identite, mail).
    Necessite RemoteReview et un bureau interactif.
.PARAMETER VisualTargets
    Active la selection visuelle supervisee de cibles. Necessite RemoteReview et un bureau interactif.
.PARAMETER LiveTakeover
    Active la reprise en main en pause d'une production, sur les routes autorisees.
    Necessite RemoteReview, AllowAutomaticNavigation et un bureau interactif.
.PARAMETER LiveTakeoverAdvanced
    Active les menus et champs fictifs configures pendant une pause de production.
    Necessite LiveTakeover. Les champs necessitent egalement AllowDemoInput.
.EXAMPLE
    .\scripts\agent\Start-Agent.ps1 -Help
.EXAMPLE
    .\scripts\agent\Start-Agent.ps1 -a
    Toutes les capacites interactives compatibles, en mode gere.
.EXAMPLE
    .\scripts\agent\Start-Agent.ps1 -RemoteReview
    Revue UI avec confirmations sans preautorisation de navigation.
.EXAMPLE
    .\scripts\agent\Start-Agent.ps1 -RemoteReview -Background
    Agent de revue distante sans pilotage interactif.
.EXAMPLE
    .\scripts\agent\Start-Agent.ps1 -RemoteReview -AllowAutomaticNavigation -LiveTakeover
    Production supervisee avec navigation en pause, sans saisie fictive.
#>
[CmdletBinding()]
param([Alias("h")][switch]$Help,[Alias("a")][switch]$All,[string]$NodePath,[string]$DemoAuthProfile,[switch]$LegacyEnvironment,[switch]$RemoteReview,[switch]$Background,[switch]$AllowAutomaticNavigation,[switch]$AllowDemoInput,[switch]$ManualRecorder,[switch]$ManualRecorderControl,[switch]$ManualRecorderAdvanced,[switch]$ManualRecorderContexts,[switch]$FunctionalContexts,[switch]$VisualTargets,[switch]$LiveTakeover,[switch]$LiveTakeoverAdvanced)
$ErrorActionPreference = 'Stop'
if ($Help) { Get-Help -Name $PSCommandPath -Full; return }
if ($All) {
 if ($Background) { throw '-All (-a) enables interactive features and cannot be combined with -Background. Use -RemoteReview -Background instead.' }
 $RemoteReview = $true
 $AllowAutomaticNavigation = $true
 $AllowDemoInput = $true
 $ManualRecorder = $true
 $ManualRecorderControl = $true
 $ManualRecorderAdvanced = $true
 $ManualRecorderContexts = $true
 $FunctionalContexts = $true
 $VisualTargets = $true
 $LiveTakeover = $true
 $LiveTakeoverAdvanced = $true
 Write-Host 'All compatible interactive capabilities enabled. Server permissions and session approvals still apply.'
}
if ($FunctionalContexts -and ($Background -or !$RemoteReview)) { throw '-FunctionalContexts requires -RemoteReview and an interactive desktop.' }
if ($VisualTargets -and ($Background -or !$RemoteReview)) { throw '-VisualTargets requires -RemoteReview and an interactive desktop.' }
if ($LiveTakeover -and ($Background -or !$RemoteReview -or !$AllowAutomaticNavigation)) { throw '-LiveTakeover requires -RemoteReview, -AllowAutomaticNavigation and an interactive desktop.' }
if ($LiveTakeoverAdvanced -and !$LiveTakeover) { throw '-LiveTakeoverAdvanced requires -LiveTakeover.' }
$env:IVS_FUNCTIONAL_TAKEOVER_ADVANCED_ENABLED = if ($LiveTakeoverAdvanced) {'1'} else {'0'}
$env:IVS_FUNCTIONAL_TAKEOVER_ENABLED = if ($LiveTakeover) {'1'} else {'0'}
$env:IVS_FUNCTIONAL_VISUAL_TARGETS_ENABLED = if ($VisualTargets) {'1'} else {'0'}
$env:IVS_FUNCTIONAL_CONTEXTS_ENABLED = if ($FunctionalContexts) {'1'} else {'0'}
if ($ManualRecorder -and ($Background -or !$RemoteReview)) { throw 'Manual recording requires -RemoteReview and an interactive desktop.' }
if ($ManualRecorderControl -and !$ManualRecorder) { throw '-ManualRecorderControl requires -ManualRecorder.' }
if ($ManualRecorderAdvanced -and (!$ManualRecorderControl -or !$AllowDemoInput)) { throw '-ManualRecorderAdvanced requires -ManualRecorderControl and -AllowDemoInput.' }
if ($ManualRecorderContexts -and !$ManualRecorderControl) { throw '-ManualRecorderContexts requires -ManualRecorderControl.' }
$env:IVS_MANUAL_RECORDER_CONTEXTS_ENABLED = if ($ManualRecorderContexts) {'1'} else {'0'}
$env:IVS_MANUAL_RECORDER_ADVANCED_ENABLED = if ($ManualRecorderAdvanced) {'1'} else {'0'}
$env:IVS_MANUAL_RECORDER_CONTROL_ENABLED = if ($ManualRecorderControl) {'1'} else {'0'}
$env:IVS_MANUAL_RECORDER_ENABLED = if ($ManualRecorder) {'1'} else {'0'}
if ($Background -and !$RemoteReview) { throw 'Background capture requires -RemoteReview.' }
if (($AllowAutomaticNavigation -or $AllowDemoInput) -and !$RemoteReview) { throw 'Local preauthorization requires -RemoteReview.' }
if ($AllowDemoInput -and !$AllowAutomaticNavigation) { throw '-AllowDemoInput requires -AllowAutomaticNavigation.' }
$env:IVS_FUNCTIONAL_REMOTE_REVIEW_ENABLED = if ($RemoteReview) {'1'} else {'0'}
$env:IVS_FUNCTIONAL_REMOTE_REVIEW_ONLY = if ($Background) {'1'} else {'0'}
$env:IVS_LOCAL_ALLOW_AUTOMATION = if ($AllowAutomaticNavigation) {'1'} else {'0'}
$env:IVS_LOCAL_ALLOW_DEMO_INPUT = if ($AllowDemoInput) {'1'} else {'0'}
$root = Join-Path $env:LOCALAPPDATA 'Itech.VideoStudio\Agent'
$engine = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$configPath = Join-Path $root 'config.json'
if (!(Test-Path -LiteralPath $configPath -PathType Leaf)) {
 throw 'Agent configuration missing. Run Configure-Agent.ps1 as the same Windows user before starting the agent.'
}
try {
 $config = Get-Content -LiteralPath $configPath -Raw | ConvertFrom-Json
 if (!$config.origin -or !$config.workspace -or !$config.agent -or !$config.ollama -or !$config.protectedKey) { throw 'Incomplete configuration' }
} catch {
 throw 'Agent configuration invalid. Run Configure-Agent.ps1 again as the intended Windows user.'
}
try {
 $node = if ($NodePath) { (Resolve-Path -LiteralPath $NodePath -ErrorAction Stop).Path } else { (Get-Command node.exe -CommandType Application -ErrorAction Stop).Source }
} catch {
 throw 'Node.js not found. Install Node.js 22.16 or newer, open a new PowerShell terminal, then retry.'
}
if ($DemoAuthProfile -and ($Background -or $LegacyEnvironment -or !$RemoteReview -or !$AllowAutomaticNavigation -or !$AllowDemoInput)) {
 throw '-DemoAuthProfile requires managed interactive demo automation. Use -All.'
}
$demoPrevious = @{}
$key = $null
$ptr = [IntPtr]::Zero
$code = 1
Push-Location -LiteralPath $engine
try {
 $env:IVS_OLLAMA_URL = $config.ollama
 if ($LegacyEnvironment) {
  $env:IVS_AGENT_MANAGED_CONFIGURATION = '0'
  $preflightArgs = @('--agent')
 } else {
  $env:IVS_AGENT_MANAGED_CONFIGURATION = '1'
  # The server chooses functional capabilities after authentication. Check source integrity
  # first; the worker advertises only the capabilities supported by local tools.
  $preflightArgs = @('--sources','--strict')
  if (!$env:IVS_NARRATION_VOICE_PROFILE) {
   $localProfile = Join-Path $engine 'config\voices\default.json'
   if (Test-Path -LiteralPath $localProfile -PathType Leaf) { $env:IVS_NARRATION_VOICE_PROFILE = $localProfile }
  }
  Write-Host 'Managed mode: select this agent in Agents > Configuration. No manual feature environment variables required.'
 }
 Write-Host 'Checking agent prerequisites...'
 & $node (Join-Path $engine 'scripts\preflight.mjs') @preflightArgs
 if ($LASTEXITCODE -ne 0) { throw 'Preflight failed. Read the missing prerequisite above. Run npm run doctor or npm run setup from the engine directory.' }
 if ($DemoAuthProfile) {
  try {
   $file = Get-Item -LiteralPath $DemoAuthProfile
   if ($file.PSIsContainer -or $file.Length -gt 65536 -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) { throw 'Invalid profile' }
   $profile = Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json
   if ($profile.version -ne 1 -or $profile.environment -cnotin @('Local','Staging') -or !$profile.flows) { throw 'Invalid profile' }
   $refs = @($profile.flows | ForEach-Object { $_.steps | ForEach-Object { $_.fields | ForEach-Object { if ($_ -ne $null) { $_.env } } } } | Sort-Object -Unique)
   if ($refs.Count -lt 1 -or $refs.Count -gt 96 -or @($refs | Where-Object { $_ -cnotmatch '^IVS_DEMO_SECRET_[A-Z0-9_]{1,48}$' }).Count -gt 0) { throw 'Invalid references' }
  } catch { throw 'Invalid local demo auth profile. Complete the exported template without credentials.' }
  foreach ($name in $refs) {
   $demoPrevious[$name] = [Environment]::GetEnvironmentVariable($name,'Process')
   $secure = Read-Host "Demo value for $name" -AsSecureString
   $secretPtr = [IntPtr]::Zero
   try {
    $secretPtr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    $value = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($secretPtr)
    if ($value.Length -lt 4 -or $value.Length -gt 512 -or $value -match '[\x00-\x1f\x7f]') { throw 'Invalid demo value length or characters.' }
    [Environment]::SetEnvironmentVariable($name,$value,'Process')
   } finally {
    $value = $null
    if ($secretPtr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($secretPtr) }
    $secure.Dispose()
   }
  }
  foreach ($name in @('IVS_FUNCTIONAL_LOCAL_AUTH_PROFILE','IVS_FUNCTIONAL_LOCAL_AUTH_ENABLED')) { $demoPrevious[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
  $env:IVS_FUNCTIONAL_LOCAL_AUTH_PROFILE = $file.FullName
  $env:IVS_FUNCTIONAL_LOCAL_AUTH_ENABLED = '1'
 }
 try {
  $key = ConvertTo-SecureString $config.protectedKey
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($key)
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  if ($plain -notmatch '^[0-9a-fA-F]{64}$') { throw 'Invalid key' }
  $env:IVS_AGENT_KEY = $plain
 } catch {
  throw 'Agent key cannot be decrypted or is invalid. Configure the agent again on this Windows PC with the same account and a valid key.'
 } finally {
  $plain = $null
  if ($ptr -ne [IntPtr]::Zero) { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $ptr = [IntPtr]::Zero }
 }
 $env:IVS_API_ORIGIN=$config.origin; $env:IVS_WORKSPACE_ID=$config.workspace; $env:IVS_AGENT_ID=$config.agent
 if ($RemoteReview) { Write-Host 'Remote review enabled. Only masked frames are sent to VideoStudio; manual authentication stays in the local browser.' }
 Write-Host 'Starting VideoStudio agent. Wait for "Heartbeat accepted" (Heartbeat accepte). Press Ctrl+C to stop.'
 & $node --experimental-strip-types (Join-Path $engine 'src\agent\worker.ts')
 $code=$LASTEXITCODE
 if ($code -ne 0) { Write-Warning "Agent exited with code $code. Check the heartbeat status and configuration above." }
} finally {
 foreach ($name in $demoPrevious.Keys) { [Environment]::SetEnvironmentVariable($name,$demoPrevious[$name],'Process') }
 Remove-Item Env:IVS_AGENT_KEY -ErrorAction SilentlyContinue
 if ($key) { $key.Dispose() }
 Pop-Location
}
exit $code
