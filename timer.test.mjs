import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Store} from './lib/store.mjs';
import {createDesk} from './server.mjs';
test('Pomodoro deadlines alternate focus/break, preserve break on resume and complete exactly once',()=>{
 let now=1000000;const s=new Store(':memory:',()=>now);try{
 s.timer('pomodoro',{focusSeconds:60,breakSeconds:120,rounds:2},'Study');assert.equal(s.data.timerLabel,'Study');assert.equal(s.data.statusId,'focus');
 now+=60000;s.settle();assert.equal(s.data.timerPlan.phase,'break');assert.equal(s.data.statusId,'free');assert.equal(s.remaining(),120);
 now+=10000;s.timer('pause');assert.equal(s.remaining(),110);now+=100000;s.timer('resume');assert.equal(s.data.statusId,'free');assert.equal(s.data.timerPlan.phase,'break');
 now+=110000;s.settle();assert.equal(s.data.timerPlan.round,2);assert.equal(s.data.timerPlan.phase,'focus');assert.equal(s.data.statusId,'focus');
 now+=180000;s.settle();assert.equal(s.data.timerState,'completed');assert.equal(s.remaining(),0);assert.equal(s.data.statusId,'free');const rev=s.data.revision;s.settle();assert.equal(s.data.revision,rev);
 s.timer('start',100,'Read');assert.equal(s.data.timerPlan,null);assert.equal(s.data.timerLabel,'Read');s.timer('stop');assert.equal(s.data.timerLabel,'');
 }finally{s.close();}
});
test('Pomodoro catches up after downtime and rejects invalid settings without replacing a running timer',()=>{
 let now=1000000;const s=new Store(':memory:',()=>now);try{
 s.timer('pomodoro',{focusSeconds:60,breakSeconds:60,rounds:12},'Long session');now+=150000;s.settle();assert.equal(s.data.timerPlan.round,2);assert.equal(s.data.timerPlan.phase,'focus');assert.equal(s.remaining(),30);
 const before=JSON.stringify(s.data);for(const p of [{focusSeconds:0,breakSeconds:60,rounds:2},{focusSeconds:60,breakSeconds:0,rounds:2},{focusSeconds:60,breakSeconds:60,rounds:13}])assert.throws(()=>s.timer('pomodoro',p),e=>e.status===400);assert.equal(JSON.stringify(s.data),before);
 now+=86400000;s.settle();assert.equal(s.data.timerState,'completed');
 }finally{s.close();}
});
test('named timer and Pomodoro are shared through the protected API',async()=>{
 const d=createDesk({apiKey:'test',publicUrl:'https://desk.test'});await d.login.setup('project','a test-only timer passphrase');const token=d.login.issue(true).token;await new Promise(r=>d.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+d.server.address().port;
 try{const r=await fetch(base+'/api/timer/pomodoro',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({focusSeconds:1800,breakSeconds:600,rounds:3,label:'Exam preparation'})});assert.equal(r.status,200);const state=await r.json();assert.equal(state.timerLabel,'Exam preparation');assert.equal(state.timerPlan.focusSeconds,1800);assert.equal(state.timerPlan.breakSeconds,600);const second=await(await fetch(base+'/api/state',{headers:{Authorization:'Bearer '+token}})).json();assert.deepEqual(second.timerPlan,state.timerPlan);assert.equal(second.timerLabel,state.timerLabel);}finally{d.server.closeAllConnections();await new Promise(r=>d.server.close(r));}
});
