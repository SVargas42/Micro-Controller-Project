import {createHash, randomBytes, randomInt, randomUUID} from 'node:crypto';
const hash = value => createHash('sha256').update(value).digest('hex');
const opaque = () => randomBytes(32).toString('base64url');
export const DEVICE_CLIENT_ID = 'desk-buddy-esp32';
export const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const TTL = 300000, TOKEN_TTL = 90 * 86400000;
const error = (code, status = 400, extra = {}) => Object.assign(Error(code), {status, oauth: code, ...extra});
const cleanCode = code => typeof code === 'string' ? code.toUpperCase().replace(/[-\s]/g, '') : '';
function deviceUuid(value) {
 if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) throw error('invalid_device_uuid');
 return value.toLowerCase();
}
function name(value) {
 if (typeof value !== 'string' || !value.trim() || Array.from(value.trim()).length > 40 || /[\u0000-\u001f\u007f]/.test(value)) throw error('invalid_device_name');
 return value.trim();
}

export class Devices {
 constructor(db, {origin, workspace, now = () => Date.now()}) {
  this.db = db; this.origin = origin; this.workspace = workspace; this.now = now;
  const url = new URL(origin);
  this.secureOrigin = url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname));
  db.exec(`CREATE TABLE IF NOT EXISTS device_pairings (
   id TEXT PRIMARY KEY, device_hash TEXT UNIQUE NOT NULL, user_hash TEXT UNIQUE NOT NULL,
   client_id TEXT NOT NULL, name TEXT NOT NULL, issuer_workspace TEXT NOT NULL,
   expires INTEGER NOT NULL, interval_sec INTEGER NOT NULL, next_poll INTEGER NOT NULL,
   status TEXT NOT NULL DEFAULT 'pending', owner TEXT, review_hash TEXT, session_hash TEXT);
   CREATE TABLE IF NOT EXISTS paired_devices (
   id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL, name TEXT NOT NULL,
   token_hash TEXT UNIQUE NOT NULL, scope TEXT NOT NULL CHECK(scope='desk:read'),
   created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, last_seen INTEGER, revoked_at INTEGER);
   CREATE TABLE IF NOT EXISTS device_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until_at INTEGER NOT NULL);`);
  if(!db.prepare('PRAGMA table_info(paired_devices)').all().some(c=>c.name==='device_uuid'))db.exec('ALTER TABLE paired_devices ADD COLUMN device_uuid TEXT');
  if(!db.prepare('PRAGMA table_info(device_pairings)').all().some(c=>c.name==='device_uuid'))db.exec('ALTER TABLE device_pairings ADD COLUMN device_uuid TEXT');
  if(!db.prepare('PRAGMA table_info(paired_devices)').all().some(c=>c.name==='recovery_until'))db.exec('ALTER TABLE paired_devices ADD COLUMN recovery_until INTEGER');
  if(!db.prepare('PRAGMA table_info(device_pairings)').all().some(c=>c.name==='recovery_device_id'))db.exec('ALTER TABLE device_pairings ADD COLUMN recovery_device_id TEXT');
  // Legacy registered devices receive an identity once; old pending grants need a new UUID-aware request.
  for(const row of db.prepare('SELECT id FROM paired_devices WHERE device_uuid IS NULL').all())db.prepare('UPDATE paired_devices SET device_uuid=? WHERE id=?').run(randomUUID(),row.id);
  db.exec("UPDATE device_pairings SET status='denied' WHERE device_uuid IS NULL AND status IN ('pending','approved'); CREATE UNIQUE INDEX IF NOT EXISTS paired_device_uuid ON paired_devices(device_uuid); CREATE UNIQUE INDEX IF NOT EXISTS pending_device_uuid ON device_pairings(device_uuid) WHERE status IN ('pending','approved')");
  db.exec(`CREATE TRIGGER IF NOT EXISTS require_device_identity BEFORE INSERT ON paired_devices WHEN NEW.device_uuid IS NULL BEGIN SELECT RAISE(ABORT,'Device identity is required'); END;
   CREATE TRIGGER IF NOT EXISTS retain_device_identity BEFORE UPDATE OF device_uuid ON paired_devices WHEN NEW.device_uuid IS NULL OR NEW.device_uuid!=OLD.device_uuid BEGIN SELECT RAISE(ABORT,'Device identity is immutable'); END;`);
 }
 cleanup() {
  const now = this.now();
  this.db.prepare("UPDATE device_pairings SET status='expired' WHERE expires<=? AND status IN ('pending','approved')").run(now);
  this.db.prepare('DELETE FROM device_limits WHERE until_at<=?').run(now);
  this.db.prepare('DELETE FROM device_pairings WHERE expires<?').run(now - 86400000);
 }
 limit(kind, identity, count, windowMs) {
  this.cleanup();
  const key = hash(kind + ':' + identity), now = this.now();
  this.db.prepare('INSERT INTO device_limits VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET count=count+1').run(key, now + windowMs);
  if (this.db.prepare('SELECT count FROM device_limits WHERE key=?').get(key).count > count) throw error('slow_down', 429, {interval: Math.ceil(windowMs / 1000)});
 }
 authorize(body) {
  if (!this.secureOrigin) throw error('invalid_request', 503);
  if (body?.client_id !== DEVICE_CLIENT_ID) throw error('invalid_client');
  if (body.scope !== 'desk:read') throw error('invalid_scope');
  const workspace = this.workspace();
  if (!workspace) throw error('temporarily_unavailable', 503);
  if (this.db.prepare("SELECT count(*) AS n FROM device_pairings WHERE expires>? AND status='pending'").get(this.now()).n >= 500) throw error('temporarily_unavailable', 503);
  const uuid=deviceUuid(body.device_uuid),deviceName=name(body.device_name ?? 'Desk Buddy');
  this.cleanup();
  this.db.exec('BEGIN IMMEDIATE');
  try{
  const existing=this.db.prepare('SELECT * FROM paired_devices WHERE device_uuid=?').get(uuid);
  const recovering=existing&&(body.recovery===true||body.recovery==='true')&&existing.workspace_id===workspace&&existing.recovery_until>this.now();
  if((existing&&!recovering)||this.db.prepare("SELECT id FROM device_pairings WHERE device_uuid=? AND status IN ('pending','approved')").get(uuid))throw error('device_uuid_exists',409);
  const deviceCode = opaque();
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let userCode;
  do { userCode = Array.from({length: 8}, () => alphabet[randomInt(alphabet.length)]).join(''); }
  while (this.db.prepare('SELECT id FROM device_pairings WHERE user_hash=?').get(hash(userCode)));
  try{this.db.prepare(`INSERT INTO device_pairings (id,device_hash,user_hash,client_id,name,issuer_workspace,expires,interval_sec,next_poll,device_uuid,recovery_device_id) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
   .run(randomUUID(), hash(deviceCode), hash(userCode), DEVICE_CLIENT_ID, deviceName, workspace, this.now() + TTL, 5, this.now() + 5000, uuid,recovering?existing.id:null);
  }catch(e){if(e.message?.includes('UNIQUE constraint failed: device_pairings.device_uuid'))throw error('device_uuid_exists',409);throw e;}
  const formatted = userCode.slice(0, 4) + '-' + userCode.slice(4);
  this.db.exec('COMMIT');
  return {device_code: deviceCode, user_code: formatted, verification_uri: this.origin + '/device',
   verification_uri_complete: this.origin + '/device?user_code=' + formatted, expires_in: TTL / 1000, interval: 5};
  }catch(e){this.db.exec('ROLLBACK');throw e;}
 }
 poll(body) {
  if (body?.client_id !== DEVICE_CLIENT_ID) throw error('invalid_client');
  if (body.grant_type !== DEVICE_GRANT) throw error('unsupported_grant_type');
  if (typeof body.device_code !== 'string' || body.device_code.length > 128) throw error('invalid_grant');
  const p = this.db.prepare('SELECT * FROM device_pairings WHERE device_hash=?').get(hash(body.device_code));
  if (!p || p.status === 'consumed') throw error('invalid_grant');
  if (p.expires <= this.now()) throw error('expired_token');
  if (p.status === 'denied' || p.issuer_workspace !== this.workspace()) throw error('access_denied');
  if (this.now() < p.next_poll) {
   this.db.prepare('UPDATE device_pairings SET interval_sec=interval_sec+5,next_poll=? WHERE id=?').run(this.now() + (p.interval_sec + 5) * 1000, p.id);
   throw error('slow_down', 400, {interval: p.interval_sec + 5});
  }
  this.db.prepare('UPDATE device_pairings SET next_poll=? WHERE id=?').run(this.now() + p.interval_sec * 1000, p.id);
  if (p.status === 'pending') throw error('authorization_pending');
  if (p.owner !== this.workspace()) throw error('access_denied');
  if (!p.recovery_device_id&&this.db.prepare('SELECT count(*) AS n FROM paired_devices WHERE workspace_id=? AND revoked_at IS NULL AND expires_at>?').get(p.owner, this.now()).n >= 50) throw error('access_denied');
  const token = opaque(), id = p.recovery_device_id||randomUUID(), now = this.now();
  this.db.exec('BEGIN IMMEDIATE');
  try {
   const current=this.db.prepare('SELECT status FROM device_pairings WHERE id=?').get(p.id);
   if(current?.status!=='approved')throw error('invalid_grant');
   this.db.prepare("UPDATE device_pairings SET status='consumed',review_hash=NULL,session_hash=NULL WHERE id=?").run(p.id);
   if(p.recovery_device_id){
    const result=this.db.prepare('UPDATE paired_devices SET token_hash=?,expires_at=?,last_seen=NULL,revoked_at=NULL,recovery_until=NULL WHERE id=? AND device_uuid=? AND workspace_id=? AND recovery_until>?').run(hash(token),now+TOKEN_TTL,id,p.device_uuid,p.owner,now);
    if(result.changes!==1)throw error('access_denied');
   }else this.db.prepare('INSERT INTO paired_devices (id,workspace_id,name,token_hash,scope,created_at,expires_at,last_seen,revoked_at,device_uuid) VALUES (?,?,?,?,?,?,?,?,NULL,?)').run(id, p.owner, p.name, hash(token), 'desk:read', now, now + TOKEN_TTL, null,p.device_uuid);
   this.db.exec('COMMIT');
  } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  return {access_token: token, token_type: 'Bearer', expires_in: TOKEN_TTL / 1000, scope: 'desk:read', device_id: id, device_uuid:p.device_uuid};
 }
 review(code, workspace, sessionToken) {
  const normalized = cleanCode(code);
  if (!/^[A-Z2-9]{8}$/.test(normalized)) throw error('invalid_user_code', 404);
  const p = this.db.prepare("SELECT * FROM device_pairings WHERE user_hash=? AND status='pending' AND expires>?").get(hash(normalized), this.now());
  if (!p || p.issuer_workspace !== workspace || workspace !== this.workspace()) throw error('invalid_user_code', 404);
  const proof = opaque();
  this.db.prepare('UPDATE device_pairings SET review_hash=?,session_hash=? WHERE id=?').run(hash(proof), hash(sessionToken), p.id);
  return {request_id: p.id, approval_token: proof, device_name: p.name, device_uuid:p.device_uuid, device_label:p.device_uuid.slice(-8), recovery:Boolean(p.recovery_device_id), scope: 'desk:read', user_code: normalized.slice(0,4) + '-' + normalized.slice(4), expires_at: p.expires};
 }
 decide(body, workspace, sessionToken) {
  if (!['approve', 'deny'].includes(body?.decision) || typeof body.approval_token !== 'string' || body.approval_token.length > 128) throw error('invalid_request');
  const p = this.db.prepare('SELECT * FROM device_pairings WHERE id=?').get(typeof body.request_id === 'string' ? body.request_id : '');
  if (!p || p.status !== 'pending' || p.expires <= this.now() || p.issuer_workspace !== workspace || workspace !== this.workspace() || p.review_hash !== hash(body.approval_token) || p.session_hash !== hash(sessionToken)) throw error('invalid_request');
  this.db.prepare('UPDATE device_pairings SET status=?,owner=?,review_hash=NULL,session_hash=NULL WHERE id=?').run(body.decision === 'approve' ? 'approved' : 'denied', workspace, p.id);
  return {ok: true, decision: body.decision};
 }
 credential(token) {
  if (!this.secureOrigin) return null;
  if (typeof token !== 'string' || token.length < 32 || token.length > 128) return null;
  return this.db.prepare("SELECT * FROM paired_devices WHERE token_hash=? AND workspace_id=? AND scope='desk:read' AND revoked_at IS NULL AND expires_at>?").get(hash(token), this.workspace() ?? '', this.now()) ?? null;
 }
 seen(id) { this.db.prepare('UPDATE paired_devices SET last_seen=? WHERE id=?').run(this.now(), id); }
 connection() {
  const lastSeenAt = this.db.prepare('SELECT MAX(last_seen) AS seen FROM paired_devices WHERE workspace_id=? AND revoked_at IS NULL AND expires_at>?').get(this.workspace() ?? '', this.now()).seen;
  return {lastSeenAt, connected: lastSeenAt !== null && this.now() - lastSeenAt < 15000};
 }
 list(workspace) {
  return this.db.prepare('SELECT id,device_uuid,name,created_at,expires_at,last_seen,revoked_at,recovery_until FROM paired_devices WHERE workspace_id=? ORDER BY created_at DESC').all(workspace)
   .map(d => ({...d, device_label:d.device_uuid.slice(-8), online: d.revoked_at === null && d.expires_at > this.now() && d.last_seen !== null && this.now() - d.last_seen < 15000}));
 }
 manage(id, workspace, action, value) {
  const d = this.db.prepare('SELECT id FROM paired_devices WHERE id=? AND workspace_id=?').get(id, workspace);
  if (!d || workspace !== this.workspace()) throw error('device_not_found', 404);
  if (action === 'rename') this.db.prepare('UPDATE paired_devices SET name=? WHERE id=?').run(name(value), id);
  else {
   this.db.exec('BEGIN IMMEDIATE');
   try{
    this.db.prepare("UPDATE device_pairings SET status='denied',review_hash=NULL,session_hash=NULL WHERE recovery_device_id=? AND status IN ('pending','approved')").run(id);
    if(action==='recover')this.db.prepare('UPDATE paired_devices SET recovery_until=? WHERE id=?').run(this.now()+TTL,id);
    else this.db.prepare('UPDATE paired_devices SET revoked_at=COALESCE(revoked_at,?),recovery_until=NULL WHERE id=?').run(this.now(),id);
    this.db.exec('COMMIT');
   }catch(e){this.db.exec('ROLLBACK');throw e;}
   if(action==='recover')return {ok:true,recovery_expires_at:this.now()+TTL};
  }
  return {ok: true};
 }
}
