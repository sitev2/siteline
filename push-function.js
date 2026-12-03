// SITELINE notifications: the small program that runs in Supabase (an "Edge Function" called `push`).
// It is NOT loaded by the game. The owner pastes this whole file into Supabase once (steps in SUPABASE.md).
//
// What it does
//   GET   → gives the page the public key it needs to ask the phone / iPad for notifications. The first time,
//           it makes the key pair itself and keeps the secret half in the database (table push_keys).
//   POST  → { kind: 'msg' | 'invite', id } from the database (supabase.sql triggers, right after a friend's message
//           or invite is saved): looks the row up, builds "Name: text" / "Name invited you to play" and sends it to
//           every device the receiver has switched notifications on for (table push_subs).
// Sending follows the Web Push standards (RFC 8030 / 8291 / 8292), written with the browser's own crypto,
// so there is nothing to install. `check_push.mjs` tests the encryption against the standard's test values.

const SUBJECT = 'https://sitev2.github.io/siteline/';   // who is sending (the push services want a web address or mailto: here)

// ---------- small helpers ----------
export const b64u = (bytes) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const unb64u = (str) => {
  const s = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
};
const cat = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};
const utf8 = (s) => new TextEncoder().encode(s);
const subtle = () => globalThis.crypto.subtle;

async function hkdf(salt, ikm, info, bytes) {
  const key = await subtle().importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await subtle().deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

// ---------- RFC 8291: encrypting the message for one device ----------
// sub = { p256dh, auth } (base64url, as the browser gives them). `fixed` is only for the test: { ephemeral: CryptoKeyPair, salt }.
export async function encryptPayload(sub, plaintext, fixed) {
  const uaPublic = unb64u(sub.p256dh);
  const authSecret = unb64u(sub.auth);
  const eph = fixed ? fixed.ephemeral : await subtle().generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPublic = new Uint8Array(await subtle().exportKey('raw', eph.publicKey));
  const uaKey = await subtle().importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await subtle().deriveBits({ name: 'ECDH', public: uaKey }, eph.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, cat(utf8('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = fixed ? fixed.salt : globalThis.crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const aes = await subtle().importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  // one record: the text, then 0x02 ("this is the last record"); no extra padding
  const record = cat(typeof plaintext === 'string' ? utf8(plaintext) : plaintext, new Uint8Array([2]));
  const cipher = new Uint8Array(await subtle().encrypt({ name: 'AES-GCM', iv: nonce }, aes, record));
  const rs = new Uint8Array([0, 0, 0x10, 0]);   // record size 4096
  return cat(salt, rs, new Uint8Array([asPublic.length]), asPublic, cipher);
}

// ---------- RFC 8292 (VAPID): proving to the push service who is sending ----------
// keys = { publicKey: base64url of the 65-byte public key, privateJwk: JSON text of the private key }
export async function vapidHeader(endpoint, keys, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const head = b64u(utf8(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const claims = b64u(utf8(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: SUBJECT })));
  const key = await subtle().importKey('jwk', JSON.parse(keys.privateJwk), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = new Uint8Array(await subtle().sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(`${head}.${claims}`)));   // r‖s, which is what a JWT wants
  return `vapid t=${head}.${claims}.${b64u(sig)}, k=${keys.publicKey}`;
}

export async function makeKeys() {
  const pair = await subtle().generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicKey = b64u(new Uint8Array(await subtle().exportKey('raw', pair.publicKey)));
  const privateJwk = JSON.stringify(await subtle().exportKey('jwk', pair.privateKey));
  return { publicKey, privateJwk };
}

// sends one message to one device; returns the push service's answer (404 / 410 = that device is gone)
export async function sendPush(sub, payload, keys, doFetch = fetch) {
  const body = await encryptPayload(sub, JSON.stringify(payload));
  const res = await doFetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await vapidHeader(sub.endpoint, keys),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400',
      Urgency: 'high',
    },
    body,
  });
  return res.status;
}

// ---------- what to say ----------
const oneLine = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
export function messageNote(fromName, text, id) {
  return { kind: 'msg', title: oneLine(fromName, 30) || 'A friend', body: oneLine(text, 200) || 'New message', tag: `msg-${id}`, url: './' };
}
export function inviteNote(fromName, id) {
  return { kind: 'invite', title: `${oneLine(fromName, 30) || 'A friend'} invited you to play`, body: 'Tap to open SITELINE and join their game.', tag: `invite-${id}`, url: './' };
}

// ---------- the function itself ----------
// env = { url, key } (Supabase's own address and service key, which a function always has); doFetch lets the test pretend.
export function makeHandler(env, doFetch = fetch) {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type, apikey, authorization', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  const db = async (path, opts = {}) => {
    const res = await doFetch(`${env.url}/rest/v1/${path}`, {
      ...opts,
      headers: { apikey: env.key, Authorization: `Bearer ${env.key}`, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`database ${res.status}: ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };

  async function getKeys() {
    let rows = await db('push_keys?id=eq.1&select=public_key,private_jwk');
    if (!rows.length) {
      const k = await makeKeys();
      // if two calls race, the first one wins and the other reads it back
      await db('push_keys?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: JSON.stringify({ id: 1, public_key: k.publicKey, private_jwk: k.privateJwk }) });
      rows = await db('push_keys?id=eq.1&select=public_key,private_jwk');
    }
    return { publicKey: rows[0].public_key, privateJwk: rows[0].private_jwk };
  }

  async function notify(kind, id) {
    // claim the row: only the first call for a row sends anything (so a repeated or forged call can't make duplicates)
    const table = kind === 'msg' ? 'messages' : 'game_invites';
    const cols = kind === 'msg' ? 'id,from_id,to_id,body' : 'id,from_id,to_id';
    const claimed = await db(`${table}?id=eq.${id}&pushed_at=is.null&select=${cols}`, {
      method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ pushed_at: new Date().toISOString() }),
    });
    if (!claimed || !claimed.length) return { sent: 0, why: 'already sent or gone' };
    const row = claimed[0];
    const subs = await db(`push_subs?user_id=eq.${row.to_id}&select=endpoint,p256dh,auth`);
    if (!subs.length) return { sent: 0, why: 'no devices' };
    const from = await db(`profiles?id=eq.${row.from_id}&select=username`);
    const name = from[0] ? from[0].username : 'A friend';
    const note = kind === 'msg' ? messageNote(name, row.body, row.id) : inviteNote(name, row.id);
    const keys = await getKeys();
    let sent = 0, removed = 0;
    await Promise.all(subs.map(async (s) => {
      try {
        const status = await sendPush(s, note, keys, doFetch);
        if (status >= 200 && status < 300) sent++;
        else if (status === 404 || status === 410) {   // the device switched notifications off or was reset
          removed++;
          await db(`push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        } else console.warn('push service said', status);
      } catch (e) { console.warn('push failed', e && e.message); }
    }));
    return { sent, removed };
  }

  return async function handler(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      if (req.method === 'GET') return json({ key: (await getKeys()).publicKey });
      if (req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const id = Number(b.id);
        if ((b.kind !== 'msg' && b.kind !== 'invite') || !Number.isSafeInteger(id) || id < 1) return json({ error: 'bad request' }, 400);
        return json(await notify(b.kind, id));
      }
      return json({ error: 'not found' }, 404);
    } catch (e) {
      console.error(e);
      return json({ error: String((e && e.message) || e) }, 500);
    }
  };
}

// when Supabase runs this file, start serving (the test file imports the pieces above instead)
if (typeof Deno !== 'undefined' && Deno.serve) {
  Deno.serve(makeHandler({ url: Deno.env.get('SUPABASE_URL'), key: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') }));
}
