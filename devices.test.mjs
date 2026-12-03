import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {createDesk} from './server.mjs';
import {Devices,DEVICE_CLIENT_ID,DEVICE_GRANT} from './lib/devices.mjs';
import {Login} from './lib/auth.mjs';
import {Store} from './lib/store.mjs';
const client = {device_uuid:randomUUID(),client_id:DEVICE_CLIENT_ID,scope:'desk:read',device_name:'Desk Buddy by the door'};

test('owner-authorized recovery rotates the token on the same immutable identity and requires CSRF',async()=>{
 const f=await fixture();try{
  const original=await f.paired(),uuid=original.device_uuid,id=original.device_id;
  assert.equal((await f.request('/api/devices/'+id+'/recovery','POST',{})).status,401);
  assert.equal((await f.site('/api/devices/'+id+'/recovery','POST',{}, {'X-CSRF-Token':''})).status,403);
  assert.equal((await f.request('/api/devices/'+id+'/recovery','POST',{}, {Authorization:'Bearer '+original.access_token})).status,401);
  const attempt=()=>f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:uuid,recovery:true});
  assert.equal((await attempt()).status,409);
  const armed=await f.site('/api/devices/'+id+'/recovery','POST',{});assert.equal(armed.status,200);assert.equal((await armed.json()).recovery_expires_at,f.clock()+300000);
  assert.ok(f.devices.credential(original.access_token));
  assert.equal((await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:uuid})).status,409);
  const p=await f.start({device_uuid:uuid,recovery:true}),v=await f.review(p);assert.equal(v.recovery,true);await f.decide(v);f.advance(5000);
  const replacement=await(await f.poll(p)).json();assert.equal(replacement.device_id,id);assert.equal(replacement.device_uuid,uuid);assert.notEqual(replacement.access_token,original.access_token);
  assert.equal(f.devices.credential(original.access_token),null);assert.ok(f.devices.credential(replacement.access_token));
  const list=f.devices.list(f.login.workspace());assert.equal(list.length,1);assert.equal(list[0].recovery_until,null);
 }finally{await f.close();}
});

test('removed identity can recover, but expiry, another workspace and a later removal prevent recovery',async()=>{
 const f=await fixture();try{
  const original=await f.paired(),uuid=original.device_uuid,id=original.device_id;
  await f.site('/api/devices/'+id,'DELETE',{});await f.site('/api/devices/'+id+'/recovery','POST',{});
  const p=await f.start({device_uuid:uuid,recovery:true});await f.decide(await f.review(p));
  await f.site('/api/devices/'+id,'DELETE',{});f.advance(5000);assert.equal((await(await f.poll(p)).json()).error,'access_denied');
  await f.site('/api/devices/'+id+'/recovery','POST',{});const expired=await f.start({device_uuid:uuid,recovery:true});await f.decide(await f.review(expired));f.advance(300000);assert.equal((await(await f.poll(expired)).json()).error,'expired_token');
  const owner=f.login.workspace();f.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(randomUUID());
  assert.equal((await f.site('/api/devices/'+id+'/recovery','POST',{})).status,404);assert.equal((await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:uuid,recovery:true})).status,409);
  f.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(owner);await f.site('/api/devices/'+id+'/recovery','POST',{});
  const good=await f.start({device_uuid:uuid,recovery:true});await f.decide(await f.review(good));f.advance(5000);const r=await(await f.poll(good)).json();assert.equal(r.device_id,id);assert.equal(f.devices.list(owner).length,1);assert.ok(f.devices.credential(r.access_token));
 }finally{await f.close();}
});

