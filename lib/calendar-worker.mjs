import {parentPort,workerData} from 'node:worker_threads';
import ical from 'node-ical';
// Parsing and recurrence expansion run off the server thread with a bounded lifetime.
try {
 const {text,now}=workerData;
 if(!/^BEGIN:VCALENDAR\s*$/m.test(text)||!/^END:VCALENDAR\s*$/m.test(text))throw Error('Not an ICS calendar');
 const events=ical.sync.parseICS(text),ranges=[];
 for(const event of Object.values(events)){
  if(event.type!=='VEVENT'||event.recurrenceid)continue;
  const instances=ical.expandRecurringEvent(event,{from:new Date(now),to:new Date(now+86400000),expandOngoing:true,maxIterations:10000});
  for(const instance of instances){
   const e=instance.event;
   if(instance.isFullDay||e.status==='CANCELLED'||e.transparency==='TRANSPARENT'||e['MICROSOFT-CDO-BUSYSTATUS']==='FREE')continue;
   const start=Number(instance.start),end=Number(instance.end);
   const raw=typeof instance.summary==='string'?instance.summary:instance.summary?.val;
   const title=Array.from((typeof raw==='string'?raw:'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim()).slice(0,40).join('');
   if(Number.isFinite(start)&&Number.isFinite(end)&&end>start&&end>now)ranges.push([start,end,title||'Scheduled event']);
  }
 }
 parentPort.postMessage({ranges});
}catch{parentPort.postMessage({error:true});}
