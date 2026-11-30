// Administrator recovery ONLY. Stop the server first. Preserves desk state.
// cd /opt/smart-desk
// sudo systemctl stop smart-desk
// sudo -u smartdesk /usr/local/bin/node scripts/reset-login.mjs --confirm
// sudo systemctl start smart-desk
// Then complete first-time setup again using the private API_KEY proof.
import 'dotenv/config';
import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {resolve} from 'node:path';
if(!process.argv.includes('--confirm'))throw Error('This removes the shared login and signs out ALL clients. Stop the server and pass --confirm only if this is intended.');
const path=resolve(process.env.DATA_DIR||'data','desk.sqlite');if(!existsSync(path))throw Error('Database not found; run from the project directory with its .env.');
const db=new DatabaseSync(path);
try{db.exec('BEGIN IMMEDIATE; DELETE FROM login_sessions; DELETE FROM login_credentials; COMMIT;');console.log('Project login and sessions removed. Totem state is preserved. Complete website setup again.');}finally{db.close();}