test('device projection includes display timing/effects while excluding private calendar configuration',async()=>{
 const f=await fixture();try{
  const token=await f.paired();const event={title:'Class',startsAt:f.clock()-1000,endsAt:f.clock()+60000,durationSec:61,remainingSec:60,busyUntil:f.clock()+60000,calendarName:'School',serverTime:f.clock()};
  f.calendar.activeEvent=()=>event;f.calendar.activeTitle=()=>event.title;
  const custom=f.store.add('Creative','#A78BFA','rainbow');f.store.status(custom.id);f.store.message('Leave a note');
  const s=await(await f.request('/api/device/state','GET',undefined,{Authorization:'Bearer '+token.access_token})).json();
  assert.equal(s.status.colorEffect,'rainbow');assert.equal(s.manualMessage,'Leave a note');assert.deepEqual(s.calendarEvent,event);assert.equal(s.message,'Class');assert.equal(s.calendar,undefined);assert.ok(!JSON.stringify(s).includes('token_hash'));
 }finally{await f.close();}
});

test('permanent UUID is required, normalized, unique across grants and retained after rename/removal/restart',async()=>{
 const f=await fixture();try{
  for(const device_uuid of [undefined,null,'','not-a-uuid','00000000-0000-0000-0000-000000000000']){
   const r=await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid});assert.equal(r.status,400);assert.equal((await r.json()).error,'invalid_device_uuid');
  }
  const uuid=randomUUID(),p=await f.start({device_uuid:uuid.toUpperCase()});
  let duplicate=await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:uuid});assert.equal(duplicate.status,409);assert.equal((await duplicate.json()).error,'device_uuid_exists');
  const v=await f.review(p);assert.equal(v.device_uuid,uuid);assert.equal(v.device_label,uuid.slice(-8));assert.notEqual(v.device_label,p.user_code);assert.notEqual(uuid,p.device_code);
  await f.decide(v);duplicate=await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:uuid});assert.equal(duplicate.status,409);
  f.advance(5000);const token=await(await f.poll(p)).json();assert.equal(token.device_uuid,uuid);assert.notEqual(token.access_token,uuid);assert.notEqual(token.device_id,uuid);
  assert.equal((await f.site('/api/devices/'+token.device_id,'PATCH',{name:'Office buddy'})).status,200);
  assert.equal((await f.request('/api/devices/'+token.device_id,'DELETE',{}, {Authorization:'Bearer '+f.session.token})).status,403);
  assert.equal((await f.request('/api/devices/'+token.device_id,'DELETE',{}, {Authorization:'Bearer '+f.session.token,'X-CSRF-Token':f.session.csrf,'X-Desk-Client':'mobile'})).status,200);
  const first=f.store.db.prepare('SELECT * FROM paired_devices WHERE id=?').get(token.device_id);assert.equal(first.device_uuid,uuid);assert.ok(first.revoked_at);assert.equal(first.name,'Office buddy');
  const restarted=new Devices(f.store.db,{origin:'https://desk.example.test',workspace:()=>f.login.workspace(),now:f.clock});
  assert.equal(restarted.credential(token.access_token),null);const entry=restarted.list(f.login.workspace())[0];assert.equal(entry.device_uuid,uuid);assert.equal(entry.device_label,uuid.slice(-8));assert.equal(entry.online,false);
  assert.throws(()=>restarted.authorize({...client,device_uuid:uuid}),e=>e.status===409&&e.oauth==='device_uuid_exists');
  assert.throws(()=>f.store.db.prepare('UPDATE paired_devices SET device_uuid=? WHERE id=?').run(null,token.device_id), /NOT NULL|identity/i);
  assert.throws(()=>f.store.db.prepare('UPDATE paired_devices SET device_uuid=? WHERE id=?').run(randomUUID(),token.device_id), /immutable/i);
 }finally{await f.close();}
});

test('display suffix collisions do not merge different permanent identities',async()=>{
 const f=await fixture();try{
  const uuids=['550e8400-e29b-41d4-a716-446655440000','650e8400-e29b-41d4-a716-446655440000'];
  for(const device_uuid of uuids){const p=await f.start({device_uuid});await f.decide(await f.review(p));f.advance(5000);assert.equal((await f.poll(p)).status,200);}
  const devices=(await(await f.site('/api/devices')).json()).devices;assert.equal(devices.length,2);assert.equal(devices[0].device_label,devices[1].device_label);assert.notEqual(devices[0].device_uuid,devices[1].device_uuid);assert.notEqual(devices[0].id,devices[1].id);
 }finally{await f.close();}
});

