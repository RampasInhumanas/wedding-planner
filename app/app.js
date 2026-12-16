import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY, VERSION } from './config.js';

const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
const $app = document.getElementById('app');
const $sheetRoot = document.getElementById('sheet-root');

// ---------- State ----------
const S = {
  session: null, me: null, members: [], settings: null,
  tasks: [], costs: [], guests: [], ideas: [],
  loaded: false, error: '',
  planView: 'list', planWho: 'all', showLater: false, showDone: false,
  guestView: 'list', guestSide: 'all', guestQuery: '',
  ideaTopic: 'All',
  sheet: null, // { table, id, isNew }
  img: {},     // image_path -> signed url
};

// ---------- Helpers ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => isoDay(new Date());
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return isoDay(d); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
const fmtDay = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
const fmtLong = (iso) => iso ? new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';
const fmtMonth = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
const num = (v) => (v === null || v === undefined || v === '') ? 0 : Number(v);
const money = (v) => {
  const n = num(v);
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP', minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }).format(n);
};
const who = (o) => ({ rob: 'Rob', ruth: 'Ruth', both: 'Both' }[o] || 'Both');
const plural = (n, a, b) => `${n} ${n === 1 ? a : (b || a + 's')}`;
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2600);
}

const ICON = {
  home: '<path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10"/>',
  plan: '<path d="M10 6h10M10 12h10M10 18h10M4 6l1.2 1.2L7.5 5M4 12l1.2 1.2L7.5 11M4 18l1.2 1.2L7.5 17"/>',
  money: '<path d="M16.5 7.5A4 4 0 0 0 9 9.5V19M6 13h7M6 19h12"/>',
  guests: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17.5" cy="9" r="2.4"/><path d="M16 14.5a5 5 0 0 1 5.5 5"/>',
  ideas: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>',
  gear: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  case: '<path d="M4 8h16v11H4zM9 8V5h6v3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  tick: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  photo: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20 16l-5-5-8 8"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  note: '<path d="M6 4h9l4 4v12H6zM9 12h7M9 16h5"/>',
};
const icon = (n, s = 20, sw = 1.8) => `<svg aria-hidden="true" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${ICON[n]}</svg>`;

const TINTS = ['#E6EBDF', '#F1E4D8', '#E9E2EF', '#EFEBDD', '#E3ECEA'];
const tint = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return TINTS[h % TINTS.length]; };

// ---------- Data ----------
const TABLES = {
  tasks: { order: ['due_date', { ascending: true, nullsFirst: false }] },
  costs: { order: ['created_at', { ascending: true }] },
  guests: { order: ['name', { ascending: true }] },
  ideas: { order: ['created_at', { ascending: false }] },
};

async function loadTable(t) {
  const [col, opt] = TABLES[t].order;
  const { data, error } = await sb.from(t).select('*').order(col, opt);
  if (error) throw error;
  S[t] = data;
  if (t === 'ideas') await ensureImages();
}

async function loadSettings() {
  const { data, error } = await sb.from('settings').select('*').eq('id', 1).maybeSingle();
  if (error) throw error;
  S.settings = data;
}

async function loadAll() {
  try {
    const { data: members, error } = await sb.from('members').select('*');
    if (error) throw error;
    S.members = members || [];
    const email = (S.session?.user?.email || '').toLowerCase();
    S.me = S.members.find((m) => m.email.toLowerCase() === email) || null;
    if (!S.me) { S.loaded = true; render(); return; }
    await Promise.all([loadSettings(), ...Object.keys(TABLES).map(loadTable)]);
    S.loaded = true; S.error = '';
  } catch (e) {
    console.error(e); S.error = 'Couldn’t load your data. Check your connection and pull to refresh.';
    S.loaded = true;
  }
  render();
}

async function ensureImages() {
  const need = S.ideas.filter((i) => i.image_path && !S.img[i.image_path]).map((i) => i.image_path);
  if (!need.length) return;
  const { data } = await sb.storage.from('ideas').createSignedUrls(need, 60 * 60 * 12);
  (data || []).forEach((d) => { if (d.signedUrl) S.img[d.path] = d.signedUrl; });
}

let channel = null;
function subscribe() {
  if (channel) return;
  const refresh = {};
  channel = sb.channel('db');
  ['tasks', 'costs', 'guests', 'ideas', 'settings'].forEach((t) => {
    refresh[t] = debounce(async () => {
      try { t === 'settings' ? await loadSettings() : await loadTable(t); render(); } catch (e) { console.error(e); }
    }, 300);
    channel.on('postgres_changes', { event: '*', schema: 'public', table: t }, () => refresh[t]());
  });
  channel.subscribe();
}

async function update(table, id, patch) {
  const q = table === 'settings' ? sb.from('settings').update(patch).eq('id', 1) : sb.from(table).update(patch).eq('id', id);
  const { error } = await q;
  if (error) { console.error(error); toast('Couldn’t save. Check your connection.'); return false; }
  return true;
}

function localPatch(table, id, patch) {
  if (table === 'settings') { Object.assign(S.settings, patch); return; }
  const r = S[table].find((x) => x.id === id); if (r) Object.assign(r, patch);
}

async function create(table, row) {
  const { data, error } = await sb.from(table).insert(row).select().single();
  if (error) { console.error(error); toast('Couldn’t add that. Check your connection.'); return null; }
  S[table].push(data);
  return data;
}

async function remove(table, id) {
  const row = S[table].find((x) => x.id === id);
  const { error } = await sb.from(table).delete().eq('id', id);
  if (error) { toast('Couldn’t delete that.'); return; }
  if (table === 'ideas' && row?.image_path) await sb.storage.from('ideas').remove([row.image_path]);
  S[table] = S[table].filter((x) => x.id !== id);
}

// ---------- Derived ----------
function taskBuckets() {
  const t0 = today(), wk = addDays(t0, 6), mo = addDays(t0, 30);
  let list = S.tasks;
  if (S.planWho !== 'all') list = list.filter((t) => t.owner === S.planWho);
  const open = list.filter((t) => !t.done);
  return {
    overdue: open.filter((t) => t.due_date && t.due_date < t0),
    week: open.filter((t) => t.due_date && t.due_date >= t0 && t.due_date <= wk),
    month: open.filter((t) => t.due_date && t.due_date > wk && t.due_date <= mo),
    later: open.filter((t) => !t.due_date || t.due_date > mo),
    done: list.filter((t) => t.done),
  };
}

function moneySummary() {
  const budget = num(S.settings?.budget_total);
  const paid = S.costs.reduce((a, c) => a + num(c.paid), 0);
  const committed = S.costs.filter((c) => c.status === 'booked').reduce((a, c) => a + Math.max(num(c.cost) - num(c.paid), 0), 0);
  const left = budget - paid - committed;
  const t0 = today();
  const next = S.costs.filter((c) => c.next_payment_due && c.next_payment_due >= t0)
    .sort((a, b) => a.next_payment_due.localeCompare(b.next_payment_due))[0] || null;
  return { budget, paid, committed, left, next };
}

