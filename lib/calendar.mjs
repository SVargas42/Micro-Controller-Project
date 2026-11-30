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
  this.store=store;this.fetch=fetchImpl;this.now=now;this.generation=0;this.inFlight=false;this.ranges=[];this.nextFetch=0;
  const saved=store.db.prepare('SELECT value FROM documents WHERE id=?').get('calendar');
  this.config=saved?JSON.parse(saved.value):{url:null,enabled:false};
  this.info={lastSyncAt:null,error:null,busy:null};
 }
 activeTitle(){
  const now=this.now(),d=this.store.data;
  if(!this.config.enabled||d.source!=='calendar'||['running','paused'].includes(d.timerState)||this.info.lastSyncAt===null||now-this.info.lastSyncAt>900000)return null;
  const active=this.ranges.filter(([start,end])=>start<=now&&now<end).sort((a,b)=>a[0]-b[0]||a[1]-b[1]||a[2].localeCompare(b[2]));
  return active[0]?.[2]||null;
 }
 summary(){return {configured:Boolean(this.config.url),enabled:this.config.enabled,...this.info,activeTitle:this.activeTitle()};}
 save(){this.store.db.prepare('INSERT OR REPLACE INTO documents VALUES (?,?)').run('calendar',JSON.stringify(this.config));}
 configure(value){const url=calendarUrl(value);this.generation++;this.config={url,enabled:false};this.ranges=[];this.nextFetch=0;this.info={lastSyncAt:null,error:null,busy:null};this.save();}
 setEnabled(value){if(typeof value!=='boolean')throw invalid('enabled must be boolean');if(value&&!this.config.url)throw invalid('Save a published calendar first.');this.config.enabled=value;this.save();}
 disconnect(){this.generation++;this.config={url:null,enabled:false};this.ranges=[];this.info={lastSyncAt:null,error:null,busy:null};this.save();}
 async sync(force=false){
  if(!this.config.url||this.inFlight)return;
  const now=this.now(),gen=this.generation;
  if(force||now>=this.nextFetch){
   this.inFlight=true;this.nextFetch=now+300000;
   try{
    const r=await this.fetch(this.config.url,{redirect:'error',signal:AbortSignal.timeout(10000),headers:{Accept:'text/calendar'}});
    if(!r.ok)throw Error();
    let size=0;const chunks=[];
    for await(const chunk of r.body){size+=chunk.length;if(size>2*1024*1024)throw Error();chunks.push(Buffer.from(chunk));}
    const ranges=await parseCalendar(Buffer.concat(chunks).toString('utf8'),now);
    if(gen!==this.generation)return;
    this.ranges=ranges;this.info.lastSyncAt=now;this.info.error=null;
   }catch{if(gen===this.generation)this.info.error='Calendar refresh failed. Check that the published ICS link is still available.';}
   finally{this.inFlight=false;}
  }
  if(gen!==this.generation)return;
  if(this.info.lastSyncAt===null||now-this.info.lastSyncAt>900000){this.info.busy=null;return;}
  const busy=this.ranges.some(([start,end])=>start<=now&&now<end);this.info.busy=busy;
  this.store.settle();
  const d=this.store.data,id=busy?'busy':'free';
  if(this.config.enabled&&d.source==='calendar'&&!['running','paused'].includes(d.timerState)&&d.statusId!==id)this.store.status(id,'calendar');
 }
}
