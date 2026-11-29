import {DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
export class Store {
 constructor(file=':memory:',now=()=>Date.now()){
  this.now=now;this.db=new DatabaseSync(file);this.db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS documents (id TEXT PRIMARY KEY,value TEXT NOT NULL)');
  const saved=this.db.prepare('SELECT value FROM documents WHERE id=?').get('desk');
  this.data=saved?JSON.parse(saved.value):{statuses:[{id:'free',label:'Free',color:'#22C55E',builtIn:true},{id:'busy',label:'Busy',color:'#EF4444',builtIn:true},{id:'focus',label:'Focus',color:'#8B5CF6',builtIn:true}],statusId:'free',message:'Ready when you are.',timerEndsAt:0,timerDurationSec:1500,timerRemainingSec:1500,timerState:'idle',timerSessionId:0,source:'manual',updatedAt:0,revision:0};this.save();
 }
 save(){this.data.updatedAt=Math.floor(this.now()/1000);this.data.revision++;this.db.prepare('INSERT OR REPLACE INTO documents VALUES (?,?)').run('desk',JSON.stringify(this.data));}
 settle(){const d=this.data;if(d.timerState==='running'&&this.now()>=d.timerEndsAt*1000){d.timerState='completed';d.timerEndsAt=0;d.timerRemainingSec=0;d.statusId='free';this.save();}}
 remaining(){const d=this.data;return d.timerState==='running'?Math.max(0,Math.ceil(d.timerEndsAt-this.now()/1000)):d.timerRemainingSec;}
 snapshot(teams,device){this.settle();const d=this.data;return {...d,status:d.statuses.find(s=>s.id===d.statusId),statuses:undefined,remaining:this.remaining(),serverTime:this.now()/1000,teams,device};}
 status(id,source='manual'){if(!this.data.statuses.some(s=>s.id===id))throw Object.assign(Error('Unknown status'),{status:404});this.data.statusId=id;this.data.source=source;this.save();}
 message(text){if(typeof text!=='string'||Array.from(text).length>40)throw Object.assign(Error('Message must be at most 40 characters'),{status:400});this.data.message=text;this.save();}
 add(label,color){if(typeof label!=='string'||!label.trim()||Array.from(label.trim()).length>16||typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw Object.assign(Error('Use a label of 1–16 characters and a #RRGGBB color'),{status:400});if(this.data.statuses.some(s=>s.label.toLowerCase()===label.trim().toLowerCase()))throw Object.assign(Error('Use a unique status name'),{status:400});if(this.data.statuses.filter(s=>!s.builtIn).length>=10)throw Object.assign(Error('Maximum 10 custom statuses'),{status:400});const s={id:randomUUID(),label:label.trim(),color,builtIn:false};this.data.statuses.push(s);this.save();return s;}
 remove(id){const s=this.data.statuses.find(s=>s.id===id);if(!s)throw Object.assign(Error('Status not found'),{status:404});if(s.builtIn)throw Object.assign(Error('Built-in statuses cannot be deleted'),{status:403});this.data.statuses=this.data.statuses.filter(s=>s.id!==id);if(this.data.statusId===id){this.data.statusId='free';this.data.source='manual';}this.save();}
 timer(action,seconds){this.settle();const d=this.data;if(action==='start'){if(!Number.isInteger(seconds)||seconds<1||seconds>7200)throw Object.assign(Error('Timer must be 1–7200 seconds'),{status:400});d.timerDurationSec=d.timerRemainingSec=seconds;d.timerEndsAt=this.now()/1000+seconds;d.timerState='running';d.timerSessionId++;d.statusId='focus';d.source='manual';}
  else if(action==='pause'){d.timerRemainingSec=this.remaining();d.timerEndsAt=0;if(d.timerState==='running')d.timerState='paused';}
  else if(action==='resume'){if(d.timerState==='paused'&&d.timerRemainingSec>0){d.timerEndsAt=this.now()/1000+d.timerRemainingSec;d.timerState='running';d.statusId='focus';d.source='manual';}}
  else if(action==='stop'||action==='reset'){d.timerState='idle';d.timerEndsAt=0;d.timerRemainingSec=d.timerDurationSec;if(d.statusId==='focus')d.statusId='free';}
  else throw Object.assign(Error('Unknown timer action'),{status:400});this.save();}
 close(){this.db.close();}
}