// Counts people: each plus-one counts as an extra person alongside their guest.
function guestCounts(list = S.guests) {
  const people = (arr) => arr.reduce((a, g) => a + 1 + (g.plus_one ? 1 : 0), 0);
  return {
    total: people(list),
    yes: people(list.filter((g) => g.rsvp === 'yes')),
    no: people(list.filter((g) => g.rsvp === 'no')),
    awaiting: people(list.filter((g) => g.rsvp === 'awaiting')),
    invited: list.filter((g) => g.invited).length,
  };
}

// ---------- Render ----------
function currentTab() {
  const h = (location.hash || '#home').slice(1);
  return ['home', 'plan', 'money', 'guests', 'ideas'].includes(h) ? h : 'home';
}

function render() {
  if (!S.session) { renderLogin(); return; }
  if (!S.loaded) { $app.innerHTML = '<div class="loading">Loading…</div>'; return; }
  if (!S.me) {
    $app.innerHTML = `<div class="login"><h1>Not set up yet</h1><p>This account (${esc(S.session.user.email)}) isn’t on the planner yet. Ask Rob to add it.</p><button class="btn" data-act="signout">Sign out</button></div>`;
    return;
  }
  const tab = currentTab();
  const body = { home: viewHome, plan: viewPlan, money: viewMoney, guests: viewGuests, ideas: viewIdeas }[tab]();
  const fabLabel = { home: null, plan: 'Add a to-do', money: 'Add a cost or supplier', guests: 'Add a guest', ideas: 'Add an idea' }[tab];
  const scroll = window.scrollY;
  const keepFocus = document.activeElement?.id === 'guest-search';
  $app.innerHTML = `
    <main class="page">${S.error ? `<div class="banner">${esc(S.error)}</div>` : ''}${body}</main>
    ${fabLabel ? `<button class="fab" data-act="add" aria-label="${fabLabel}">${icon('plus', 24, 2)}</button>` : ''}
    ${tabBar(tab)}`;
  window.scrollTo(0, scroll);
  if (keepFocus) { const i = document.getElementById('guest-search'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}

function tabBar(active) {
  const tabs = [['home', 'Home'], ['plan', 'Plan'], ['money', 'Money'], ['guests', 'Guests'], ['ideas', 'Ideas']];
  return `<nav class="tabs" aria-label="Main"><div class="in">${tabs.map(([k, l]) =>
    `<a href="#${k}"${k === active ? ' aria-current="page"' : ''}><span>${icon(k)}</span>${l}</a>`).join('')}</div></nav>`;
}

function renderLogin(msg = '') {
  $app.innerHTML = `
  <form class="login" id="login-form">
    <img class="rings" src="icons/icon-192.png" alt="">
    <h1>Our wedding planner</h1>
    <p class="small">For Rob and Ruth only. Sign in with the email and password Rob set up for you.</p>
    <div class="field"><label for="li-email">Email</label><input id="li-email" type="email" autocomplete="username" required></div>
    <div class="field"><label for="li-pass">Password</label><input id="li-pass" type="password" autocomplete="current-password" required></div>
    ${msg ? `<div class="err" role="alert">${esc(msg)}</div>` : ''}
    <button class="btn primary" type="submit">Sign in</button>
  </form>`;
}

// Home
function viewHome() {
  const wd = S.settings?.wedding_date || '2027-08-07';
  const days = daysBetween(today(), wd);
  const names = ['rob', 'ruth'].map((n) => S.members.find((m) => m.name === n)?.display_name).filter(Boolean);
  const title = names.length === 2 ? `${names[0]} &amp; ${names[1]}` : 'Rob &amp; Ruth';
  const allOpen = S.tasks.filter((t) => !t.done);
  const t0 = today();
  const overdue = allOpen.filter((t) => t.due_date && t.due_date < t0).length;
  const week = allOpen.filter((t) => t.due_date && t.due_date >= t0 && t.due_date <= addDays(t0, 6)).length;
  const m = moneySummary();
  const g = guestCounts();
  const sup = S.costs.filter((c) => c.kind === 'supplier');
  const booked = sup.filter((c) => c.status === 'booked').length;
  const nextSup = sup.find((c) => c.status !== 'booked');
  const coming = allOpen.filter((t) => t.due_date && t.due_date >= t0).sort((a, b2) => a.due_date.localeCompare(b2.due_date)).slice(0, 3);
  const latest = S.ideas.slice(0, 3);
  const pct = (v) => m.budget > 0 ? Math.min(100, (v / m.budget) * 100) : 0;
  return `
  <div class="top"><h1>${title}</h1><button class="icon-btn" data-act="settings" aria-label="Settings">${icon('gear')}</button></div>
  <section class="hero" aria-label="Countdown">
    <div class="num">${days > 0 ? days : (days === 0 ? '♥' : '♥')}</div>
    <div><div class="lbl">${days > 1 ? 'days to go' : days === 1 ? 'day to go' : days === 0 ? 'Today’s the day' : 'Married!'}</div><div class="sub">${esc(fmtLong(wd))}</div></div>
  </section>
  <div class="grid2">
    <a class="sum" href="#plan"><div class="k">${icon('plan', 16)}Plan</div>
      <div class="v">${week} due this week</div>
      <div class="s${overdue ? ' warn' : ''}">${overdue ? `${overdue} overdue` : `${allOpen.length} still to do`}</div></a>
    <a class="sum" href="#money"><div class="k">${icon('money', 16)}Money</div>
      ${m.budget > 0 ? `<div class="v">${money(m.paid)} <span class="small" style="font-weight:400">of ${money(m.budget)}</span></div>
      <div class="bar"><div style="width:${pct(m.paid)}%;background:var(--accent)"></div><div style="width:${pct(m.committed)}%;background:var(--mid)"></div></div>` : `<div class="v">${money(m.paid)} paid</div>`}
      <div class="s">${m.next ? `${esc(m.next.name || 'Payment')} ${money(m.next.next_payment_amount)} due ${esc(fmtDay(m.next.next_payment_due))}` : (m.budget > 0 ? `${money(m.left)} left` : 'Set your budget')}</div></a>
    <a class="sum" href="#guests"><div class="k">${icon('guests', 16)}Guests</div>
      <div class="v">${plural(g.total, 'guest')}</div>
      <div class="s">${g.total === 0 ? 'Add your first guest' : g.invited === 0 ? 'Invites not sent yet' : `${g.yes} coming · ${g.awaiting} awaiting`}</div></a>
    <a class="sum" href="#money"><div class="k">${icon('case', 16)}Suppliers</div>
      <div class="v">${booked} of ${sup.length} booked</div>
      <div class="s">${sup.length === 0 ? 'Add your first supplier' : nextSup ? `${esc(nextSup.name || 'Unnamed')} next` : 'All booked'}</div></a>
  </div>
  <section class="sec">
    <div class="sec-head"><h2>Coming up</h2><a class="link-btn" href="#plan" data-act="timeline">Timeline</a></div>
    <div class="card">${coming.length ? coming.map((t) => `
      <button class="row" data-open="tasks:${t.id}"><div class="datebox"><b>${new Date(t.due_date + 'T12:00:00').getDate()}</b><span>${new Date(t.due_date + 'T12:00:00').toLocaleDateString('en-GB', { month: 'short' })}</span></div>
      <div class="main"><div class="t">${esc(t.title || 'Untitled')}</div></div><div class="small">${who(t.owner)}</div></button>`).join('') : '<div class="empty">Nothing coming up.</div>'}</div>
  </section>
  <section class="sec">
    <div class="sec-head"><h2>Latest ideas</h2><a class="link-btn" href="#ideas">All ideas</a></div>
    ${latest.length ? `<div class="strip">${latest.map((i) => {
      const url = i.image_path && S.img[i.image_path];
      return `<button class="mini${url ? ' img' : ''}" data-open="ideas:${i.id}" style="${url ? `background-image:url('${esc(url)}')` : `background:${tint(i.topic || i.title)}`}">${esc(i.title || i.topic || 'Idea')}</button>`;
    }).join('')}</div>` : '<div class="card"><div class="empty">No ideas yet. Add some in the Ideas tab.</div></div>'}
  </section>`;
}

// Plan
function taskRow(t) {
  const t0 = today();
  const late = !t.done && t.due_date && t.due_date < t0;
  const meta = [t.done ? 'Done' : (t.due_date ? (late ? `Due ${fmtDay(t.due_date)}` : fmtDay(t.due_date)) : 'No date'), who(t.owner)].join(' · ');
  return `<div class="row${t.done ? ' done' : ''}">
    <button class="check${t.done ? ' on' : ''}" data-toggle="${t.id}" aria-label="${t.done ? 'Mark not done' : 'Mark done'}: ${esc(t.title)}" aria-pressed="${t.done}"><span>${t.done ? icon('tick', 16, 2.4) : ''}</span></button>
    <button class="main" data-open="tasks:${t.id}" style="background:none;border:0;padding:6px 0;text-align:left"><div class="t">${esc(t.title || 'Untitled')}</div><div class="m${late ? ' warn' : ''}">${esc(meta)}</div></button>
  </div>`;
}

function viewPlan() {
  const seg = `<div class="seg" role="group" aria-label="View">
    <button aria-pressed="${S.planView === 'list'}" data-set="planView:list">List</button>
    <button aria-pressed="${S.planView === 'timeline'}" data-set="planView:timeline">Timeline</button></div>`;
  const chips = `<div class="chips" role="group" aria-label="Who">${[['all', 'All'], ['rob', 'Rob'], ['ruth', 'Ruth'], ['both', 'Both']].map(([k, l]) =>
    `<button class="chip" aria-pressed="${S.planWho === k}" data-set="planWho:${k}">${l}</button>`).join('')}</div>`;
  const b = taskBuckets();
  if (S.planView === 'timeline') return `<div class="top"><h1>Plan</h1></div>${seg}${chips}${viewTimeline()}`;
  const sec = (title, list, extra = '') => list.length ? `<section class="sec"><div class="sec-head"><h2>${title}</h2><span class="small">${list.length}</span></div><div class="card">${list.map(taskRow).join('')}${extra}</div></section>` : '';
  const laterShown = S.showLater ? b.later : b.later.slice(0, 5);
  const more = b.later.length > 5 ? `<button class="row" data-act="toggleLater" style="min-height:44px"><div class="main small">${S.showLater ? 'Show fewer' : `${b.later.length - 5} more, through to the big day`}</div><span class="link-btn">${S.showLater ? 'Hide' : 'Show'}</span></button>` : '';
  const empty = !b.overdue.length && !b.week.length && !b.month.length && !b.later.length;
  return `<div class="top"><h1>Plan</h1></div>${seg}${chips}
    ${empty ? '<div class="card"><div class="empty">Nothing left to do here.</div></div>' : ''}
    ${b.overdue.length ? sec('Overdue', b.overdue).replace('<span class="small">', '<span class="small" style="color:var(--warn);font-weight:600">') : ''}
    ${sec('This week', b.week)}${sec('Next 30 days', b.month)}
    ${b.later.length ? `<section class="sec"><div class="sec-head"><h2>Later</h2><span class="small">${b.later.length}</span></div><div class="card">${laterShown.map(taskRow).join('')}${more}</div></section>` : ''}
    ${b.done.length ? `<section class="sec"><div class="sec-head"><h2>Done</h2><button class="link-btn" data-act="toggleDone">${S.showDone ? 'Hide' : `Show ${b.done.length}`}</button></div>${S.showDone ? `<div class="card">${b.done.map(taskRow).join('')}</div>` : ''}</section>` : ''}`;
}

function viewTimeline() {
  let list = S.tasks.filter((t) => t.due_date);
  if (S.planWho !== 'all') list = list.filter((t) => t.owner === S.planWho);
  list = list.slice().sort((a, b) => a.due_date.localeCompare(b.due_date));
  const wd = S.settings?.wedding_date || '2027-08-07';
  const months = [];
  list.forEach((t) => { const k = t.due_date.slice(0, 7); let m = months.find((x) => x.k === k); if (!m) months.push(m = { k, items: [] }); m.items.push(t); });
  const before = months.filter((m) => m.k <= wd.slice(0, 7));
  const after = months.filter((m) => m.k > wd.slice(0, 7));
  const block = (m) => `<div class="tl-month">${esc(fmtMonth(m.k + '-01'))}</div><div class="card">${m.items.map(taskRow).join('')}</div>`;
  return `<div class="timeline">${before.map(block).join('')}
    <div class="tl-end">The wedding · ${esc(fmtLong(wd))}<div class="small" style="font-weight:400;color:var(--softtext)">Day-of schedule coming in a later version</div></div>
    ${after.map(block).join('')}</div>`;
}

// Money
const STATUS_LABEL = { booked: 'Booked', quoted: 'Quoted', researching: 'Researching' };
function costRow(c) {
  const sub = [c.category, c.status === 'booked' || num(c.paid) > 0 ? (num(c.paid) > 0 ? (c.cost === null || c.cost === undefined ? `${money(c.paid)} paid` : `${money(c.paid)} of ${money(c.cost)} paid`) : 'Nothing paid yet') : (c.kind === 'item' ? 'Other cost' : '')].filter(Boolean).join(' · ');
  return `<button class="row" data-open="costs:${c.id}" style="min-height:58px"><div class="main"><div class="t" style="font-weight:500">${esc(c.name || 'Untitled')}</div><div class="m">${esc(sub)}</div></div>
    <div style="display:flex;flex-direction:column;align-items:flex-end;gap:4px"><span class="pill p-${c.status}">${STATUS_LABEL[c.status]}</span><div style="font-size:13px;font-weight:600">${c.cost !== null && c.cost !== undefined ? (c.status === 'booked' ? '' : '~') + money(c.cost) : '–'}</div></div></button>`;
}

function viewMoney() {
  const m = moneySummary();
  const pct = (v) => m.budget > 0 ? Math.min(100, Math.max(0, (v / m.budget) * 100)) : 0;
  const groups = [['booked', 'Booked'], ['quoted', 'Quoted'], ['researching', 'Still to find']];
  return `<div class="top"><h1>Money</h1></div>
  <div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:10px">
    <div style="display:flex;align-items:baseline;justify-content:space-between"><div class="small" style="font-weight:500">Total budget</div>
      <button class="link-btn" data-act="settings" style="font-family:var(--head);font-size:26px;color:var(--text)">${m.budget > 0 ? money(m.budget) : 'Set budget'}</button></div>
    <div class="bar" style="height:10px"><div style="width:${pct(m.paid)}%;background:var(--accent)"></div><div style="width:${pct(m.committed)}%;background:var(--mid)"></div></div>
    <div class="legend">
      <div><div class="k"><span class="sw" style="background:var(--accent)"></span>Paid</div><b>${money(m.paid)}</b></div>
      <div><div class="k"><span class="sw" style="background:var(--mid)"></span>Committed</div><b>${money(m.committed)}</b></div>
      <div><div class="k"><span class="sw" style="background:var(--track)"></span>Left</div><b style="${m.left < 0 ? 'color:var(--warn)' : ''}">${m.budget > 0 ? money(m.left) : '–'}</b></div>
    </div>
  </div>
  ${m.next ? `<button class="banner" data-open="costs:${m.next.id}"><div style="flex:1"><div style="font-size:12px;font-weight:500">Next payment</div><div style="font-size:15px;font-weight:600">${esc(m.next.name)} · ${money(m.next.next_payment_amount)}</div></div><div style="font-size:13px;font-weight:600">${esc(fmtDay(m.next.next_payment_due))}</div></button>` : ''}
  ${S.costs.length ? groups.map(([k, l]) => {
    const list = S.costs.filter((c) => c.status === k);
    return list.length ? `<section class="sec"><div class="sec-head"><h2>${l}</h2><span class="small">${list.length}</span></div><div class="card">${list.map(costRow).join('')}</div></section>` : '';
  }).join('') : '<div class="card"><div class="empty">No suppliers or costs yet. Tap + to add one.</div></div>'}`;
}

// Guests
function guestRow(g) {
  const note = [g.plus_one ? 'Plus-one' : '', g.dietary, g.is_child ? 'Child' : '', g.table_no ? `Table ${g.table_no}` : ''].filter(Boolean).join(' · ');
  const label = { yes: 'Coming', no: 'Can’t come', awaiting: 'Awaiting' }[g.rsvp];
  return `<button class="row" data-open="guests:${g.id}" style="min-height:48px"><div class="main"><div class="t">${esc(g.name || 'Unnamed')}</div>${note ? `<div class="m">${esc(note)}</div>` : ''}</div><span class="pill p-${g.rsvp}">${label}</span></button>`;
}

function filteredGuests() {
  let list = S.guests;
  if (S.guestSide !== 'all') list = list.filter((g) => g.side === S.guestSide || g.side === 'both');
  const q = S.guestQuery.trim().toLowerCase();
  if (q) list = list.filter((g) => (g.name + ' ' + g.household + ' ' + g.dietary).toLowerCase().includes(q));
  return list;
}

function guestListHtml() {
  const list = filteredGuests();
  if (!S.guests.length) return '<div class="card"><div class="empty">No guests yet. Tap + to add one.</div></div>';
  if (!list.length) return '<div class="card"><div class="empty">No guests match.</div></div>';
  const groups = {};
  list.forEach((g) => { const k = g.household.trim() || '​Other guests'; (groups[k] ||= []).push(g); });
  const keys = Object.keys(groups).sort((a, b) => a.localeCompare(b));
  return `<div class="card">${keys.map((k) => `<div class="group-h"><span>${esc(k.replace('​', ''))}</span><span>${groups[k].length}</span></div>${groups[k].map(guestRow).join('')}`).join('')}</div>`;
}

function viewGuests() {
  const c = guestCounts();
  const seg = `<div class="seg" role="group" aria-label="View">
    <button aria-pressed="${S.guestView === 'list'}" data-set="guestView:list">Guest list</button>
    <button aria-pressed="${S.guestView === 'seating'}" data-set="guestView:seating">Seating</button></div>`;
  const stats = `<div class="stats">
    <div class="stat" style="background:#fff;border:1px solid var(--border)"><b>${c.total}</b><span>On list</span></div>
    <div class="stat" style="background:var(--yes-bg);color:var(--yes-fg)"><b>${c.yes}</b><span>Coming</span></div>
    <div class="stat" style="background:var(--no-bg);color:var(--no-fg)"><b>${c.no}</b><span>Can’t come</span></div>
    <div class="stat" style="background:var(--wait-bg);color:var(--wait-fg)"><b>${c.awaiting}</b><span>Awaiting</span></div></div>`;
  if (S.guestView === 'seating') return `<div class="top"><h1>Guests</h1></div>${seg}${stats}${viewSeating()}`;
  return `<div class="top"><h1>Guests</h1></div>${seg}${stats}
    <label class="search">${icon('search', 18)}<span class="visually-hidden">Search guests</span><input id="guest-search" type="search" placeholder="Search guests" value="${esc(S.guestQuery)}" autocomplete="off"></label>
    <div class="chips" role="group" aria-label="Side">${[['all', 'Everyone'], ['rob', 'Rob’s side'], ['ruth', 'Ruth’s side']].map(([k, l]) =>
      `<button class="chip" aria-pressed="${S.guestSide === k}" data-set="guestSide:${k}">${l}</button>`).join('')}</div>
    <div id="guest-list">${guestListHtml()}</div>`;
}

function viewSeating() {
  const going = S.guests.filter((g) => g.rsvp !== 'no');
  const tables = {};
  going.filter((g) => g.table_no).forEach((g) => { (tables[g.table_no] ||= []).push(g); });
  const unseated = going.filter((g) => !g.table_no);
  const nums = Object.keys(tables).map(Number).sort((a, b) => a - b);
  return `<p class="small" style="margin:0">Give each guest a table number (tap a guest) to seat them. A full drag-and-drop seating plan comes later.</p>
    ${nums.length ? `<div class="tables">${nums.map((n) => `<div class="card"><div class="group-h"><span>Table ${n}</span><span>${tables[n].length}</span></div>${tables[n].map((g) => `<button class="row" data-open="guests:${g.id}" style="min-height:40px;padding:6px 12px"><div class="main t" style="font-size:14px">${esc(g.name)}</div></button>`).join('')}</div>`).join('')}</div>` : ''}
    <section class="sec"><div class="sec-head"><h2>Not seated</h2><span class="small">${unseated.length}</span></div>
    <div class="card">${unseated.length ? unseated.map(guestRow).join('') : '<div class="empty">Everyone has a seat.</div>'}</div></section>`;
}

// Ideas
function viewIdeas() {
  const topics = ['All', ...[...new Set(S.ideas.map((i) => i.topic.trim()).filter(Boolean))].sort()];
  if (!topics.includes(S.ideaTopic)) S.ideaTopic = 'All';
  const list = S.ideaTopic === 'All' ? S.ideas : S.ideas.filter((i) => i.topic.trim() === S.ideaTopic);
  const tile = (i) => {
    const url = i.image_path && S.img[i.image_path];
    let host = ''; try { host = i.url ? new URL(i.url).hostname.replace(/^www\./, '') : ''; } catch { host = ''; }
    return `<button class="tile" data-open="ideas:${i.id}" style="${url ? '' : `background:${tint(i.topic || i.title)}`}">
      ${url ? `<img src="${esc(url)}" alt="${esc(i.title)}" loading="lazy">` : ''}
      <div class="tb"><div class="tk">${icon(i.kind, 13)}${esc([i.topic, i.added_by].filter(Boolean).join(' · '))}</div>
      ${i.title ? `<div class="tt">${esc(i.title)}</div>` : ''}
      ${i.note ? `<div class="tn">${esc(i.note.length > 140 ? i.note.slice(0, 140) + '…' : i.note)}</div>` : ''}
      ${host ? `<div class="tk">${esc(host)}</div>` : ''}</div></button>`;
  };
  return `<div class="top"><h1>Ideas</h1></div>
    ${topics.length > 1 ? `<div class="chips" role="group" aria-label="Topic">${topics.map((t) => `<button class="chip" aria-pressed="${S.ideaTopic === t}" data-set="ideaTopic:${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
    ${list.length ? `<div class="ideas">${list.map(tile).join('')}</div>` : '<div class="card"><div class="empty">No ideas yet. Tap + to add a photo, link or note.</div></div>'}`;
}

// ---------- Sheets (detail / edit) ----------
const FIELDS = {
  tasks: [
    { k: 'title', type: 'title', ph: 'What needs doing?' },
    { k: 'done', type: 'toggle', label: 'Done' },
    { row: [{ k: 'due_date', type: 'date', label: 'Due' }, { k: 'owner', type: 'select', label: 'Who', opts: [['both', 'Both'], ['rob', 'Rob'], ['ruth', 'Ruth']] }] },
    { k: 'category', type: 'text', label: 'Category', ph: 'e.g. Suppliers' },
    { k: 'notes', type: 'textarea', label: 'Notes' },
  ],
  costs: [
    { k: 'name', type: 'title', ph: 'Supplier or cost' },
    { k: 'status', type: 'seg', label: 'Status', opts: [['researching', 'Researching'], ['quoted', 'Quoted'], ['booked', 'Booked']] },
    { row: [{ k: 'cost', type: 'money', label: 'Cost (£)' }, { k: 'paid', type: 'money', label: 'Paid so far (£)' }] },
    { row: [{ k: 'next_payment_amount', type: 'money', label: 'Next payment (£)' }, { k: 'next_payment_due', type: 'date', label: 'Due' }] },
    { row: [{ k: 'category', type: 'text', label: 'Category', ph: 'e.g. Venue' }, { k: 'kind', type: 'select', label: 'Type', opts: [['supplier', 'Supplier'], ['item', 'Other cost']] }] },
    { k: 'contact_name', type: 'text', label: 'Contact name' },
    { row: [{ k: 'phone', type: 'tel', label: 'Phone' }, { k: 'email', type: 'email', label: 'Email' }] },
    { k: 'website', type: 'url', label: 'Website' },
    { k: 'notes', type: 'textarea', label: 'Notes' },
  ],
  guests: [
    { k: 'name', type: 'title', ph: 'Guest name' },
    { k: 'rsvp', type: 'seg', label: 'RSVP', opts: [['awaiting', 'Awaiting'], ['yes', 'Coming'], ['no', 'Can’t come']] },
    { row: [{ k: 'household', type: 'text', label: 'Family / group', ph: 'e.g. Smith family', list: 'households' }, { k: 'side', type: 'select', label: 'Side', opts: [['both', 'Both'], ['rob', 'Rob'], ['ruth', 'Ruth']] }] },
    { k: 'plus_one', type: 'toggle', label: 'Bringing a plus-one' },
    { more: [
      { k: 'invited', type: 'toggle', label: 'Invite sent' },
      { k: 'dietary', type: 'text', label: 'Dietary needs', ph: 'e.g. Vegetarian' },
      { row: [{ k: 'is_child', type: 'toggle', label: 'Child' }, { k: 'table_no', type: 'int', label: 'Table number' }] },
      { k: 'notes', type: 'textarea', label: 'Notes' },
    ] },
  ],
  ideas: [
    { k: 'kind', type: 'seg', label: 'Type', opts: [['photo', 'Photo'], ['link', 'Link'], ['note', 'Note']] },
    { k: 'photo', type: 'photo' },
    { k: 'title', type: 'title', ph: 'Give it a name' },
    { k: 'topic', type: 'text', label: 'Topic', ph: 'e.g. Flowers', list: 'topics' },
    { k: 'url', type: 'url', label: 'Link', ph: 'https://' },
    { k: 'note', type: 'textarea', label: 'Note' },
  ],
};
const TITLE_KEY = { tasks: 'title', costs: 'name', guests: 'name', ideas: 'title' };

function fieldHtml(f, r) {
  const v = r[f.k];
  const id = `f-${f.k}`;
  const list = f.list ? ` list="dl-${f.list}"` : '';
  switch (f.type) {
    case 'title': return `<div class="field"><label class="visually-hidden" for="${id}">${f.ph}</label><input class="title-input" id="${id}" type="text" data-f="${f.k}" value="${esc(v)}" placeholder="${esc(f.ph)}" autocomplete="off"></div>`;
    case 'text': case 'tel': case 'email': case 'url':
      return `<div class="field"><label for="${id}">${f.label}</label><input id="${id}" type="${f.type}" data-f="${f.k}" value="${esc(v)}" placeholder="${esc(f.ph || '')}"${list} autocomplete="off"></div>`;
    case 'textarea': return `<div class="field"><label for="${id}">${f.label}</label><textarea id="${id}" data-f="${f.k}">${esc(v)}</textarea></div>`;
    case 'date': return `<div class="field"><label for="${id}">${f.label}</label><input id="${id}" type="date" data-f="${f.k}" value="${esc(v || '')}"></div>`;
    case 'money': return `<div class="field"><label for="${id}">${f.label}</label><input id="${id}" type="number" inputmode="decimal" step="0.01" min="0" data-f="${f.k}" data-num="1" value="${v === null || v === undefined ? '' : esc(v)}"></div>`;
    case 'int': return `<div class="field"><label for="${id}">${f.label}</label><input id="${id}" type="number" inputmode="numeric" step="1" min="1" data-f="${f.k}" data-num="int" value="${v === null || v === undefined ? '' : esc(v)}"></div>`;
    case 'select': return `<div class="field"><label for="${id}">${f.label}</label><select id="${id}" data-f="${f.k}">${f.opts.map(([k, l]) => `<option value="${k}"${v === k ? ' selected' : ''}>${l}</option>`).join('')}</select></div>`;
    case 'toggle': return `<label class="toggle" for="${id}">${f.label}<input id="${id}" type="checkbox" data-f="${f.k}"${v ? ' checked' : ''}></label>`;
    case 'seg': return `<div class="field"><div class="lab">${f.label}</div><div class="seg" role="group" aria-label="${f.label}">${f.opts.map(([k, l]) => `<button type="button" aria-pressed="${v === k}" data-segf="${f.k}" data-val="${k}">${l}</button>`).join('')}</div></div>`;
    case 'photo': {
      const url = r.image_path && S.img[r.image_path];
      return `<div class="field" id="photo-field">${url ? `<img class="photo-prev" src="${esc(url)}" alt="">` : ''}
        <label class="btn" style="display:flex;align-items:center;justify-content:center;gap:8px">${icon('photo', 18)}${url ? 'Change photo' : 'Add a photo'}<input type="file" accept="image/*" data-photo="1" class="visually-hidden"></label></div>`;
    }
  }
  return '';
}

function openSheet(table, id, isNew = false) {
  const r = table === 'settings' ? S.settings : S[table].find((x) => x.id === id);
  if (!r) return;
  S.sheet = { table, id, isNew };
  const households = [...new Set(S.guests.map((g) => g.household).filter(Boolean))];
  const topics = [...new Set(S.ideas.map((i) => i.topic).filter(Boolean))];
  const lists = `<datalist id="dl-households">${households.map((h) => `<option value="${esc(h)}">`).join('')}</datalist><datalist id="dl-topics">${topics.map((h) => `<option value="${esc(h)}">`).join('')}</datalist>`;
  let body;
  if (table === 'settings') body = settingsHtml();
  else {
    const one = (f) => f.row ? `<div class="pair">${f.row.map((x) => fieldHtml(x, r)).join('')}</div>` : fieldHtml(f, r);
    body = FIELDS[table].map((f) => f.more ? `<details class="more"><summary>More details</summary><div class="more-in">${f.more.map(one).join('')}</div></details>` : one(f)).join('');
    if (table === 'costs' && (r.phone || r.email || r.website)) {
      body += `<div class="pair">${r.phone ? `<a class="btn" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="tel:${esc(r.phone)}">Call</a>` : ''}${r.email ? `<a class="btn" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="mailto:${esc(r.email)}">Email</a>` : ''}</div>`;
    }
    if (table === 'ideas' && r.url) body += `<a class="btn" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${esc(r.url)}" target="_blank" rel="noopener">Open link</a>`;
    body += `<button class="btn danger" data-act="delete">Delete</button>`;
  }
  const heading = { tasks: 'To-do', costs: 'Supplier or cost', guests: 'Guest', ideas: 'Idea', settings: 'Settings' }[table];
  $sheetRoot.innerHTML = `<div class="backdrop" data-act="close"><div class="sheet" role="dialog" aria-modal="true" aria-label="${heading}">
    <div class="grab"></div>
    <div class="sheet-top"><span class="small" style="font-weight:600">${heading}</span><span class="saved" id="saved"></span>
      <button class="icon-btn" data-act="close" aria-label="Close" style="border:0">${icon('close')}</button></div>
    ${body}${lists}</div></div>`;
  document.body.style.overflow = 'hidden';
  if (isNew) setTimeout(() => $sheetRoot.querySelector('.title-input')?.focus(), 60);
}

function settingsHtml() {
  const s = S.settings;
  return `<div class="pair">
      <div class="field"><label for="f-wedding_date">Wedding date</label><input id="f-wedding_date" type="date" data-f="wedding_date" value="${esc(s.wedding_date)}"></div>
      <div class="field"><label for="f-budget_total">Total budget (£)</label><input id="f-budget_total" type="number" inputmode="decimal" min="0" step="1" data-f="budget_total" data-num="1" value="${num(s.budget_total) || ''}"></div></div>
    ${installEvt ? '<button class="btn primary" data-act="install">Install the app on this device</button>' : ''}
    <div class="field"><div class="lab">Download your data</div><div class="pair">
      ${['tasks', 'costs', 'guests', 'ideas'].map((t) => `<button class="btn" data-export="${t}">${{ tasks: 'To-dos', costs: 'Money', guests: 'Guests', ideas: 'Ideas' }[t]} (CSV)</button>`).join('')}</div></div>
    <form class="field" id="pw-form"><label for="pw-new">Change your password</label><div style="display:flex;gap:8px"><input id="pw-new" type="password" autocomplete="new-password" minlength="8" placeholder="New password (8+ characters)" style="flex:1"><button class="btn" type="submit">Save</button></div></form>
    <p class="small" style="margin:0">Signed in as ${esc(S.me.display_name)} (${esc(S.session.user.email)}) · Version ${esc(VERSION)}</p>
    <button class="btn" data-act="signout">Sign out</button>`;
}

function closeSheet() {
  const sh = S.sheet; if (!sh) return;
  flushSave();
  S.sheet = null;
  $sheetRoot.innerHTML = '';
  document.body.style.overflow = '';
  if (sh.table !== 'settings' && S[sh.table]) {
    const r = S[sh.table].find((x) => x.id === sh.id);
    const tk = TITLE_KEY[sh.table];
    const blank = r && !String(r[tk] || '').trim() && !(sh.table === 'ideas' && (r.image_path || r.url || r.note));
    if (r && sh.isNew && blank) { remove(sh.table, sh.id).then(render); return; }
  }
  render();
}

let pending = {};
const flushSave = async () => {
  const sh = S.sheet || flushSave.last; const p = pending; pending = {};
  if (!sh || !Object.keys(p).length) return;
  const el = document.getElementById('saved'); if (el) el.textContent = 'Saving…';
  const ok = await update(sh.table, sh.id, p);
  const el2 = document.getElementById('saved'); if (el2) el2.textContent = ok ? 'Saved' : 'Not saved';
};
const saveSoon = debounce(flushSave, 500);

function queue(k, v) {
  const sh = S.sheet; if (!sh) return;
  flushSave.last = sh;
  pending[k] = v;
  if (sh.table === 'tasks' && k === 'done') pending.done_at = v ? new Date().toISOString() : null;
  localPatch(sh.table, sh.id, { ...pending });
  const el = document.getElementById('saved'); if (el) el.textContent = '…';
  saveSoon();
  render();
}

async function addNew(tab) {
  if (tab === 'plan') { const r = await create('tasks', { title: '', owner: S.planWho === 'all' ? 'both' : S.planWho }); if (r) openSheet('tasks', r.id, true); }
  if (tab === 'money') { const r = await create('costs', { name: '' }); if (r) openSheet('costs', r.id, true); }
  if (tab === 'guests') { openQuickAdd(); return; }
  if (tab === 'ideas') { const r = await create('ideas', { kind: 'note', added_by: S.me.display_name, topic: S.ideaTopic === 'All' ? '' : S.ideaTopic }); if (r) openSheet('ideas', r.id, true); }
  render();
}

async function uploadPhoto(file) {
  const sh = S.sheet; if (!sh || sh.table !== 'ideas') return;
  const el = document.getElementById('saved'); if (el) el.textContent = 'Uploading…';
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
    const path = `${sh.id}-${Date.now()}.jpg`;
    const { error } = await sb.storage.from('ideas').upload(path, blob, { contentType: 'image/jpeg' });
    if (error) throw error;
    const r = S.ideas.find((x) => x.id === sh.id);
    const old = r?.image_path;
    await update('ideas', sh.id, { image_path: path, kind: 'photo' });
    localPatch('ideas', sh.id, { image_path: path, kind: 'photo' });
    if (old) sb.storage.from('ideas').remove([old]);
    await ensureImages();
    openSheet('ideas', sh.id, sh.isNew);
    render();
    toast('Photo added');
  } catch (e) {
    console.error(e); toast('Couldn’t upload that photo.');
    const el2 = document.getElementById('saved'); if (el2) el2.textContent = '';
  }
}

function exportCsv(t) {
  const rows = S[t]; if (!rows.length) { toast('Nothing to download yet.'); return; }
  const cols = Object.keys(rows[0]);
  const cell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `wedding-${t}-${today()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

// ---------- Quick add guests ----------
// Each line is one guest. A blank line starts a new family or group. "+1" after a name (or on its own line) marks a plus-one.
const QA = { text: '', side: 'both', one: false, house: '' };

function parseGuests(text) {
  const groups = [[]];
  const plusRe = /^(?:\+\s*1|plus[\s-]*one|\+\s*guest)$/i;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.split('\t')[0].replace(/^\s*(?:[-*\u2022\u00b7]|\d+[.)])\s+/, '').trim();
    if (!line) { if (groups[groups.length - 1].length) groups.push([]); continue; }
    if (plusRe.test(line)) { const last = groups.flat().slice(-1)[0]; if (last) last.plus_one = true; continue; }
    const m = line.match(/^(.*?)[\s,]*\(?\s*(?:\+\s*1|plus[\s-]*one|\+\s*guest)\s*\)?$/i);
    const name = (m ? m[1] : line).replace(/[\s,]+$/, '').trim();
    if (name) groups[groups.length - 1].push({ name, plus_one: !!m });
  }
  return groups.filter((g) => g.length);
}

function houseName(g) {
  if (g.length < 2) return '';
  const join = (a) => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} & ${a[a.length - 1]}`;
  const parts = g.map((p) => p.name.split(/\s+/));
  const sur = parts.map((p) => (p.length > 1 ? p[p.length - 1] : ''));
  if (sur[0] && sur.every((x) => x.toLowerCase() === sur[0].toLowerCase())) return `${join(parts.map((p) => p.slice(0, -1).join(' ')))} ${sur[0]}`;
  return join(g.map((p) => p.name));
}

function qaGroups() {
  const groups = parseGuests(QA.text);
  if (!QA.one) return groups.map((g) => ({ house: houseName(g), people: g }));
  const all = groups.flat();
  return all.length ? [{ house: QA.house.trim() || houseName(all), people: all }] : [];
}

function qaPreview() {
  const gs = qaGroups();
  const n = gs.reduce((a, g) => a + g.people.length, 0);
  const plus = gs.reduce((a, g) => a + g.people.filter((p) => p.plus_one).length, 0);
  const prev = document.getElementById('qa-prev');
  const btn = document.getElementById('qa-add');
  const hw = document.getElementById('qa-house-wrap');
  if (hw) hw.hidden = !QA.one;
  const hi = document.getElementById('qa-house');
  if (hi && QA.one && !QA.house) hi.placeholder = houseName(gs[0]?.people || []) || 'e.g. Smith family';
  if (!prev) return;
  prev.innerHTML = n ? `<div class="sec-head"><h2>Preview</h2><span class="small">${plural(n, 'guest')}${plus ? ` + ${plural(plus, 'plus-one')}` : ''}</span></div>
    <div class="card">${gs.map((g) => `<div class="group-h"><span>${esc(g.house || 'On their own')}</span><span>${g.people.length}</span></div>${g.people.map((p) => `<div class="row" style="min-height:40px"><div class="main t">${esc(p.name)}</div>${p.plus_one ? '<span class="pill p-yes">+1</span>' : ''}</div>`).join('')}`).join('')}</div>` : '';
  btn.disabled = !n;
  btn.textContent = n ? `Add ${plural(n, 'guest')}` : 'Add guests';
}

function openQuickAdd() {
  Object.assign(QA, { text: '', one: false, house: '', side: S.guestSide === 'all' ? 'both' : S.guestSide });
  S.sheet = { table: 'quickguests' };
  $sheetRoot.innerHTML = `<div class="backdrop" data-act="close"><div class="sheet" role="dialog" aria-modal="true" aria-label="Add guests">
    <div class="grab"></div>
    <div class="sheet-top"><span class="small" style="font-weight:600">Add guests</span><button class="icon-btn" data-act="close" aria-label="Close" style="border:0">${icon('close')}</button></div>
    <div class="field"><label for="qa-text">Names, one per line</label>
      <textarea id="qa-text" rows="7" placeholder="Jane Smith&#10;Tom Smith&#10;&#10;Priya Patel +1" autocomplete="off"></textarea>
      <div class="small">Type or paste from your notes or a spreadsheet. Leave a <b>blank line</b> between families or groups. Put <b>+1</b> after a name for a plus-one.</div></div>
    <div class="field"><div class="lab">Whose side</div><div class="seg" role="group" aria-label="Whose side">${[['both', 'Both'], ['rob', 'Rob'], ['ruth', 'Ruth']].map(([k, l]) => `<button type="button" aria-pressed="${QA.side === k}" data-qaside="${k}">${l}</button>`).join('')}</div></div>
    <label class="toggle" for="qa-one">All one family or group<input id="qa-one" type="checkbox"></label>
    <div class="field" id="qa-house-wrap" hidden><label for="qa-house">Family or group name</label><input id="qa-house" type="text" autocomplete="off"></div>
    <div id="qa-prev" class="sec"></div>
    <div class="sticky-foot"><button class="btn primary" id="qa-add" data-act="qaAdd" disabled style="width:100%">Add guests</button></div>
  </div></div>`;
  document.body.style.overflow = 'hidden';
  setTimeout(() => document.getElementById('qa-text')?.focus(), 60);
}

async function qaAdd() {
  const rows = qaGroups().flatMap((g) => g.people.map((p) => ({ name: p.name, plus_one: p.plus_one, household: g.house, side: QA.side })));
  if (!rows.length) return;
  const btn = document.getElementById('qa-add'); btn.disabled = true; btn.textContent = 'Adding\u2026';
  const { data, error } = await sb.from('guests').insert(rows).select();
  if (error) { console.error(error); toast('Couldn\u2019t add those guests. Check your connection.'); btn.disabled = false; qaPreview(); return; }
  S.guests.push(...data);
  S.sheet = null; $sheetRoot.innerHTML = ''; document.body.style.overflow = '';
  render(); toast(`Added ${plural(data.length, 'guest')}`);
}

// ---------- Events ----------
document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act],[data-open],[data-set],[data-toggle],[data-segf],[data-export],[data-qaside]');
  if (!el) return;
  if (el.dataset.act === 'close' && e.target !== el && el.classList.contains('backdrop')) return; // clicks inside the sheet
  if (el.dataset.open) { const [t, id] = el.dataset.open.split(':'); openSheet(t, id); return; }
  if (el.dataset.set) { const [k, ...v] = el.dataset.set.split(':'); S[k] = v.join(':'); render(); return; }
  if (el.dataset.toggle) {
    const t = S.tasks.find((x) => x.id === el.dataset.toggle); if (!t) return;
    const patch = { done: !t.done, done_at: !t.done ? new Date().toISOString() : null };
    localPatch('tasks', t.id, patch); render();
    if (patch.done) toast('Nice one – ticked off');
    await update('tasks', t.id, patch); return;
  }
  if (el.dataset.segf) {
    el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === el)));
    queue(el.dataset.segf, el.dataset.val); return;
  }
  if (el.dataset.export) { exportCsv(el.dataset.export); return; }
  if (el.dataset.qaside) { QA.side = el.dataset.qaside; el.parentElement.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === el))); return; }
  const act = el.dataset.act;
  if (act === 'settings') openSheet('settings', 1);
  else if (act === 'close') closeSheet();
  else if (act === 'add') addNew(currentTab());
  else if (act === 'qaAdd') qaAdd();
  else if (act === 'timeline') { S.planView = 'timeline'; }
  else if (act === 'toggleLater') { S.showLater = !S.showLater; render(); }
  else if (act === 'toggleDone') { S.showDone = !S.showDone; render(); }
  else if (act === 'install' && installEvt) { installEvt.prompt(); installEvt = null; }
  else if (act === 'signout') { closeSheet(); await sb.auth.signOut(); }
  else if (act === 'delete') {
    if (!el.classList.contains('armed')) { el.classList.add('armed'); el.textContent = 'Tap again to delete'; setTimeout(() => { el.classList.remove('armed'); el.textContent = 'Delete'; }, 3000); return; }
    const sh = S.sheet; pending = {}; S.sheet = null; $sheetRoot.innerHTML = ''; document.body.style.overflow = '';
    await remove(sh.table, sh.id); render(); toast('Deleted');
  }
});

