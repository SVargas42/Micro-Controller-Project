import {test} from 'node:test';import assert from 'node:assert/strict';
import {createDesk} from './server.mjs';import {Store} from './lib/store.mjs';import {Login} from './lib/auth.mjs';
const setupKey='test-bootstrap-only',password='a shared test passphrase';
async function fixture(){const desk=createDesk({apiKey:setupKey,deviceKey:'test-device',publicUrl:'https://desk.example.org'});await new Promise(r=>desk.server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${desk.server.address().port}`;return {...desk,call:(path,body,headers={},method=body===undefined?'GET':'POST')=>fetch(base+'/api'+path,{method,headers:{'Content-Type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})}),close:async()=>{desk.server.closeAllConnections();await new Promise(r=>desk.server.close(r));}};}
test('one-time setup, browser cookie, CSRF, remembered session and logout revocation',async()=>{const f=await fixture();try{
 assert.equal((await(await f.call('/auth/status')).json()).setupRequired,true);
 assert.equal((await f.call('/auth/setup',{setupKey:'bad',username:'team',password})).status,401);
 assert.equal((await f.call('/auth/setup',{setupKey,username:'team',password:'short'})).status,400);
 assert.equal((await f.call('/auth/setup',{setupKey,username:'team',password},{Origin:'https://evil.example'})).status,403);
 const setup=await f.call('/auth/setup',{setupKey,username:'team',password,remember:true},{Origin:'https://desk.example.org'});assert.equal(setup.status,200);const data=await setup.json();assert.ok(!data.token);const setCookie=setup.headers.get('set-cookie');assert.match(setCookie,/__Host-desk_session=/);assert.match(setCookie,/HttpOnly/);assert.match(setCookie,/Secure/);assert.match(setCookie,/SameSite=Lax/);assert.match(setCookie,/Max-Age=259(?:2000|1999)/);const cookie=setCookie.split(';')[0];
 assert.equal((await(await f.call('/auth/status')).json()).setupRequired,false);assert.equal((await f.call('/auth/setup',{setupKey,username:'other',password})).status,409);
 const session=await(await f.call('/auth/session',undefined,{Cookie:cookie})).json();assert.equal(session.username,'team');assert.equal(session.csrf,data.csrf);
 assert.equal((await f.call('/state/message',{message:'test'},{Cookie:cookie},'PUT')).status,403);
 assert.equal((await f.call('/state/message',{message:'test'},{Cookie:cookie,'X-CSRF-Token':data.csrf,Origin:'https://evil.example'},'PUT')).status,403);
 assert.equal((await f.call('/state/message',{message:'signed in'},{Cookie:cookie,'X-CSRF-Token':data.csrf,Origin:'https://desk.example.org'},'PUT')).status,200);
 const stored=f.store.db.prepare('SELECT password_hash FROM login_credentials').get();assert.ok(!stored.password_hash.includes(password));
 const out=await f.call('/auth/logout',{}, {Cookie:cookie,'X-CSRF-Token':data.csrf});assert.equal(out.status,200);assert.equal((await f.call('/state',undefined,{Cookie:cookie})).status,401);
}finally{await f.close();}});
test('native sign-in receives revocable bearer session, legacy/device keys stay read-only',async()=>{const f=await fixture();try{await f.login.setup('team',password);
 assert.equal((await f.call('/auth/login',{username:'team',password:'incorrect'})).status,401);
 const r=await f.call('/auth/login',{username:'TEAM',password,remember:true},{'X-Desk-Client':'mobile'});const session=await r.json();assert.equal(r.status,200);assert.ok(session.token);assert.equal(r.headers.get('set-cookie'),null);const h={Authorization:'Bearer '+session.token};
 assert.equal((await f.call('/state/message',{message:'from phone'},h,'PUT')).status,200);
 assert.equal((await f.call('/state/message',{message:'forbidden'},{Authorization:'Bearer '+setupKey},'PUT')).status,403);
 assert.equal((await f.call('/auth/session',undefined,{Authorization:'Bearer test-device'})).status,403);
 assert.equal((await f.call('/device/heartbeat',{}, {Authorization:'Bearer test-device'})).status,200);
 await f.call('/auth/logout',{},h);assert.equal((await f.call('/state',undefined,h)).status,401);
}finally{await f.close();}});
test('session expiration and stored credentials survive a new auth instance',async()=>{const store=new Store();let now=Date.now();const a=new Login(store.db,{now:()=>now});try{await a.setup('team',password);const short=a.issue(false),long=a.issue(true);const b=new Login(store.db,{now:()=>now});assert.equal(await b.verify('team',password),'team');assert.ok(b.find(short.token));now+=13*3600000;assert.equal(b.find(short.token),null);assert.ok(b.find(long.token));now+=31*86400000;assert.equal(b.find(long.token),null);}finally{store.close();}});
test('sign-in throttling rejects repeated attempts before password work',()=>{const s=new Store(),a=new Login(s.db);try{for(let i=0;i<10;i++)a.rate('test-ip');assert.throws(()=>a.rate('test-ip'),e=>e.status===429);assert.doesNotThrow(()=>a.rate('different-ip'));}finally{s.close();}});
