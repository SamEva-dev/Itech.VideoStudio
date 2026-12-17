export function validateNarrationScope(bundle,report){
 const s=report?.source;
 if(!s||!bundle||!['workspaceId','projectId','scenarioId','revision'].every(k=>s[k]===bundle[k])||typeof bundle.model!=='string'||!/^([A-Za-z0-9][A-Za-z0-9._:/-]{0,119})$/.test(bundle.model)||!Array.isArray(bundle.segments)||!Array.isArray(report.steps)||bundle.segments.length!==report.steps.length||report.steps.length<1||report.steps.length>20)throw Error('NARRATION_SCOPE');
 const map=new Map(bundle.segments.map(x=>[x.stepId,x]));
 if(map.size!==bundle.segments.length)throw Error('NARRATION_SCOPE');
 for(const row of report.steps){const x=map.get(row.stepId);if(!x||x.sha256.toLowerCase()!==row.sha256||x.bytes!==row.bytes)throw Error('NARRATION_SCOPE');map.delete(row.stepId);}
 if(map.size)throw Error('NARRATION_SCOPE');
}