document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'qa-text') { QA.text = el.value; qaPreview(); return; }
  if (el.id === 'qa-house') { QA.house = el.value; qaPreview(); return; }
  if (el.id === 'guest-search') { S.guestQuery = el.value; document.getElementById('guest-list').innerHTML = guestListHtml(); return; }
  if (!el.dataset.f || el.type === 'checkbox' || el.tagName === 'SELECT' || el.type === 'date') return;
  let v = el.value;
  if (el.dataset.num) v = v === '' ? (el.dataset.f === 'paid' || el.dataset.f === 'budget_total' ? 0 : null) : (el.dataset.num === 'int' ? parseInt(v, 10) : Number(v));
  if (Number.isNaN(v)) return;
  queue(el.dataset.f, v);
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'qa-one') { QA.one = el.checked; qaPreview(); return; }
  if (el.dataset.photo && el.files?.[0]) { uploadPhoto(el.files[0]); return; }
  if (!el.dataset.f) return;
  if (el.type === 'checkbox') queue(el.dataset.f, el.checked);
  else if (el.tagName === 'SELECT') queue(el.dataset.f, el.value);
  else if (el.type === 'date') queue(el.dataset.f, el.value || null);
});

document.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id === 'login-form') {
    const email = document.getElementById('li-email').value.trim();
    const password = document.getElementById('li-pass').value;
    const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.textContent = 'Signing in…';
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) renderLogin('That email and password didn’t work. Try again.');
  }
  if (e.target.id === 'pw-form') {
    const pw = document.getElementById('pw-new').value;
    if (pw.length < 8) { toast('Use at least 8 characters.'); return; }
    const { error } = await sb.auth.updateUser({ password: pw });
    toast(error ? 'Couldn’t change your password.' : 'Password changed');
    if (!error) document.getElementById('pw-new').value = '';
  }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.sheet) closeSheet(); });
window.addEventListener('hashchange', () => { if (S.sheet) closeSheet(); render(); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) loadAll(); });

let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });

// ---------- Start ----------
sb.auth.onAuthStateChange((event, session) => {
  const had = !!S.session;
  S.session = session;
  if (session && !had) { S.loaded = false; render(); loadAll().then(subscribe); }
  if (!session) { S.loaded = false; S.me = null; if (channel) { sb.removeChannel(channel); channel = null; } render(); }
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
