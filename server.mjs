import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {networkInterfaces} from 'node:os';
import QRCode from 'qrcode';
import {Store} from './lib/store.mjs';
import {Teams} from './lib/teams.mjs';
import {Calendar} from './lib/calendar.mjs';
import {Devices} from './lib/devices.mjs';
import {Login,compare} from './lib/auth.mjs';
const root=dirname(fileURLToPath(import.meta.url));
const equal=(a,b)=>typeof a==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export function createDesk(options={}){
 const apiKey=options.apiKey||process.env.API_KEY;if(!apiKey)throw Error('API key is required');
 const publicUrl=new URL(options.publicUrl||process.env.PUBLIC_URL||'http://localhost:8080');
 if(!['http:','https:'].includes(publicUrl.protocol)||publicUrl.username||publicUrl.password||publicUrl.search||publicUrl.hash||publicUrl.pathname!=='/')throw Error('PUBLIC_URL must be a plain HTTP(S) origin');
 const store=new Store(options.dbPath||':memory:',options.now);
 const cfg=options.msConfig||{tenant:process.env.MS_TENANT_ID,clientId:process.env.MS_CLIENT_ID,secret:process.env.MS_CLIENT_SECRET,redirect:process.env.MS_REDIRECT_URI||`${publicUrl.origin}/auth/microsoft/callback`};
 if(cfg.clientId&&new URL(cfg.redirect).origin!==publicUrl.origin)throw Error('Microsoft redirect origin must match PUBLIC_URL');
 const teams=new Teams(cfg,store,options.teamsOptions);const login=new Login(store.db,{now:options.authNow});let lastSeen=0;
 const calendar=new Calendar(store,options.calendarOptions);
 const devices=new Devices(store.db,{origin:publicUrl.origin,workspace:()=>login.workspace(),now:options.deviceNow});
 const cookieName=publicUrl.protocol==='https:'?'__Host-desk_session':'desk_session';
 const cookieOptions={httpOnly:true,secure:publicUrl.protocol==='https:',sameSite:'lax',path:'/'};
 const cookieToken=req=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 const bearer=req=>(req.headers.authorization||'').startsWith('Bearer ')?req.headers.authorization.slice(7):null;
 function sameOrigin(req,res,next){if((req.headers.origin&&req.headers.origin!==publicUrl.origin)||req.headers['sec-fetch-site']==='cross-site')return res.status(403).json({error:'Use the project website to sign in.'});next();}
 const app=express();app.disable('x-powered-by');app.set('trust proxy','loopback');
 app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");res.setHeader('Cache-Control','no-store');next();});
 app.use(express.json({limit:'4kb'}));app.use(express.urlencoded({extended:false,limit:'4kb'}));const tries=new Map();
 function auth(req,res,next){const token=bearer(req),browserToken=cookieToken(req),session=login.find(token||browserToken);if(session){req.role='control';req.session=session;req.sessionToken=token||browserToken;if(!token&&!['GET','HEAD'].includes(req.method)){if(req.headers.origin&&req.headers.origin!==publicUrl.origin)return res.status(403).json({error:'Invalid request origin'});if(!compare(req.headers['x-csrf-token'],session.csrf))return res.status(403).json({error:'Session check failed. Reload the page.'});}return next();}const deviceKey=options.deviceKey||process.env.DEVICE_KEY;if(token&&((deviceKey&&equal(token,deviceKey))||equal(token,apiKey))){req.role='device';return next();}const ip=req.socket.remoteAddress,now=Date.now();let record=tries.get(ip);if(!record||now-record.at>60000){record={at:now,count:0};tries.set(ip,record);}record.count++;if(tries.size>1000)for(const [k,v]of tries)if(now-v.at>60000)tries.delete(k);res.status(record.count>30?429:401).json({error:'Please sign in to continue.'});}
 const control=(req,res,next)=>req.role==='control'?next():res.status(403).json({error:'Read-only device key'});
 function snapshot(){const paired=devices.connection();const state=store.snapshot(teams.summary(),{connected:paired.connected||(lastSeen>0&&Date.now()-lastSeen<10000),lastSeenAt:Math.max(lastSeen,paired.lastSeenAt??0)||null});return {...state,manualMessage:state.message,message:calendar.activeTitle()||state.message,calendar:calendar.summary()};}
 app.get('/api/health',(req,res)=>res.json({ok:true,version:'2.3.1'}));
 app.get('/api/config',(req,res)=>res.json({publicUrl:publicUrl.origin,teamsConfigured:teams.info.configured}));
 app.get('/api/auth/status',(req,res)=>res.json({setupRequired:!login.configured()}));
 function sendSession(req,res){const session=login.issue(req.body.remember!==false),native=req.headers['x-desk-client']==='mobile';if(!native)res.cookie(cookieName,session.token,{...cookieOptions,...(req.body.remember!==false?{maxAge:session.expires-Date.now()}: {})});res.json({username:login.find(session.token).username,csrf:session.csrf,expires:session.expires,...(native?{token:session.token}:{})});}
 app.post('/api/auth/setup',sameOrigin,async(req,res,next)=>{try{login.rate(req.ip);if(login.configured())return res.status(409).json({error:'Project login is already configured.'});if(!compare(req.body?.setupKey,apiKey))return res.status(401).json({error:'Setup code is incorrect.'});await login.setup(req.body?.username,req.body?.password);sendSession(req,res);}catch(e){next(e);}});
 app.post('/api/auth/login',sameOrigin,async(req,res,next)=>{try{login.rate(req.ip);await login.verify(req.body?.username,req.body?.password);sendSession(req,res);}catch(e){next(e);}});
 app.get('/auth/microsoft/callback',async(req,res)=>{try{const cookie=(req.headers.cookie||'').split('; ').find(v=>v.startsWith('desk_oauth='))?.slice(11);await teams.finish(req.query.state,req.query.code,cookie);res.clearCookie('desk_oauth',{path:'/auth/microsoft',sameSite:'lax',httpOnly:true,secure:publicUrl.protocol==='https:'});res.redirect('/?teams=connected');}catch{res.status(400).type('text').send('Microsoft sign-in failed or expired. Return to the controller and reconnect. Check Entra redirect URI and consent.');}});
 // Device credentials are accepted only by this read-only route, never by controller auth.
 app.post('/api/oauth/device_authorization',(req,res,next)=>{try{devices.limit('issue-global','all',200,300000);devices.limit('issue-ip',req.ip,10,300000);res.json(devices.authorize(req.body));}catch(e){next(e);}});
 app.post('/api/oauth/token',(req,res,next)=>{try{devices.limit('poll-global','all',3000,60000);devices.limit('poll-ip',req.ip,300,60000);res.json(devices.poll(req.body));}catch(e){next(e);}});
 app.all('/api/device/state',(req,res,next)=>{try{const device=devices.credential(bearer(req));if(!device){res.setHeader('WWW-Authenticate','Bearer realm="Desk Buddy", error="invalid_token"');return res.status(401).json({error:'invalid_token'});}if(req.method!=='GET')return res.status(403).json({error:'insufficient_scope'});devices.limit('state',device.id,120,60000);const s=snapshot();devices.seen(device.id);res.json({status:{id:s.status.id,label:s.status.label,color:s.status.color,colorEffect:s.status.colorEffect||'solid'},message:s.message,manualMessage:s.manualMessage,calendarEvent:s.calendar.activeEvent,timerLabel:s.timerLabel,timerPlan:s.timerPlan,timerState:s.timerState,remaining:s.remaining,timerDurationSec:s.timerDurationSec,timerEndsAt:s.timerEndsAt,updatedAt:s.updatedAt,serverTime:s.serverTime,timerSessionId:s.timerSessionId});}catch(e){next(e);}});
 app.use('/api',auth);
 // Pairing and management also require CSRF for bearer-backed site sessions.
 const deviceSession=(req,res,next)=>{if(req.role!=='control'||req.session.workspaceId!==login.workspace())return res.status(403).json({error:'Site session required'});if((req.headers.origin&&req.headers.origin!==publicUrl.origin)||req.headers['sec-fetch-site']==='cross-site')return res.status(403).json({error:'Invalid request origin'});if(!['GET','HEAD'].includes(req.method)&&!compare(req.headers['x-csrf-token'],req.session.csrf))return res.status(403).json({error:'Session check failed. Reload the page.'});next();};
 app.get('/api/devices',deviceSession,(req,res)=>res.json({devices:devices.list(req.session.workspaceId)}));
 app.post('/api/device/verification',deviceSession,(req,res,next)=>{try{devices.limit('verify-ip',req.ip,10,600000);devices.limit('verify-workspace',req.session.workspaceId,20,600000);res.json(devices.review(req.body?.user_code,req.session.workspaceId,req.sessionToken));}catch(e){next(e);}});
 app.post('/api/device/decision',deviceSession,(req,res,next)=>{try{devices.limit('decision',req.session.workspaceId,30,600000);res.json(devices.decide(req.body,req.session.workspaceId,req.sessionToken));}catch(e){next(e);}});
 app.post('/api/devices/:id/recovery',deviceSession,(req,res)=>{devices.limit('recovery',req.session.workspaceId,10,300000);res.json(devices.manage(req.params.id,req.session.workspaceId,'recover'));});
 app.patch('/api/devices/:id',deviceSession,(req,res)=>res.json(devices.manage(req.params.id,req.session.workspaceId,'rename',req.body?.name)));
 app.delete('/api/devices/:id',deviceSession,(req,res)=>res.json(devices.manage(req.params.id,req.session.workspaceId,'revoke')));
 app.get('/api/auth/session',control,(req,res)=>res.json({username:req.session.username,csrf:req.session.csrf,expires:req.session.expires}));
 app.post('/api/auth/logout',control,(req,res)=>{login.revoke(req.sessionToken);res.clearCookie(cookieName,cookieOptions);res.json({ok:true});});
 app.get('/api/state',(req,res)=>res.json(snapshot()));
 app.get('/api/statuses',(req,res)=>res.json(store.data.statuses));
 app.put('/api/state/status',control,(req,res)=>{store.status(req.body?.statusId);res.json(snapshot());});
 app.put('/api/state/message',control,(req,res)=>{store.message(req.body?.message);res.json(snapshot());});
 app.post('/api/statuses',control,(req,res)=>res.status(201).json(store.add(req.body?.label,req.body?.color,req.body?.colorEffect)));
 app.patch('/api/statuses/:id',control,(req,res)=>res.json(store.effect(req.params.id,req.body?.colorEffect)));
 app.delete('/api/statuses/:id',control,(req,res)=>{store.remove(req.params.id);res.json(snapshot());});
 app.post('/api/timer/:action',control,(req,res)=>{store.timer(req.params.action,req.params.action==='pomodoro'?req.body:req.body?.seconds??(typeof req.body?.minutes==='number'?req.body.minutes*60:undefined),req.body?.label);res.json(snapshot());});
 app.post('/api/device/heartbeat',(req,res)=>{lastSeen=Date.now();res.json({ok:true,serverTime:Date.now()/1000});});
 app.get('/api/share',control,async(req,res,next)=>{try{res.json({url:publicUrl.origin,qr:await QRCode.toDataURL(publicUrl.origin,{width:512,margin:3,errorCorrectionLevel:'M'})});}catch(e){next(e);}});
 app.put('/api/calendar',control,(req,res)=>{calendar.configure(req.body?.url);if(store.data.source==='calendar'){store.data.source='manual';store.save();}res.json(calendar.summary());});
 app.post('/api/calendars',control,async(req,res)=>{calendar.add(req.body?.url,req.body?.name);await calendar.sync();res.status(201).json(calendar.summary());});
 app.delete('/api/calendars/:id',control,async(req,res)=>{calendar.remove(req.params.id);if(!calendar.summary().configured&&store.data.source==='calendar'){store.data.source='manual';store.save();}await calendar.sync();res.json(calendar.summary());});
 app.put('/api/calendar/settings',control,(req,res)=>{calendar.setRefresh(req.body?.refreshMinutes);res.json(calendar.summary());});
 app.put('/api/calendar/mode',control,async(req,res,next)=>{try{calendar.setEnabled(req.body?.enabled);store.data.source=req.body.enabled?'calendar':'manual';store.save();if(req.body.enabled){teams.setEnabled(false);await calendar.sync();}res.json(snapshot());}catch(e){next(e);}});
 app.post('/api/calendar/refresh',control,async(req,res)=>{await calendar.sync(true);res.json(snapshot());});
 app.delete('/api/calendar',control,(req,res)=>{calendar.disconnect();if(store.data.source==='calendar'){store.data.source='manual';store.save();}res.json(snapshot());});
 app.post('/api/teams/connect',control,async(req,res,next)=>{try{const result=await teams.begin();res.cookie('desk_oauth',result.state,{httpOnly:true,sameSite:'lax',secure:publicUrl.protocol==='https:',path:'/auth/microsoft',maxAge:600000});res.json({url:result.url});}catch(e){next(e);}});
 app.put('/api/teams/mode',control,(req,res)=>{teams.setEnabled(req.body?.enabled);store.data.source=req.body.enabled?'teams':'manual';store.save();if(req.body.enabled){calendar.setEnabled(false);void teams.sync();}res.json(snapshot());});
 app.post('/api/teams/disconnect',control,async(req,res,next)=>{try{await teams.disconnect();store.data.source='manual';store.save();res.json(snapshot());}catch(e){next(e);}});
 app.use('/api',(req,res)=>res.status(404).json({error:'Unknown API endpoint'}));
 app.get('/device',(req,res)=>res.sendFile(resolve(root,'web/index.html')));
 app.use(express.static(resolve(root,'web'),{index:'index.html'}));
 app.use((err,req,res,next)=>{const code=err.status>=400&&err.status<600?err.status:500;if(err.oauth){if(err.status===429&&err.interval)res.setHeader('Retry-After',String(err.interval));return res.status(code).json({error:err.oauth,...(err.interval?{interval:err.interval}:{})});}res.status(code).json({error:code===500?'Server error':err.message});});
 const tick=setInterval(()=>{store.settle();void teams.sync();void calendar.sync();},options.tickMs??15000);tick.unref();
 const server=http.createServer(app);server.on('close',()=>{clearInterval(tick);store.close();});return {server,store,teams,login,calendar,devices};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const data=resolve(process.env.DATA_DIR||'data');mkdirSync(data,{recursive:true,mode:0o700});let key=process.env.API_KEY;
 if(!key){const path=resolve(data,'api-key');if(!existsSync(path))writeFileSync(path,randomBytes(32).toString('hex'),{mode:0o600});key=readFileSync(path,'utf8').trim();}
 const port=Number(process.env.PORT||8080),host=process.env.HOST||'127.0.0.1';const {server}=createDesk({apiKey:key,dbPath:resolve(data,'desk.sqlite')});
 server.listen(port,host,()=>{console.log(`Smart Desk server: http://localhost:${port}`);console.log('Sign in with your shared project username and password. First-time setup uses API_KEY from .env or data/api-key once.');console.log(`QR destination: ${process.env.PUBLIC_URL||'http://localhost:8080'} — set PUBLIC_URL to a phone-reachable URL before sharing.`);if(host==='0.0.0.0')for(const entries of Object.values(networkInterfaces()))for(const e of entries||[])if(e.family==='IPv4'&&!e.internal)console.log(`LAN candidate: http://${e.address}:${port}`);});
 for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>server.close(()=>process.exit(0)));
}
