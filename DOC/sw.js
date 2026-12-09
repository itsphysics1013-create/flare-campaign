// Service worker for the DM site: every request under app/ and shell.json is answered by
// fetching an encrypted blob from v/, decrypting it in memory, and returning the plain file.
let encKey = null, nameKey = null;
const scope = self.registration.scope;                       // e.g. https://host/DOC/
const TYPES = {html:'text/html; charset=utf-8', js:'text/javascript', css:'text/css', json:'application/json', txt:'text/plain; charset=utf-8',
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', gif:'image/gif', svg:'image/svg+xml',
  mp3:'audio/mpeg', ogg:'audio/ogg', wav:'audio/wav', m4a:'audio/mp4'};
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function setKeys(k, n){
  encKey = await crypto.subtle.importKey('raw', b64d(k), 'AES-GCM', false, ['decrypt']);
  nameKey = await crypto.subtle.importKey('raw', b64d(n), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
}
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('message', e => {
  const m = e.data || {};
  if (m.type === 'keys') e.waitUntil(setKeys(m.k, m.n).then(() => e.ports[0] && e.ports[0].postMessage('ok')));
  if (m.type === 'lock') { encKey = nameKey = null; }
});
async function askClients(){
  const list = await self.clients.matchAll({type:'window', includeUncontrolled:true});
  for (const c of list) {
    const got = await new Promise(res => {
      const ch = new MessageChannel(); const t = setTimeout(() => res(null), 2500);
      ch.port1.onmessage = ev => { clearTimeout(t); res(ev.data); };
      c.postMessage({type:'need-keys'}, [ch.port2]);
    });
    if (got && got.k) { await setKeys(got.k, got.n); return true; }
  }
  return false;
}
async function vaultUrl(path){
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', nameKey, new TextEncoder().encode(path)));
  const hex = [...sig].map(b => b.toString(16).padStart(2,'0')).join('').slice(0,40);
  return scope + 'v/' + hex.slice(0,2) + '/' + hex.slice(2) + '.bin';
}
async function serve(req, path){
  if (!encKey && !(await askClients())) return new Response('Locked. Open the DM site and enter the passcode.', {status:401});
  const r = await fetch(await vaultUrl(path), {cache:'no-cache'});   // ask the server each time: a new version must never be hidden by an old saved copy
  if (!r.ok) return new Response('Not found: ' + path, {status:404});
  const buf = new Uint8Array(await r.arrayBuffer());
  let plain;
  try { plain = new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM', iv:buf.slice(0,12)}, encKey, buf.slice(12))); }
  catch (err) { return new Response('Could not unlock ' + path, {status:500}); }
  const ext = (path.split('.').pop() || '').toLowerCase();
  const headers = {'Content-Type': TYPES[ext] || 'application/octet-stream', 'Accept-Ranges':'bytes', 'Cache-Control':'no-store'};
  const range = req.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    let start = m && m[1] ? parseInt(m[1],10) : 0, end = m && m[2] ? parseInt(m[2],10) : plain.length - 1;
    if (m && !m[1] && m[2]) { start = plain.length - parseInt(m[2],10); end = plain.length - 1; }
    end = Math.min(end, plain.length - 1);
    headers['Content-Range'] = `bytes ${start}-${end}/${plain.length}`;
    headers['Content-Length'] = String(end - start + 1);
    return new Response(plain.slice(start, end + 1), {status:206, headers});
  }
  headers['Content-Length'] = String(plain.length);
  return new Response(plain, {status:200, headers});
}
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !url.href.startsWith(scope)) return;
  let path = decodeURIComponent(url.pathname.slice(new URL(scope).pathname.length));
  if (path === 'shell.json' || path.startsWith('app/')) {
    if (path.endsWith('/')) path += 'index.html';
    e.respondWith(serve(e.request, path));
  }
});
