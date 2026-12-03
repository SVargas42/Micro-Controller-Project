import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
const digest=value=>createHash('sha256').update(value).digest('hex');
const compare=(a,b)=>typeof a==='string'&&typeof b==='string'&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const invalid=(message,status=400)=>Object.assign(Error(message),{status});
const options={N:32768,r:8,p:3,maxmem:64*1024*1024};
export class Login {
 constructor(db,{now=()=>Date.now()}={}){
  this.db=db;this.now=now;this.computing=0;this.attempts=new Map();
  db.exec('CREATE TABLE IF NOT EXISTS login_credentials (id INTEGER PRIMARY KEY CHECK(id=1),username TEXT NOT NULL,salt TEXT NOT NULL,password_hash TEXT NOT NULL); CREATE TABLE IF NOT EXISTS login_sessions (token_hash TEXT PRIMARY KEY,csrf TEXT NOT NULL,expires INTEGER NOT NULL)');
  if(!db.prepare('PRAGMA table_info(login_credentials)').all().some(c=>c.name==='workspace_id'))db.exec('ALTER TABLE login_credentials ADD COLUMN workspace_id TEXT');
  db.prepare('UPDATE login_credentials SET workspace_id=? WHERE workspace_id IS NULL').run(randomUUID());
  this.cleanup();
 }
 workspace(){return this.db.prepare('SELECT workspace_id FROM login_credentials WHERE id=1').get()?.workspace_id??null;}
 configured(){return Boolean(this.db.prepare('SELECT id FROM login_credentials WHERE id=1').get());}
 cleanup(){this.db.prepare('DELETE FROM login_sessions WHERE expires<=?').run(this.now());}
 rate(ip){const now=this.now();let entry=this.attempts.get(ip);if(!entry||now>=entry.until){entry={count:0,until:now+15*60000};this.attempts.set(ip,entry);}if(entry.count>=10)throw invalid('Too many attempts. Try again in 15 minutes.',429);entry.count++;for(const [k,v]of this.attempts)if(v.until<=now)this.attempts.delete(k);}
 async hash(password,salt){if(this.computing>=2)throw invalid('Sign-in is busy. Please try again shortly.',429);this.computing++;try{return (await derive(password,Buffer.from(salt,'hex'),64,options)).toString('hex');}finally{this.computing--;}}
 async setup(username,password){if(this.configured())throw invalid('Project login is already configured.',409);if(typeof username!=='string'||!/^[a-zA-Z0-9._-]{3,32}$/.test(username))throw invalid('Use a username of 3–32 letters, numbers, dots, dashes or underscores.');if(typeof password!=='string'||Array.from(password).length<15||Array.from(password).length>128)throw invalid('Use a passphrase of 15–128 characters. Spaces are allowed.');const salt=randomBytes(16).toString('hex'),hash=await this.hash(password,salt);if(this.configured())throw invalid('Project login is already configured.',409);this.db.prepare('INSERT INTO login_credentials (id,username,salt,password_hash,workspace_id) VALUES(1,?,?,?,?)').run(username.toLowerCase(),salt,hash,randomUUID());}
 async verify(username,password){if(typeof username!=='string'||typeof password!=='string'||password.length>512||username.length>128)throw invalid('Username or password is incorrect.',401);const account=this.db.prepare('SELECT * FROM login_credentials WHERE id=1').get();const hash=await this.hash(password,account?.salt||'00'.repeat(16));if(!account||!compare(account.password_hash,hash)||account.username!==username.trim().toLowerCase())throw invalid('Username or password is incorrect.',401);return account.username;}
 issue(remember){this.cleanup();const token=randomBytes(32).toString('base64url'),csrf=randomBytes(32).toString('base64url'),expires=this.now()+(remember?30*86400000:12*3600000);this.db.prepare('INSERT INTO login_sessions VALUES(?,?,?)').run(digest(token),csrf,expires);return {token,csrf,expires};}
 find(token){if(typeof token!=='string'||token.length>128||token.length<32)return null;const session=this.db.prepare('SELECT csrf,expires FROM login_sessions WHERE token_hash=?').get(digest(token));if(!session||session.expires<=this.now())return null;const account=this.db.prepare('SELECT username,workspace_id FROM login_credentials WHERE id=1').get();return account?{...session,username:account.username,workspaceId:account.workspace_id}:null;}
 revoke(token){if(typeof token==='string')this.db.prepare('DELETE FROM login_sessions WHERE token_hash=?').run(digest(token));}
}
export {compare};
