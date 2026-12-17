// Daily reward (owner's request, v10.6): a login streak. Once a UTC day, on login, the database's claim_daily pays a
// little money; every 7th day in a row (7, 14, 21...) pays much more. This shows the pop-up with the week's track.
// The amounts here only draw the track: the database (daily_amount in supabase.sql) decides what is paid. Keep them equal.
import { claimDaily } from './accounts.js';

export function dailyAmount(day) {
  const base = day % 7 === 0 ? Math.min(250, 50 + 50 * (day / 7)) : [0, 10, 15, 20, 25, 30, 40][day % 7];
  return Math.round(base * 2.5);   // v10.7: x2.5 (owner's request); Postgres round() also rounds .5 up
}
const money = (c) => '$' + (c / 100).toFixed(2);

let asked = null;   // account id already asked this page load
export async function checkDaily(accountId, inGame) {
  if (!accountId || asked === accountId) return;
  asked = accountId;
  const res = await claimDaily();
  if (!res || !res.claimed) return;
  const show = () => showDaily(res.streak | 0, res.bonus_cents | 0);
  if (inGame && inGame()) { const t = setInterval(() => { if (!inGame()) { clearInterval(t); show(); } }, 2000); } else show();
}

function showDaily(streak, bonus) {
  document.getElementById('daily-pop')?.remove();
  const start = Math.floor((streak - 1) / 7) * 7 + 1;   // the week this day is in
  let days = '';
  for (let d = start; d < start + 7; d++) {
    const cls = d < streak ? 'done' : d === streak ? 'today' : '';
    days += `<div class="daily-day ${cls}${d % 7 === 0 ? ' big' : ''}"><b>Day ${d}</b><span>${money(dailyAmount(d))}</span></div>`;
  }
  const nextBig = Math.ceil((streak + 1) / 7) * 7;
  const el = document.createElement('div');
  el.id = 'daily-pop'; el.className = 'overlay';
  el.innerHTML = `<div class="panel daily-panel"><h2>Daily reward</h2>
    <p class="daily-got">Day ${streak} in a row: <b>+${money(bonus)}</b></p>
    <div class="daily-track">${days}</div>
    <p class="muted">Come back tomorrow for ${money(dailyAmount(streak + 1))}. Day ${nextBig} pays ${money(dailyAmount(nextBig))}. Miss a day and the streak starts again. Earned money only, never bought or cashed out.</p>
    <button class="primary" id="daily-ok">Collect</button></div>`;
  document.body.appendChild(el);
  const close = () => el.remove();
  el.querySelector('#daily-ok').onclick = close;
  el.addEventListener('click', (e) => { if (e.target === el) close(); });
}
