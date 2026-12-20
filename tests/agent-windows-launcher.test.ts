import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const unblock=readFileSync(new URL('../scripts/agent/Unblock-Agent.cmd',import.meta.url),'utf8');
const start=readFileSync(new URL('../scripts/agent/Start-Agent.cmd',import.meta.url),'utf8');
test('Windows unblocking targets only the adjacent Start-Agent.ps1 and stops on failure',()=>{
 assert.ok(unblock.includes('set "IVS_AGENT_START_SCRIPT=%~dp0Start-Agent.ps1"'));
 assert.ok(unblock.includes('Unblock-File -LiteralPath $env:IVS_AGENT_START_SCRIPT'));
 assert.ok(unblock.includes("$ErrorActionPreference = 'Stop'"));
 assert.ok(unblock.includes('if errorlevel 1 exit /b %errorlevel%'));
 assert.doesNotMatch(unblock,/\b(?:Set-ExecutionPolicy|Bypass|Recurse)\b/i);
});
test('Windows launcher unblocks before starting with a process-scoped policy',()=>{
 const call=start.indexOf('call "%~dp0Unblock-Agent.cmd"');
 const guard=start.indexOf('if errorlevel 1 exit /b %errorlevel%');
 const launch=start.indexOf('-ExecutionPolicy RemoteSigned -File "%~dp0Start-Agent.ps1"');
 assert.ok(call>=0&&guard>call&&launch>guard);
 assert.doesNotMatch(start,/\b(?:Set-ExecutionPolicy|Bypass)\b/i);
});
test('Start-Agent documents every option, supports help without configuration and all compatible interactive features',()=>{
 const ps=readFileSync(new URL('../scripts/agent/Start-Agent.ps1',import.meta.url),'utf8');
 for(const name of ['Help','All','NodePath','LegacyEnvironment','RemoteReview','Background','AllowAutomaticNavigation','AllowDemoInput','ManualRecorder','ManualRecorderControl','ManualRecorderAdvanced','ManualRecorderContexts','FunctionalContexts','VisualTargets','LiveTakeover','LiveTakeoverAdvanced'])assert.match(ps,new RegExp('\\.PARAMETER '+name+'\\b'));
 assert.ok(ps.includes('[Alias("a")][switch]$All'));assert.ok(ps.includes('[Alias("h")][switch]$Help'));
 assert.ok(ps.indexOf('if ($Help)')<ps.indexOf('$env:IVS_FUNCTIONAL_TAKEOVER_ADVANCED_ENABLED'));
 const all=ps.slice(ps.indexOf('if ($All)'),ps.indexOf('if ($FunctionalContexts'));
 for(const name of ['RemoteReview','AllowAutomaticNavigation','AllowDemoInput','ManualRecorder','ManualRecorderControl','ManualRecorderAdvanced','ManualRecorderContexts','FunctionalContexts','VisualTargets','LiveTakeover','LiveTakeoverAdvanced'])assert.ok(all.includes('$'+name+' = $true'),name);
 assert.ok(all.includes('if ($Background)'));assert.ok(!all.includes('$LegacyEnvironment = $true'));
 assert.ok(start.includes('Start-Agent.ps1" %*'));
});
