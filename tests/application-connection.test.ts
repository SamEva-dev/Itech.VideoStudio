import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicIpv4,checkApplicationConnection,checkRegisteredApplicationConnection} from '../src/agent/application-connection.mjs';
import {pollJob} from '../src/agent/jobs.ts';
const origin='https://app.example.com', signal=new AbortController().signal;
const addresses=async()=>[{address:'93.184.216.34',family:4}];
test('blocks private, metadata, mapped and reserved addresses',()=>{for(const ip of ['127.0.0.1','10.0.0.1','169.254.169.254','192.168.1.1','172.31.0.1','100.64.0.1','198.18.0.1','192.0.2.1','203.0.113.1','::ffff:127.0.0.1','224.0.0.1'])assert.equal(publicIpv4(ip),false,ip);assert.equal(publicIpv4('93.184.216.34'),true);});
test('requires locally authorized HTTPS origin before DNS',async()=>{for(const url of ['http://app.example.com','https://other.example.com','https://app.example.com:8443','https://app.example.com/?secret=x','https://u:p@app.example.com'])assert.deepEqual(await checkApplicationConnection(url,signal,{allowedOrigins:[origin],resolve:async()=>assert.fail()}),{outcome:'blocked',httpStatus:null});});
test('mixed DNS results fail closed',async()=>assert.deepEqual(await checkApplicationConnection(origin,signal,{allowedOrigins:[origin],resolve:async()=>[...await addresses(),{address:'127.0.0.1',family:4}],probe:async()=>assert.fail()}),{outcome:'blocked',httpStatus:null}));
test('returns actual HTTP response including redirect without probing its target',async()=>{let calls=0;const r=await checkApplicationConnection(origin+'/login',signal,{allowedOrigins:[origin],resolve:addresses,probe:async(url,ip)=>{calls++;assert.equal(url.pathname,'/login');assert.equal(ip,'93.184.216.34');return 302;}});assert.deepEqual(r,{outcome:'http',httpStatus:302});assert.equal(calls,1);});
test('network or TLS failures are sanitized',async()=>assert.deepEqual(await checkApplicationConnection(origin,signal,{allowedOrigins:[origin],resolve:addresses,probe:async()=>{throw Error('private data');}}),{outcome:'network_error',httpStatus:null}));
test('agent negotiates connection jobs and reports bound lease',async()=>{const id='11111111-1111-1111-1111-111111111111';let calls=0;await pollJob(new URL(`https://api.example.com/api/v1/agent-heartbeat/${id}/${id}`),'A'.repeat(64),signal,async()=>assert.fail(),async(url,init)=>{if(++calls===1){assert.equal(new URL(String(url)).searchParams.get('supportsConnection'),'true');return Response.json({job:{id,leaseId:id,kind:'application_connection',state:'running',targetUrl:origin}});}assert.deepEqual(JSON.parse(String(init?.body)),{leaseId:id,success:true,connection:{outcome:'http',httpStatus:403}});return new Response(null,{status:204});},()=>{},async(url)=>{assert.equal(url,origin);return {outcome:'http',httpStatus:403};});assert.equal(calls,2);});

test('registered diagnostic requires exact claimed grant and retains DNS/IP safety',async()=>{
 for(const grant of [undefined,'https://other.example.com',origin+'/path',origin+'/'])assert.deepEqual(await checkRegisteredApplicationConnection(origin+'/login',grant,signal,{resolve:async()=>assert.fail()}),{outcome:'blocked',httpStatus:null});
 assert.deepEqual(await checkRegisteredApplicationConnection(origin+'/login',origin,signal,{resolve:async()=>[{address:'127.0.0.1',family:4}],probe:async()=>assert.fail()}),{outcome:'blocked',httpStatus:null});
 assert.deepEqual(await checkRegisteredApplicationConnection(origin+'/login',origin,signal,{resolve:addresses,probe:async(u,ip)=>{assert.equal(u.pathname,'/login');assert.equal(ip,'93.184.216.34');return 200;}}),{outcome:'http',httpStatus:200});
});
test('worker forwards the server grant to the managed connection handler',async()=>{
 const id='11111111-1111-1111-1111-111111111111';let calls=0;
 await pollJob(new URL(`https://api.example.com/api/v1/agent-heartbeat/${id}/${id}`),'A'.repeat(64),signal,async()=>assert.fail(),async(u,init)=>{
  if(++calls===1)return Response.json({job:{id,leaseId:id,kind:'application_connection',state:'running',targetUrl:origin+'/login',authorizedConnectionOrigin:origin}});
  assert.equal(JSON.parse(String(init?.body)).connection.httpStatus,200);return new Response(null,{status:204});
 },()=>{},async(url,s,grant)=>checkRegisteredApplicationConnection(url,grant,s,{resolve:addresses,probe:async()=>200}));
 assert.equal(calls,2);
});
