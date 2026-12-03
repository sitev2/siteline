// node check_push.mjs — checks the notification sender (push-function.js) with no network:
//  1. the message encryption against the standard's own test values (RFC 8291, appendix A)
//  2. a message we encrypt can be opened with the receiver's key (what a phone does)
//  3. the sender's signature (VAPID) really verifies with the public key it announces
//  4. the whole function with a pretend database and pretend push services: key made once, a message and an
//     invite each sent once (never twice), gone devices removed, nothing sent to someone with no device
import { webcrypto as crypto } from 'node:crypto';
import { b64u, unb64u, encryptPayload, vapidHeader, makeKeys, makeHandler, messageNote, inviteNote } from './push-function.js';

let bad = 0;
const ok = (cond, what) => { console.log((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) bad++; };
const eq = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---- 1. RFC 8291 appendix A ----
{
  const asPriv = 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw';
  const asPub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
  const uaPub = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4';
  const auth = 'BTBZMqHH6r4Tts7J_aSIgg';
  const salt = unb64u('DGv6ra1nlYgDCS1FRnbzlw');
  const pub = unb64u(asPub);
  const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: asPriv };
  const ephemeral = {
    privateKey: await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']),
    publicKey: await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []),
  };
  const body = await encryptPayload({ p256dh: uaPub, auth }, 'When I grow up, I want to be a watermelon', { ephemeral, salt });
  const want = 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN';
  ok(b64u(body) === want, 'encryption matches the standard\'s test message (RFC 8291 appendix A)');
}

// ---- 2. a phone can open what we send ----
async function phoneKeys() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { pair, pub, auth, sub: { p256dh: b64u(pub), auth: b64u(auth) } };
}
async function open(phone, body) {   // what a browser does with a push message
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), cipher = body.slice(21 + idlen);
  const key = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: key }, phone.pair.privateKey, 256));
  const hk = async (s, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info: new TextEncoder().encode(info) },
    await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
  const info = new Uint8Array([...new TextEncoder().encode('WebPush: info\0'), ...phone.pub, ...asPub]);
  const ikm = new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: phone.auth, info },
    await crypto.subtle.importKey('raw', ecdh, 'HKDF', false, ['deriveBits']), 256));
  const cek = await hk(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), nonce = await hk(salt, ikm, 'Content-Encoding: nonce\0', 12);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), cipher));
  return new TextDecoder().decode(plain.slice(0, plain.lastIndexOf(2)));
}
{
  const phone = await phoneKeys();
  const text = JSON.stringify({ title: 'Mara', body: 'ça va? 🙂 come online' });
  const got = await open(phone, await encryptPayload(phone.sub, text));
  ok(got === text, 'a phone can open the message (accents and emoji too)');
  const a = await encryptPayload(phone.sub, text), b = await encryptPayload(phone.sub, text);
  ok(!eq(a, b), 'every message is encrypted differently');
}

