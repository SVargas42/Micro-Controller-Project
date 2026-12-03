import {randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
const invalid=message=>Object.assign(Error(message),{status:400});
export function calendarUrl(value){
 let u;try{u=new URL(value);}catch{throw invalid('Enter the published Outlook ICS link.');}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!['outlook.office365.com','outlook.office.com','outlook.live.com'].includes(u.hostname)||!u.pathname.toLowerCase().endsWith('.ics'))throw invalid('Use an HTTPS published .ics link from Outlook (office365.com, office.com or live.com).');
 return u.href;
}
export function parseCalendar(text,now){return new Promise((resolve,reject)=>{
 const worker=new Worker(new URL('./calendar-worker.mjs',import.meta.url),{workerData:{text,now},resourceLimits:{maxOldGenerationSizeMb:64}});
 const timer=setTimeout(()=>{worker.terminate();reject(Error('Calendar processing timed out.'));},5000);
 const done=()=>{clearTimeout(timer);worker.terminate();};
 worker.once('message',result=>{done();result.error?reject(Error('Calendar could not be read. Check the ICS link.')):resolve(result.ranges);});
 worker.once('error',()=>{done();reject(Error('Calendar could not be read.'));});
 worker.once('exit',code=>{if(code!==0){clearTimeout(timer);reject(Error('Calendar could not be read.'));}});
});}
export class Calendar {
 constructor(store,{fetchImpl=fetch,now=()=>Date.now()}={}){
  this.store=store;this.fetch=fetchImpl;this.now=now;this.generation=0;this.inFlight=false;this.ranges=[];this.nextFetch=0;this.feeds=new Map();
  const saved=store.db.prepare('SELECT value FROM documents WHERE id=?').get('calendar');
  this.config=saved?JSON.parse(saved.value):{enabled:false};
  this.config.calendars??=this.config.url?[{id:randomUUID(),name:'Outlook calendar',url:this.config.url}]:[];
  delete this.config.url;this.config.refreshMinutes??=5;
  this.info={lastSyncAt:null,error:null,busy:null};
 }
 freshness(){return Math.max(900000,this.config.refreshMinutes*120000);}
 activeEvent(){
  const now=this.now(),d=this.store.data;
  if(!this.config.enabled||d.source!=='calendar'||['running','paused'].includes(d.timerState)||this.info.lastSyncAt===null||now-this.info.lastSyncAt>this.freshness())return null;
  const active=this.ranges.filter(([start,end])=>start<=now&&now<end).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2].localeCompare(b[2]));
  if(!active.length)return null;
  let busyUntil=active[0][1];
  for(const [start,end] of [...this.ranges].sort((a,b)=>a[0]-b[0]))if(start<=busyUntil&&end>busyUntil)busyUntil=end;
  const [startsAt,endsAt,title,calendarName]=active[0];
  return {title,startsAt,endsAt,durationSec:Math.round((endsAt-startsAt)/1000),remainingSec:Math.ceil((endsAt-now)/1000),busyUntil,calendarName:calendarName||'Outlook calendar',serverTime:now};
 }
 activeTitle(){return this.activeEvent()?.title||null;}
 summary(){return {configured:this.config.calendars.length>0,enabled:this.config.enabled,refreshMinutes:this.config.refreshMinutes,calendars:this.config.calendars.map(({id,name})=>({id,name,...(this.feeds.get(id)?.info||{lastSyncAt:null,error:null})})),...this.info,activeTitle:this.activeTitle(),activeEvent:this.activeEvent()};}
 save(){this.store.db.prepare('INSERT OR REPLACE INTO documents VALUES (?,?)').run('calendar',JSON.stringify(this.config));}
 resetCache(){this.generation++;this.ranges=[];this.feeds.clear();this.nextFetch=0;this.info={lastSyncAt:null,error:null,busy:null};}
 configure(value){const url=calendarUrl(value);this.resetCache();this.config.calendars=[{id:randomUUID(),name:'Outlook calendar',url}];this.config.enabled=false;this.save();}
 add(value,label){const url=calendarUrl(value);const name=typeof label==='string'?label.trim():'';if(!name||Array.from(name).length>40||/[\u0000-\u001f\u007f]/.test(name))throw invalid('Use a calendar name of 1–40 characters.');if(this.config.calendars.length>=5)throw invalid('Connect up to 5 calendars.');if(this.config.calendars.some(c=>c.url===url))throw invalid('This calendar is already connected.');this.resetCache();this.config.calendars.push({id:randomUUID(),name,url});this.save();}
 remove(id){if(!this.config.calendars.some(c=>c.id===id))throw Object.assign(Error('Calendar not found'),{status:404});this.resetCache();this.config.calendars=this.config.calendars.filter(c=>c.id!==id);if(!this.config.calendars.length)this.config.enabled=false;this.save();}
 setRefresh(minutes){if(![1,2,5,10,15].includes(minutes))throw invalid('Choose a refresh interval of 1, 2, 5, 10 or 15 minutes.');this.config.refreshMinutes=minutes;this.nextFetch=0;this.save();}
 setEnabled(value){if(typeof value!=='boolean')throw invalid('enabled must be boolean');if(value&&!this.config.calendars.length)throw invalid('Save a published calendar first.');this.config.enabled=value;this.save();}
 disconnect(){this.resetCache();this.config.calendars=[];this.config.enabled=false;this.save();}
 async sync(force=false){
  if(!this.config.calendars.length||this.inFlight)return;
  const now=this.now(),gen=this.generation;
  if(force||now>=this.nextFetch){
   this.inFlight=true;this.nextFetch=now+this.config.refreshMinutes*60000;
   try{
    for(const calendar of [...this.config.calendars]){
     try{
      const r=await this.fetch(calendar.url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'text/calendar'}});if(!r.ok)throw Error();
      let size=0;const chunks=[];for await(const chunk of r.body){size+=chunk.length;if(size>2*1024*1024)throw Error();chunks.push(Buffer.from(chunk));}
      const ranges=await parseCalendar(Buffer.concat(chunks).toString('utf8'),now);if(gen!==this.generation)return;
      this.feeds.set(calendar.id,{ranges:ranges.map(r=>[...r,calendar.name]),info:{lastSyncAt:now,error:null}});
     }catch{if(gen!==this.generation)return;const previous=this.feeds.get(calendar.id);this.feeds.set(calendar.id,{ranges:previous?.ranges||[],info:{lastSyncAt:previous?.info.lastSyncAt??null,error:'Refresh failed. Check the published link.'}});}
    }
    if(gen!==this.generation)return;
    const feeds=[...this.feeds.values()];const times=feeds.map(f=>f.info.lastSyncAt).filter(t=>t!==null);
    this.ranges=feeds.filter(f=>f.info.lastSyncAt!==null&&now-f.info.lastSyncAt<=this.freshness()).flatMap(f=>f.ranges);
    this.info.lastSyncAt=times.length?Math.max(...times):null;
    this.info.error=feeds.some(f=>f.info.error)?'One or more calendars could not refresh. Check their connections.':null;
   }finally{this.inFlight=false;}
  }
  if(gen!==this.generation)return;
  if(this.feeds.size)this.ranges=[...this.feeds.values()].filter(f=>f.info.lastSyncAt!==null&&now-f.info.lastSyncAt<=this.freshness()).flatMap(f=>f.ranges);
  if(this.info.lastSyncAt===null||now-this.info.lastSyncAt>this.freshness()){this.info.busy=null;return;}
  const busy=this.ranges.some(([start,end])=>start<=now&&now<end);this.info.busy=busy;
  this.store.settle();const d=this.store.data,id=busy?'busy':'free';
  if(this.config.enabled&&d.source==='calendar'&&!['running','paused'].includes(d.timerState)&&d.statusId!==id)this.store.status(id,'calendar');
 }
}
