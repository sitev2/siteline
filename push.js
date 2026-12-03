// Notifications on phones and iPads (friend messages + game invites), also when SITELINE is closed.
// How it fits together:
//   sw.js            the service worker: shows the notification when the server sends one, opens the game when tapped
//   push-function.js the server side (runs in Supabase, see SUPABASE.md): sends one when a friend writes or invites you
//   this file        the on/off switch: asks the device for permission, gets a "subscription" and saves it on the account
// The switch is per device AND per account (`siteline-push` = the id of the account that turned it on here), so a second
// account on the same iPad doesn't get notifications unless it turns them on itself.
// iPad / iPhone only allow this for a game added to the Home Screen (Share → Add to Home Screen, iOS 16.4 or newer).
import { CONFIG } from './config.js';
import * as acct from './accounts.js';
import { icon } from './icons.js';

const FLAG = 'siteline-push';
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
let hooks = { toast() {}, wake() {} };
let busy = false;
let note = '';          // the line under the switch (why it didn't work, or what to do)
let swReg = null;
let savedFor = '';      // "account|device" already saved on the account this visit (no need to save it again at every change)

const read = () => { try { return localStorage.getItem(FLAG) || ''; } catch (e) { return ''; } };
const write = (v) => { try { if (v) localStorage.setItem(FLAG, v); else localStorage.removeItem(FLAG); } catch (e) { /* ignore */ } };
const myId = () => { const p = acct.currentProfile(); return p ? p.id : ''; };

const isApple = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const installed = () => !!(navigator.standalone || (window.matchMedia && (matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches)));
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushOn = () => !!myId() && read() === myId() && pushSupported() && Notification.permission === 'granted';

const keyBytes = (b64) => {
  const s = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
};

async function register() {
  if (swReg) return swReg;
  swReg = await navigator.serviceWorker.register('sw.js');
  return navigator.serviceWorker.ready;
}

async function publicKey() {
  let res;
  try { res = await fetch(CONFIG.supabaseUrl.replace(/\/+$/, '') + '/functions/v1/push'); } catch (e) { throw new Error("Couldn't reach the game's server. Check your internet and try again."); }
  const data = res.ok ? await res.json().catch(() => null) : null;
  if (!data || !data.key) throw new Error("Notifications aren't set up on the game's server yet. The owner needs to finish the steps in SUPABASE.md (\"Notifications\").");
  return data.key;
}

async function subscribe(reg) {
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(await publicKey()) });
  const j = sub.toJSON();
  const tag = `${myId()}|${j.endpoint}`;
  if (savedFor !== tag) { await acct.pushSave(j.endpoint, j.keys && j.keys.p256dh, j.keys && j.keys.auth); savedFor = tag; }
  return sub;
}

// ---------- turning it on and off ----------
async function turnOn() {
  if (!acct.loggedIn()) throw new Error('Log in to an account first.');
  if (!pushSupported()) {
    throw new Error(isApple()
      ? (installed()
        ? 'This iPad needs iPadOS 16.4 or newer to show notifications.'
        : 'On iPad and iPhone this only works from the Home Screen: tap Share, then "Add to Home Screen", then open SITELINE from there and turn it on again.')
      : "This browser can't show notifications.");
  }
  // asked first, straight from the tap (iPad refuses to ask after a wait)
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
  if (perm !== 'granted') {
    throw new Error(perm === 'denied'
      ? 'Notifications are blocked for SITELINE. Turn them on in the iPad\'s Settings → Notifications → SITELINE (or the browser\'s site settings), then try again.'
      : 'You didn\'t allow notifications.');
  }
  try { await subscribe(await register()); } catch (e) {
    if (/^Notifications aren't set up|^Couldn't reach/.test(e && e.message)) throw e;
    throw new Error(`Couldn't sign this device up for notifications (${(e && e.message) || 'unknown error'}).`);
  }
  write(myId());
}

async function turnOff() {
  try {
    if (pushSupported()) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg && await reg.pushManager.getSubscription();
      if (sub) { await acct.pushRemove(sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    }
  } finally { write(''); savedFor = ''; }
}

async function toggle() {
  if (busy) return;
  busy = true; note = ''; paint();
  try {
    if (pushOn()) { await turnOff(); hooks.toast('[[bell]] Notifications off', 2500); } else { await turnOn(); hooks.toast('[[bell]] Notifications on', 2500); }
  } catch (e) { note = (e && e.message) || 'Something went wrong.'; }
  busy = false; paint();
}

// on login / start-up: if this account turned it on here, make sure the device is still signed up (keys can change, a device can be reset)
async function resync() {
  if (!pushOn()) return;
  try { await subscribe(await register()); } catch (e) { /* the switch stays as it was; the next start tries again */ }
}

// call before logging out: this device stops getting the account's notifications (turning it back on is automatic at the next login)
export async function releaseDevice() {
  if (!pushSupported() || !acct.loggedIn() || read() !== myId()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg && await reg.pushManager.getSubscription();
    if (sub) await Promise.race([acct.pushRemove(sub.endpoint), new Promise(r => setTimeout(r, 3000))]);
  } catch (e) { /* ignore */ }
}

// ---------- the switch on screen (every .push-toggle button; every .push-note line) ----------
function paint() {
  const logged = acct.loggedIn();
  const on = pushOn();
  for (const b of $$('.push-toggle')) {
    b.classList.toggle('hidden', !logged);
    b.classList.toggle('is-on', on);
    b.disabled = busy;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.innerHTML = `${icon('bell')}<span>Notifications: ${busy ? '…' : on ? 'On' : 'Off'}</span>`;
  }
  for (const n of $$('.push-note')) {
    n.textContent = logged ? note : '';
    n.classList.toggle('hidden', !logged || !note);
  }
}

export function initPush(h) {
  hooks = { ...hooks, ...h };
  for (const b of $$('.push-toggle')) b.addEventListener('click', toggle);
  acct.onAccountChange(() => { note = ''; paint(); resync(); });
  if ('serviceWorker' in navigator) {
    // the service worker asks the game to look for news right away (a notification just arrived / was tapped)
    navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.t === 'beat') hooks.wake(); });
    // already switched on for this account? keep the worker registered so pushes arrive
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && read()) register().catch(() => {});
  }
  paint();
  resync();
}