// ---- 3. the signature ----
{
  const keys = await makeKeys();
  ok(unb64u(keys.publicKey).length === 65, 'public key is 65 bytes');
  const header = await vapidHeader('https://web.push.apple.com/abc', keys, 1_700_000_000_000);
  const m = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
  ok(!!m && m[4] === keys.publicKey, 'the header carries the public key');
  const claims = JSON.parse(new TextDecoder().decode(unb64u(m[2])));
  ok(claims.aud === 'https://web.push.apple.com' && claims.exp === 1_700_000_000 + 12 * 3600 && /^https:|^mailto:/.test(claims.sub), 'claims: who it is for, 12 hours, who sent it');
  const pub = await crypto.subtle.importKey('raw', unb64u(keys.publicKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, unb64u(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`));
  ok(valid && unb64u(m[3]).length === 64, 'the signature verifies with the public key');
}

// ---- 4. the whole function with a pretend database ----
{
  const phoneA = await phoneKeys(), phoneB = await phoneKeys();
  const db = {
    push_keys: [],
    profiles: [{ id: 'u-from', username: 'Mara' }, { id: 'u-to', username: 'Joe' }, { id: 'u-none', username: 'Lone' }],
    messages: [{ id: 5, from_id: 'u-from', to_id: 'u-to', body: '  see you   in\nthe lobby  ', pushed_at: null }, { id: 6, from_id: 'u-from', to_id: 'u-none', body: 'hi', pushed_at: null }],
    game_invites: [{ id: 9, from_id: 'u-from', to_id: 'u-to', code: 'ABCDE', pushed_at: null }],
    push_subs: [
      { endpoint: 'https://push.example/a', user_id: 'u-to', ...phoneA.sub },
      { endpoint: 'https://push.example/gone', user_id: 'u-to', ...phoneB.sub },
    ],
  };
  const sent = [];
  const fake = async (url, opts = {}) => {
    const u = new URL(url), method = opts.method || 'GET';
    const reply = (data, status = 200) => new Response(status === 204 ? null : data == null ? '' : JSON.stringify(data), { status });
    if (u.hostname === 'push.example') {
      sent.push({ url, headers: opts.headers, body: opts.body });
      return new Response('', { status: u.pathname === '/gone' ? 410 : 201 });
    }
    const table = u.pathname.replace('/rest/v1/', '');
    const q = Object.fromEntries(u.searchParams);
    const rows = db[table];
    const match = (r) => Object.entries(q).every(([k, v]) => {
      if (['select', 'on_conflict'].includes(k)) return true;
      if (v === 'is.null') return r[k] == null;
      if (v.startsWith('eq.')) return String(r[k]) === v.slice(3);
      return true;
    });
    if (method === 'GET') return reply(rows.filter(match));
    if (method === 'PATCH') { const hit = rows.filter(match); hit.forEach(r => Object.assign(r, JSON.parse(opts.body))); return reply(hit); }
    if (method === 'DELETE') { db[table] = rows.filter(r => !match(r)); return reply(null, 204); }
    if (method === 'POST') { if (!rows.length) rows.push(JSON.parse(opts.body)); return reply(null, 201); }
    return reply(null, 400);
  };
  const handler = makeHandler({ url: 'https://x.supabase.co', key: 'service' }, fake);
  const post = (b) => handler(new Request('https://x/f', { method: 'POST', body: JSON.stringify(b) })).then(r => r.json());

  const k1 = await (await handler(new Request('https://x/f'))).json(), k2 = await (await handler(new Request('https://x/f'))).json();
  ok(k1.key && k1.key === k2.key && db.push_keys.length === 1, 'the key pair is made once and given out again');

  const r1 = await post({ kind: 'msg', id: 5 });
  ok(r1.sent === 1 && r1.removed === 1, 'message: sent to the working device, the gone device is dropped');
  ok(!db.push_subs.some(s => s.endpoint.endsWith('/gone')) && db.push_subs.length === 1, 'the gone device was removed from the database');
  const note = JSON.parse(await open(phoneA, sent.find(s => s.url.endsWith('/a')).body));
  ok(note.title === 'Mara' && note.body === 'see you in the lobby' && note.kind === 'msg', 'the phone shows "Mara" and the text of the message');
  ok(/^vapid t=.+, k=/.test(sent[0].headers.Authorization) && sent[0].headers['Content-Encoding'] === 'aes128gcm', 'sent with the sender signature and aes128gcm');

  const again = await post({ kind: 'msg', id: 5 });
  ok(again.sent === 0, 'the same message is never sent twice');

  const n0 = sent.length;
  const none = await post({ kind: 'msg', id: 6 });
  ok(none.sent === 0 && sent.length === n0, 'nobody with notifications on = nothing sent');

  const inv = await post({ kind: 'invite', id: 9 });
  const invNote = JSON.parse(await open(phoneA, sent[sent.length - 1].body));
  ok(inv.sent === 1 && invNote.title === 'Mara invited you to play' && invNote.kind === 'invite', 'invite: "Mara invited you to play"');

  const badReq = await handler(new Request('https://x/f', { method: 'POST', body: JSON.stringify({ kind: 'drop table', id: 1 }) }));
  ok(badReq.status === 400, 'a nonsense request is refused');
  const pre = await handler(new Request('https://x/f', { method: 'OPTIONS' }));
  ok(pre.status === 204 && pre.headers.get('access-control-allow-origin') === '*', 'the page may ask for the key (CORS)');
  ok(messageNote('x'.repeat(80), 'y'.repeat(900), 1).title.length === 30 && messageNote('a', 'y'.repeat(900), 1).body.length === 200, 'long names and texts are cut');
  ok(inviteNote('', 3).title === 'A friend invited you to play', 'no name = "A friend"');
}

console.log(bad ? `\n${bad} check(s) FAILED` : '\nall checks passed');
process.exit(bad ? 1 : 0);
