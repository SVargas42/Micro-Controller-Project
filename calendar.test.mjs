import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Calendar,calendarUrl,parseCalendar} from './lib/calendar.mjs';
import {Store} from './lib/store.mjs';
import {createDesk} from './server.mjs';
const url='https://outlook.office365.com/owa/calendar/private/calendar.ics';
const now=Date.parse('2026-11-30T15:30:00Z');
const event=(lines)=>'BEGIN:VEVENT\r\n'+lines.join('\r\n')+'\r\nEND:VEVENT';
const feed=(...events)=>'BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'+events.join('\r\n')+'\r\nEND:VCALENDAR\r\n';
const meeting=event(['UID:one','DTSTART:20261130T150000Z','DTEND:20261130T160000Z','SUMMARY:Private meeting']);
test('ICS respects recurring time zones, excluded dates, moved/cancelled instances, free and all-day events',async()=>{
 const recurring=event(['UID:weekly','DTSTART;TZID=America/Chicago:20261123T090000','DTEND;TZID=America/Chicago:20261123T100000','RRULE:FREQ=WEEKLY;COUNT=5']);
 assert.deepEqual(await parseCalendar(feed(recurring),now),[[Date.parse('2026-11-30T15:00:00Z'),Date.parse('2026-11-30T16:00:00Z'),'Scheduled event']]);
 assert.deepEqual(await parseCalendar(feed(recurring.replace('RRULE:','EXDATE;TZID=America/Chicago:20261130T090000\r\nRRULE:')),now),[]);
 const override=event(['UID:weekly','RECURRENCE-ID;TZID=America/Chicago:20261130T090000','DTSTART;TZID=America/Chicago:20261130T110000','DTEND;TZID=America/Chicago:20261130T120000']);
 const moved=await parseCalendar(feed(recurring,override),now);assert.equal(moved.length,1);assert.equal(moved[0][0],Date.parse('2026-11-30T17:00:00Z'));
 assert.deepEqual(await parseCalendar(feed(recurring,override.replace('DTSTART;','STATUS:CANCELLED\r\nDTSTART;')),now),[]);
 for(const prop of ['STATUS:CANCELLED','TRANSP:TRANSPARENT','X-MICROSOFT-CDO-BUSYSTATUS:FREE'])assert.deepEqual(await parseCalendar(feed(meeting.replace('SUMMARY:',prop+'\r\nSUMMARY:')),now),[]);
 assert.deepEqual(await parseCalendar(feed(event(['UID:day','DTSTART;VALUE=DATE:20261130','DTEND;VALUE=DATE:20261201'])),now),[]);
 await assert.rejects(()=>parseCalendar('<html>sign in</html>',now));
});
test('calendar transitions, overrides, refresh failures, persistence and disconnect do not leak event data',async()=>{
 let clock=now,fail=false,calls=0;const store=new Store();const options={now:()=>clock,fetchImpl:async()=>{calls++;if(fail)throw Error('secret URL');return new Response(feed(meeting));}};const c=new Calendar(store,options);
 try{
 c.configure(url);await c.sync();assert.equal(c.summary().busy,true);assert.equal(store.data.statusId,'free');
 c.setEnabled(true);store.data.source='calendar';await c.sync();assert.equal(store.data.statusId,'busy');assert.equal(calls,1);
 store.status('focus');await c.sync();assert.equal(store.data.statusId,'focus');
 store.data.source='calendar';store.timer('start',60);store.data.source='calendar';await c.sync();assert.equal(store.data.statusId,'focus');
 store.timer('stop');store.data.source='calendar';clock=Date.parse('2026-11-30T16:00:00Z');await c.sync();assert.equal(store.data.statusId,'free');
 store.status('busy','calendar');fail=true;clock+=16*60000;await c.sync();assert.equal(c.summary().busy,null);assert.equal(store.data.statusId,'busy');assert.ok(c.summary().error);assert.ok(!JSON.stringify(c.summary()).includes('secret'));
 const restored=new Calendar(store,options);assert.equal(restored.summary().configured,true);assert.equal(restored.summary().enabled,true);assert.equal(restored.summary().lastSyncAt,null);
 c.disconnect();assert.equal(c.summary().configured,false);assert.ok(!store.db.prepare('SELECT value FROM documents WHERE id=?').get('calendar').value.includes(url));
 }finally{store.close();}
});
test('calendar URLs reject internal hosts, redirects, and unsupported origins; API protects link and device role',async()=>{
 for(const value of ['http://outlook.office365.com/a.ics','https://127.0.0.1/a.ics','https://metadata.google.internal/a.ics','https://outlook.office365.com.evil.test/a.ics','https://user:pass@outlook.office365.com/a.ics','https://outlook.office365.com/a.html'])assert.throws(()=>calendarUrl(value));
 const d=createDesk({apiKey:'setup-test',deviceKey:'device-test',publicUrl:'https://desk.test',calendarOptions:{now:()=>now,fetchImpl:async(u,opts)=>{assert.equal(opts.redirect,'error');return new Response(feed(meeting));}}});
 await d.login.setup('project','a private test passphrase');const token=d.login.issue(true).token;await new Promise(r=>d.server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+d.server.address().port;
 const req=(path,method='GET',body,key=token)=>fetch(base+'/api'+path,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
 try{
 assert.equal((await req('/calendar','PUT',{url},'device-test')).status,403);
 assert.equal((await req('/calendar','PUT',{url})).status,200);
 const r=await req('/calendar/mode','PUT',{enabled:true});assert.equal(r.status,200);const s=await r.json();assert.equal(s.statusId,'busy');assert.equal(s.source,'calendar');assert.equal(s.message,'Private meeting');assert.equal(s.manualMessage,'Ready when you are.');assert.ok(!JSON.stringify(s).includes('SUMMARY'));
 const device=await(await req('/state','GET',undefined,'device-test')).json();assert.equal(device.calendar.busy,true);assert.ok(!JSON.stringify(device).includes(url));
 await req('/state/status','PUT',{statusId:'free'});await d.calendar.sync();assert.equal(d.store.data.statusId,'free');
 await req('/calendar','DELETE');assert.equal(d.store.data.source,'manual');assert.equal(d.calendar.summary().configured,false);
 }finally{d.server.closeAllConnections();await new Promise(r=>d.server.close(r));}
});
import {setTimeout as delay} from 'node:timers/promises';

test('multiple calendars merge availability, describe event duration, persist refresh interval and hide private links',async()=>{
 let clock=now,calls=0;
 const second=url.replace('/private/','/second/');
 const later=event(['UID:two','DTSTART:20261130T155000Z','DTEND:20261130T163000Z','SUMMARY:Planning']);
 const store=new Store();const options={now:()=>clock,fetchImpl:async u=>{calls++;return new Response(feed(u===url?meeting:later));}};
 try{
  const c=new Calendar(store,options);c.add(url,'Work');c.add(second,'Classes');c.setEnabled(true);store.data.source='calendar';
  assert.equal(c.summary().refreshMinutes,5);c.setRefresh(1);await c.sync();assert.equal(calls,2);
  const summary=c.summary();assert.equal(summary.calendars.length,2);assert.equal(summary.activeEvent.title,'Private meeting');assert.equal(summary.activeEvent.durationSec,3600);assert.equal(summary.activeEvent.remainingSec,1800);assert.equal(summary.activeEvent.busyUntil,Date.parse('2026-11-30T16:30:00Z'));assert.equal(summary.activeEvent.calendarName,'Work');assert.ok(!JSON.stringify(summary).includes('/private/'));
  clock+=59000;await c.sync();assert.equal(calls,2);clock+=1000;await c.sync();assert.equal(calls,4);
  const restored=new Calendar(store,options);assert.equal(restored.summary().refreshMinutes,1);assert.equal(restored.summary().calendars.length,2);
  assert.throws(()=>c.setRefresh(0));assert.throws(()=>c.setRefresh(60));assert.throws(()=>c.add(url,'Duplicate'));assert.throws(()=>c.add(second,''));
  c.remove(c.summary().calendars[0].id);await c.sync();assert.equal(c.summary().busy,false);assert.equal(store.data.statusId,'free');
  clock=Date.parse('2026-11-30T16:00:00Z');await c.sync();assert.equal(c.activeTitle(),'Planning');
  c.remove(c.summary().calendars[0].id);assert.equal(c.summary().configured,false);assert.equal(c.summary().enabled,false);
 }finally{store.close();}
});

test('legacy calendar migration and partial feed failures preserve valid events without exposing URLs',async()=>{
 const store=new Store();try{
  store.db.prepare('INSERT OR REPLACE INTO documents VALUES (?,?)').run('calendar',JSON.stringify({url,enabled:true}));
  const c=new Calendar(store,{now:()=>now,fetchImpl:async u=>{if(u!==url)throw Error(u);return new Response(feed(meeting));}});
  assert.equal(c.summary().calendars.length,1);c.add(url.replace('/private/','/offline/'),'Offline');store.data.source='calendar';await c.sync();
  assert.equal(c.summary().busy,true);assert.equal(c.activeTitle(),'Private meeting');assert.ok(c.summary().error);assert.ok(!JSON.stringify(c.summary()).includes('/offline/'));assert.equal(c.summary().calendars[1].lastSyncAt,null);
  c.setRefresh(10);assert.ok(!store.db.prepare('SELECT value FROM documents WHERE id=?').get('calendar').value.includes('"url":null'));
 }finally{store.close();}
});

test('calendar management API validates intervals and denies read-only devices',async()=>{
 const d=createDesk({apiKey:'setup',deviceKey:'readonly',publicUrl:'https://desk.test',calendarOptions:{now:()=>now,fetchImpl:async()=>new Response(feed(meeting))}});
 await d.login.setup('project','a private testing passphrase');const token=d.login.issue(true).token;await new Promise(r=>d.server.listen(0,'127.0.0.1',r));
 const req=(path,method,body,key=token)=>fetch('http://127.0.0.1:'+d.server.address().port+'/api'+path,{method,headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
 try{
  assert.equal((await req('/calendars','POST',{name:'Work',url},'readonly')).status,403);
  assert.equal((await req('/calendar/settings','PUT',{refreshMinutes:1},'readonly')).status,403);
  const added=await req('/calendars','POST',{name:'Work',url});assert.equal(added.status,201);const data=await added.json();assert.equal(data.calendars[0].name,'Work');assert.ok(!JSON.stringify(data).includes(url));
  assert.equal((await req('/calendar/settings','PUT',{refreshMinutes:3})).status,400);
  assert.equal((await(await req('/calendar/settings','PUT',{refreshMinutes:15})).json()).refreshMinutes,15);
  assert.equal((await req('/calendars/'+data.calendars[0].id,'DELETE',{},'readonly')).status,403);
  assert.equal((await req('/calendars/'+data.calendars[0].id,'DELETE',{})).status,200);
 }finally{d.server.closeAllConnections();await new Promise(r=>d.server.close(r));}
});
test('background scheduler updates event title/status without Refresh now and preserves manual message/Pomodoro',async()=>{
 let clock=Date.parse('2026-11-30T14:59:59Z'),calls=0;
 const d=createDesk({apiKey:'test',publicUrl:'https://desk.test',tickMs:20,calendarOptions:{now:()=>clock,fetchImpl:async()=>{calls++;return new Response(feed(meeting));}}});
 const snapshot=async()=>{const token=d.login.issue(true).token;return (await fetch('http://127.0.0.1:'+d.server.address().port+'/api/state',{headers:{Authorization:'Bearer '+token}})).json();};
 await d.login.setup('project','testing a private passphrase');await new Promise(r=>d.server.listen(0,'127.0.0.1',r));
 try{
 d.store.message('Back soon');d.calendar.configure(url);d.calendar.setEnabled(true);d.store.data.source='calendar';await d.calendar.sync();
 assert.equal((await snapshot()).message,'Back soon');clock=now;
 const until=Date.now()+2000;while(d.store.data.statusId!=='busy'&&Date.now()<until)await delay(20);
 const busy=await snapshot();assert.equal(busy.statusId,'busy');assert.equal(busy.message,'Private meeting');assert.equal(busy.calendar.activeTitle,'Private meeting');assert.equal(busy.manualMessage,'Back soon');assert.equal(busy.timerState,'idle');assert.equal(busy.remaining,1500);
 d.store.timer('start',60);const focus=await snapshot();assert.equal(focus.message,'Back soon');assert.equal(focus.calendar.activeTitle,null);assert.equal(focus.statusId,'focus');
 d.store.timer('stop');d.store.data.source='calendar';clock=Date.parse('2026-11-30T16:00:00Z');const end=Date.now()+2000;while(d.store.data.statusId!=='free'&&Date.now()<end)await delay(20);
 const free=await snapshot();assert.equal(free.statusId,'free');assert.equal(free.message,'Back soon');assert.equal(free.calendar.activeTitle,null);assert.ok(calls>=2);
 assert.ok(!d.store.db.prepare('SELECT value FROM documents WHERE id=?').get('desk').value.includes('Private meeting'));
 }finally{d.server.closeAllConnections();await new Promise(r=>d.server.close(r));}
});
test('event titles are bounded plain text, overlaps choose earliest event and overrides supply their own title',async()=>{
 const ranges=await parseCalendar(feed(meeting.replace('Private meeting','a'.repeat(60))),now);assert.equal(ranges[0][2].length,40);
 const store=new Store();try{const c=new Calendar(store,{now:()=>now});c.configure(url);c.setEnabled(true);c.info.lastSyncAt=now;c.ranges=[[now-1000,now+2000,'Later'],[now-2000,now+1000,'Earlier']];store.data.source='calendar';assert.equal(c.activeTitle(),'Earlier');store.status('busy');assert.equal(c.activeTitle(),null);}finally{store.close();}
});
