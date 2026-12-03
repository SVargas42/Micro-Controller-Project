const devicePage=location.pathname.replace(/\/+$/,'')==='/device';
// Uses the existing site's session, api() helper, sign-in state and CSRF token.
const expectedDeviceUuid=(new URLSearchParams(location.search).get('device_uuid')||'').toLowerCase();
let deviceReview = null, devicesLoading = false, deviceSignature = '', lastDevicesFetch = 0;
const deviceNotice = text => { document.getElementById('devices-feedback').textContent = text; };
function resetDeviceReview() {
 deviceReview = null;
 document.getElementById('device-review').hidden = true;
 document.getElementById('device-code').disabled = false;
 document.getElementById('device-list').replaceChildren();
 document.getElementById('device-code').value = '';
 deviceSignature = ''; lastDevicesFetch = 0;
}
async function refreshDevices(force = false) {
 if (!devicePage||!signedIn || devicesLoading || (!force && Date.now() - lastDevicesFetch < 5000)) return;
 devicesLoading = true;
 const current = epoch;
 try {
  const result = await api('/devices');
  if (current !== epoch || !signedIn) return;
  lastDevicesFetch = Date.now();
  const signature = JSON.stringify(result.devices);
  if (signature === deviceSignature) return;
  if (!force && document.getElementById('device-list').contains(document.activeElement)) return;
  deviceSignature = signature;
  const list = document.getElementById('device-list');
  list.replaceChildren();
  if (!result.devices.length) { const p = document.createElement('p'); p.textContent = 'No Desk Buddies connected yet. Enter the code shown on your display to get started.'; list.append(p); }
  for (const device of result.devices) {
   const row = document.createElement('li'); row.className = 'paired-device';
   const heading = document.createElement('h3'); heading.textContent = device.name;
   const identity=document.createElement('p');identity.className='muted';identity.textContent='Buddy ID · '+device.device_label;identity.title=device.device_uuid;
   const status = document.createElement('p');
   const recover=document.createElement('button');recover.type='button';recover.textContent='Allow re-pairing';recover.onclick=async()=>{if(!confirm('Allow this buddy to request a new credential for five minutes? Hold its BOOT button for two seconds, then compare and approve its new code. The old token is replaced only after approval.'))return;recover.disabled=true;try{await api('/devices/'+encodeURIComponent(device.id)+'/recovery','POST',{});deviceNotice('Re-pairing allowed for five minutes. Hold BOOT on the buddy, then review its new code.');await refreshDevices(true);}catch(e){deviceNotice(e.message);}finally{recover.disabled=false;}};
   const revoked = device.revoked_at !== null, expired = device.expires_at <= Date.now();
   status.textContent = (revoked ? 'Revoked' : expired ? 'Credential expired · recovery needed' : device.online ? 'Online' : 'Offline') + ' · ' + (device.last_seen ? 'Last seen ' + new Date(device.last_seen).toLocaleString() : 'Not seen yet');
   const form = document.createElement('form'); form.className = 'inline';
   const label = document.createElement('label'); label.textContent = 'Device name'; label.htmlFor = 'rename-' + device.id;
   const input = document.createElement('input'); input.id = label.htmlFor; input.value = device.name; input.required = true; input.maxLength = 40;
   const save = document.createElement('button'); save.textContent = 'Rename';
   const revoke = document.createElement('button'); revoke.type = 'button'; revoke.textContent = 'Remove buddy';
   form.append(label, input, save); row.append(heading, identity, status, recover);
   const change = async (method, body) => {
    save.disabled = revoke.disabled = true;
    try { await api('/devices/' + encodeURIComponent(device.id), method, body); deviceNotice(method === 'DELETE' ? 'Buddy removed. Access revoked; its permanent identity is retained.' : 'Device renamed.'); await refreshDevices(true); }
    catch (e) { deviceNotice(e.message); }
    finally { save.disabled = revoke.disabled = false; }
   };
   form.onsubmit = e => { e.preventDefault(); void change('PATCH', {name: input.value.trim()}); };
   revoke.onclick = () => { void change('DELETE', {}); };
   if (!revoked && !expired) row.append(form, revoke);
   list.append(row);
  }
 } catch (e) { if (current === epoch) deviceNotice('Could not load devices: ' + e.message); }
 finally { devicesLoading = false; }
}
document.getElementById('device-code-form').onsubmit = async e => {
 e.preventDefault(); const button = document.getElementById('device-review-button'); button.disabled = true;
 const current = epoch;
 try {
  const review = await api('/device/verification', 'POST', {user_code: document.getElementById('device-code').value});
  if (current !== epoch || !signedIn) return;
  if(expectedDeviceUuid&&review.device_uuid!==expectedDeviceUuid)throw Error('This code belongs to a different buddy than the printed QR. Check the device identity and code.');
  deviceReview = review;
  document.getElementById('device-review-text').textContent = `Authorize “${review.device_name}” (Buddy ID · ${review.device_label}) for project ${username}?`;
  if(review.recovery)document.getElementById('device-review-text').textContent+=' This replaces the existing credential while keeping the same buddy identity.';
  document.getElementById('device-review-code').textContent = review.user_code;
  document.getElementById('device-review-expiry').textContent = 'Expires ' + new Date(review.expires_at).toLocaleTimeString();
  document.getElementById('device-review').hidden = false;
  document.getElementById('device-code').disabled = true;
  document.getElementById('device-review-title').focus();
  deviceNotice('Compare this code with the code on your Desk Buddy before choosing Approve.');
 } catch (e) { deviceNotice(e.message === 'invalid_user_code' ? 'Code unavailable. Check the code, expiry and project, or start pairing again on the device.' : e.message); }
 finally { button.disabled = false; }
};
async function decideDevice(decision) {
 if (!deviceReview) return;
 const approve = document.getElementById('device-approve'), deny = document.getElementById('device-deny');
 approve.disabled = deny.disabled = true;
 try {
  await api('/device/decision', 'POST', {request_id: deviceReview.request_id, approval_token: deviceReview.approval_token, decision});
  deviceReview = null; document.getElementById('device-review').hidden = true;
  document.getElementById('device-code').disabled = false; document.getElementById('device-code').value = '';
  // The code is no longer needed in browser history after a decision.
  if (devicePage) history.replaceState(null, '', '/device');
  deviceNotice(decision === 'approve' ? 'Approved. Keep the Desk Buddy connected while it collects its credential. It will appear below once paired.' : 'Pairing denied.');
  document.getElementById('device-code').focus(); await refreshDevices(true);
 } catch (e) { deviceNotice(e.message === 'invalid_request' ? 'This request expired or changed. Review the device code again.' : e.message); }
 finally { approve.disabled = deny.disabled = false; }
}
document.getElementById('device-approve').onclick = () => { void decideDevice('approve'); };
document.getElementById('device-deny').onclick = () => { void decideDevice('deny'); };
document.getElementById('device-review-cancel').onclick = () => {
 deviceReview = null; document.getElementById('device-review').hidden = true;
 document.getElementById('device-code').disabled = false; document.getElementById('device-code').focus();
};
document.getElementById('devices-refresh').onclick = () => { void refreshDevices(true); };
if (devicePage) {
 document.body.classList.add('pairing-page');
 document.querySelector('.intro h1').textContent = 'My Desk Buddies';
 document.querySelector('.intro > p:last-child').textContent = 'Connect your physical display, check its connection, and manage its access.';
 document.getElementById('device-code').value = (new URLSearchParams(location.search).get('user_code') || '').slice(0, 20);
}
setInterval(() => { void refreshDevices(); }, 5000);