test('denied or expired unregistered UUID can retry; duplicate identities are rejected across workspace changes',async()=>{
 const f=await fixture();try{
  const uuid=randomUUID(),denied=await f.start({device_uuid:uuid});await f.decide(await f.review(denied),'deny');
  const expired=await f.start({device_uuid:uuid});f.advance(300000);assert.equal((await(await f.poll(expired)).json()).error,'expired_token');
  const retry=await f.start({device_uuid:uuid});await f.decide(await f.review(retry));f.advance(5000);const token=await(await f.poll(retry)).json();
  const original=f.login.workspace();f.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(randomUUID());
  const r=await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:uuid});assert.equal(r.status,409);assert.equal((await r.json()).error,'device_uuid_exists');
  f.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(original);assert.equal(f.devices.credential(token.access_token).device_uuid,uuid);
 }finally{await f.close();}
});

test('legacy paired device gets a stable UUID without changing its credential or deletion history',()=>{
 const store=new Store();try{
  store.db.exec("CREATE TABLE paired_devices (id TEXT PRIMARY KEY,workspace_id TEXT,name TEXT,token_hash TEXT UNIQUE,scope TEXT,created_at INTEGER,expires_at INTEGER,last_seen INTEGER,revoked_at INTEGER)");
  const token='test-only-token-'.repeat(4),hash=createHash('sha256').update(token).digest('hex');
  store.db.prepare('INSERT INTO paired_devices VALUES (?,?,?,?,?,?,?,?,?)').run('legacy','workspace','Existing buddy',hash,'desk:read',1,Date.now()+60000,null,null);
  const options={origin:'https://desk.test',workspace:()=> 'workspace'},first=new Devices(store.db,options),uuid=first.list('workspace')[0].device_uuid;
  assert.match(uuid,/^[0-9a-f-]{36}$/);assert.equal(first.credential(token).id,'legacy');
  first.manage('legacy','workspace','revoke');const next=new Devices(store.db,options);assert.equal(next.list('workspace')[0].device_uuid,uuid);assert.equal(next.credential(token),null);assert.equal(next.list('workspace')[0].device_label,uuid.slice(-8));
 }finally{store.close();}
});
async function fixture() {
 let now = Date.now();
 const desk = createDesk({apiKey:'setup-test-only',deviceKey:'legacy-read-only',publicUrl:'https://desk.example.test',deviceNow:()=>now});
 await desk.login.setup('project','a test-only shared passphrase');
 const session = desk.login.issue(true), cookie = '__Host-desk_session='+session.token;
 await new Promise(r=>desk.server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+desk.server.address().port;
 const request=(path,method='GET',body,headers={})=>fetch(base+path,{method,headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const site=(path,method='GET',body,headers={})=>request(path,method,body,{Cookie:cookie,'X-CSRF-Token':session.csrf,Origin:'https://desk.example.test',...headers});
 const start=async(body={})=>{const r=await request('/api/oauth/device_authorization','POST',{...client,device_uuid:randomUUID(),...body});assert.equal(r.status,200);return r.json();};
 const poll=p=>request('/api/oauth/token','POST',{client_id:DEVICE_CLIENT_ID,grant_type:DEVICE_GRANT,device_code:p.device_code});
 const review=async p=>{const r=await site('/api/device/verification','POST',{user_code:p.user_code});assert.equal(r.status,200);return r.json();};
 const decide=(v,decision='approve')=>site('/api/device/decision','POST',{request_id:v.request_id,approval_token:v.approval_token,decision});
 const paired=async()=>{const p=await start(),v=await review(p);assert.equal((await decide(v)).status,200);now+=5000;const r=await poll(p);assert.equal(r.status,200);return r.json();};
 return {...desk,base,session,cookie,request,site,start,poll,review,decide,paired,advance:ms=>now+=ms,clock:()=>now,close:async()=>{desk.server.closeAllConnections();await new Promise(r=>desk.server.close(r));}};
}
test('device grant supports pending, permanent slow_down interval, explicit approval, one-use exchange and hashed secrets',async()=>{
 const f=await fixture();try{
 const p=await f.start();assert.equal(p.interval,5);assert.equal(p.expires_in,300);assert.equal(p.verification_uri,'https://desk.example.test/device');assert.ok(p.verification_uri_complete.includes(p.user_code));assert.ok(p.device_code.length>=43);
 const raw=f.store.db.prepare('SELECT * FROM device_pairings').get();assert.ok(!JSON.stringify(raw).includes(p.device_code));assert.ok(!JSON.stringify(raw).includes(p.user_code.replace('-','')));
 let r=await f.poll(p);assert.deepEqual(await r.json(),{error:'slow_down',interval:10});f.advance(10000);
 r=await f.poll(p);assert.equal((await r.json()).error,'authorization_pending');
 const v=await f.review(p);assert.equal(v.device_name,client.device_name);assert.equal(v.scope,'desk:read');assert.ok(!JSON.stringify(f.store.db.prepare('SELECT * FROM device_pairings').get()).includes(v.approval_token));
 assert.equal((await f.decide(v)).status,200);assert.equal((await f.decide(v)).status,400);
 f.advance(5000);r=await f.poll(p);assert.deepEqual(await r.json(),{error:'slow_down',interval:15});f.advance(15000);
 r=await f.poll(p);assert.equal(r.headers.get('cache-control'),'no-store');const token=await r.json();assert.equal(token.scope,'desk:read');assert.equal(token.token_type,'Bearer');assert.ok(token.access_token.length>=43);assert.equal((await(await f.poll(p)).json()).error,'invalid_grant');
 const stored=f.store.db.prepare('SELECT * FROM paired_devices').get();assert.equal(stored.token_hash,createHash('sha256').update(token.access_token).digest('hex'));assert.ok(!JSON.stringify(stored).includes(token.access_token));
 const list=await(await f.site('/api/devices')).json();assert.equal(list.devices.length,1);assert.ok(!JSON.stringify(list).includes(stored.token_hash));assert.ok(!JSON.stringify(list).includes(token.access_token));
 }finally{await f.close();}
});
test('denial, pending/approved expiry and invalid client/scope/grant are enforced',async()=>{
 const f=await fixture();try{
 for(const body of [{...client,scope:'desk:write'},{...client,client_id:'other'}])assert.equal((await f.request('/api/oauth/device_authorization','POST',body)).status,400);
 const p=await f.start(),v=await f.review(p);assert.equal((await f.decide(v,'deny')).status,200);assert.equal((await(await f.poll(p)).json()).error,'access_denied');
 const expired=await f.start();f.advance(300000);assert.equal((await(await f.poll(expired)).json()).error,'expired_token');assert.equal((await f.site('/api/device/verification','POST',{user_code:expired.user_code})).status,404);
 const approved=await f.start(),review=await f.review(approved);await f.decide(review);f.advance(300000);assert.equal((await(await f.poll(approved)).json()).error,'expired_token');
 assert.equal((await(await f.request('/api/oauth/token','POST',{client_id:DEVICE_CLIENT_ID,grant_type:'password'})).json()).error,'unsupported_grant_type');
 }finally{await f.close();}
});
test('paired tokens read only the consistent device projection; last seen, rename, revocation and expiration work',async()=>{
 const f=await fixture();try{
 f.store.status('busy');f.store.message('Hello Desk Buddy');f.store.timer('start',90);
 const token=await f.paired(),headers={Authorization:'Bearer '+token.access_token};
 let list=await(await f.site('/api/devices')).json();assert.equal(list.devices[0].online,false);
 const state=await f.request('/api/device/state','GET',undefined,headers);assert.equal(state.status,200);assert.equal(state.headers.get('cache-control'),'no-store');const s=await state.json(),web=await(await f.site('/api/state')).json();
 for(const field of ['message','timerState','remaining','timerDurationSec','timerEndsAt','updatedAt'])assert.deepEqual(s[field],web[field]);for(const field of ['id','label','color'])assert.equal(s.status[field],web.status[field]);assert.equal(s.calendar,undefined);assert.equal(s.manualMessage,web.manualMessage);assert.deepEqual(s.calendarEvent,web.calendar.activeEvent);assert.equal(s.timerLabel,web.timerLabel);assert.deepEqual(s.timerPlan,web.timerPlan);
 list=await(await f.site('/api/devices')).json();assert.equal(list.devices[0].online,true);assert.equal(list.devices[0].last_seen,f.clock());assert.equal((await(await f.site('/api/state')).json()).device.connected,true);f.advance(15000);assert.equal((await(await f.site('/api/devices')).json()).devices[0].online,false);
 for(const [path,method,body] of [['/api/state','GET'],['/api/state/status','PUT',{statusId:'free'}],['/api/state/message','PUT',{message:'bad'}],['/api/timer/start','POST',{seconds:5}],['/api/devices','GET'],['/api/auth/session','GET'],['/api/device/verification','POST',{user_code:'AAAA-AAAA'}],['/api/device/heartbeat','POST',{}],['/api/calendar','DELETE'],['/api/devices/'+token.device_id,'DELETE']])assert.equal((await f.request(path,method,body,headers)).status,401,path);
 assert.equal((await f.request('/api/device/state','POST',{},headers)).status,403);assert.equal((await f.request('/api/device/state','GET',undefined,{Authorization:'Bearer legacy-read-only'})).status,401);
 assert.equal((await f.site('/api/devices/'+token.device_id,'PATCH',{name:'Renamed buddy'})).status,200);assert.equal((await(await f.site('/api/devices')).json()).devices[0].name,'Renamed buddy');
 assert.equal((await f.site('/api/devices/'+token.device_id,'DELETE',{})).status,200);assert.equal((await f.request('/api/device/state','GET',undefined,headers)).status,401);assert.equal((await(await f.site('/api/devices')).json()).devices[0].online,false);
 const another=await f.paired();f.advance(91*86400000);assert.equal((await f.request('/api/device/state','GET',undefined,{Authorization:'Bearer '+another.access_token})).status,401);
 }finally{await f.close();}
});
test('verification/approval/management require site session, CSRF and session-bound review proof',async()=>{
 const f=await fixture();try{
 const p=await f.start();
 assert.equal((await f.request('/api/device/verification','POST',{user_code:p.user_code})).status,401);
 assert.equal((await f.site('/api/device/verification','POST',{user_code:p.user_code},{'X-CSRF-Token':''})).status,403);
 assert.equal((await f.site('/api/device/verification','POST',{user_code:p.user_code},{Origin:'https://evil.test'})).status,403);
 const v=await f.review(p),body={request_id:v.request_id,approval_token:v.approval_token,decision:'approve'};
 assert.equal((await f.site('/api/device/decision','POST',body,{'X-CSRF-Token':''})).status,403);
 const other=f.login.issue(true);assert.equal((await f.request('/api/device/decision','POST',body,{Authorization:'Bearer '+other.token,'X-CSRF-Token':other.csrf})).status,400);
 assert.equal((await f.request('/api/device/decision','POST',body,{Authorization:'Bearer '+f.session.token})).status,403);
 assert.equal((await f.decide(v)).status,200);f.advance(5000);const token=await(await f.poll(p)).json();
 assert.equal((await f.site('/api/devices/'+token.device_id,'PATCH',{name:'No csrf'},{'X-CSRF-Token':''})).status,403);
 assert.equal((await f.site('/api/devices/'+token.device_id,'DELETE',{}, {'X-CSRF-Token':''})).status,403);
 const page=await f.request('/device');assert.equal(page.status,200);assert.match(await page.text(),/Approve read-only access/);
 }finally{await f.close();}
});
test('tokens and verification cannot cross workspaces or survive replacement account identity',async()=>{
 const a=await fixture(),b=await fixture();try{
 const token=await a.paired(),p=await a.start();
 assert.notEqual(a.login.workspace(),b.login.workspace());
 assert.equal((await b.request('/api/device/state','GET',undefined,{Authorization:'Bearer '+token.access_token})).status,401);
 assert.equal((await b.site('/api/device/verification','POST',{user_code:p.user_code})).status,404);
 assert.equal((await b.site('/api/devices/'+token.device_id,'DELETE',{})).status,404);
 const former=a.login.workspace(),replacement=randomUUID();a.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(replacement);
 assert.equal((await a.request('/api/device/state','GET',undefined,{Authorization:'Bearer '+token.access_token})).status,401);
 assert.equal((await a.site('/api/device/verification','POST',{user_code:p.user_code})).status,404);
 assert.equal((await a.site('/api/devices/'+token.device_id,'PATCH',{name:'Other account'})).status,404);
 assert.deepEqual((await(await a.site('/api/devices')).json()).devices,[]);
 a.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(former);
 const review=await a.review(p);a.store.db.prepare('UPDATE login_credentials SET workspace_id=?').run(replacement);assert.equal((await a.decide(review)).status,400);
 }finally{await a.close();await b.close();}
});
test('pairing and guessing limits survive a new service instance; existing login migrates without breaking sessions',async()=>{
 const f=await fixture();try{
 const p=await f.start();for(let i=0;i<10;i++)await f.site('/api/device/verification','POST',{user_code:'ZZZZ-ZZZZ'});
 const limited=await f.site('/api/device/verification','POST',{user_code:p.user_code});assert.equal(limited.status,429);assert.equal(limited.headers.get('retry-after'),'600');
 const restarted=new Devices(f.store.db,{origin:'https://desk.example.test',workspace:()=>f.login.workspace(),now:f.clock});assert.throws(()=>restarted.limit('verify-ip','127.0.0.1',10,600000),e=>e.status===429);
 for(let i=1;i<10;i++)assert.equal((await f.request('/api/oauth/device_authorization','POST',{...client,device_uuid:randomUUID()})).status,200);assert.equal((await f.request('/api/oauth/device_authorization','POST',client)).status,429);
 f.advance(600001);assert.equal((await f.request('/api/oauth/device_authorization','POST',client)).status,200);
 }finally{await f.close();}
 const store=new Store();try{
 store.db.exec('CREATE TABLE login_credentials (id INTEGER PRIMARY KEY,username TEXT,salt TEXT,password_hash TEXT)');store.db.prepare('INSERT INTO login_credentials VALUES (1,?,?,?)').run('existing','salt','hash');
 const login=new Login(store.db),session=login.issue(true),workspace=login.workspace();assert.ok(workspace);assert.equal(login.find(session.token).username,'existing');
 const next=new Login(store.db);assert.equal(next.workspace(),workspace);assert.equal(next.find(session.token).workspaceId,workspace);
 store.db.exec('DELETE FROM login_sessions; DELETE FROM login_credentials');await next.setup('replacement','replacement test passphrase');assert.notEqual(next.workspace(),workspace);
 }finally{store.close();}
});

test('form-encoded RFC requests work; bearer credentials survive service restart; non-loopback HTTP fails closed',async()=>{
 const f=await fixture();try{
 const start=await fetch(f.base+'/api/oauth/device_authorization',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(client)});assert.equal(start.status,200);assert.equal(start.headers.get('cache-control'),'no-store');const p=await start.json();await f.decide(await f.review(p));f.advance(5000);
 const poll=await fetch(f.base+'/api/oauth/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:DEVICE_CLIENT_ID,grant_type:DEVICE_GRANT,device_code:p.device_code})});assert.equal(poll.status,200);const token=await poll.json();
 const restarted=new Devices(f.store.db,{origin:'https://desk.example.test',workspace:()=>f.login.workspace(),now:f.clock});assert.equal(restarted.credential(token.access_token).id,token.device_id);
 const insecure=new Devices(f.store.db,{origin:'http://192.168.1.10:8080',workspace:()=>f.login.workspace(),now:f.clock});assert.throws(()=>insecure.authorize(client),e=>e.status===503);assert.equal(insecure.credential(token.access_token),null);
 }finally{await f.close();}
});
