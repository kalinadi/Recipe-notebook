'use strict';
/* מחברת המתכונים — vanilla JS, no build step. Recipes live in recipes/*.json */

const CONFIG = {
  title: 'מחברת המתכונים',
  /* The home oven. Recipes name a mode key; the site shows the name as it appears on the oven's display.
     preheat = minutes to reach temperature (estimates; rapid heating shortens 4D and top/bottom). */
  oven: {
    model: 'Bosch HBG634BS1',
    preheat: 20, rapidPreheat: 10,
    modes: {
      '4d':           { he: 'חום 4D',              en: '4D hot air',            rapid: true },
      'topbottom':    { he: 'עליון־תחתון',          en: 'Top/bottom heating',    rapid: true },
      'eco':          { he: 'חום חם אקו',           en: 'Hot air eco',           preheat: 0 },
      'topbottom-eco':{ he: 'עליון־תחתון אקו',      en: 'Top/bottom heating eco' },
      'hotair-grill': { he: 'צלייה בחום מסתובב',     en: 'Hot air grilling' },
      'grill-large':  { he: 'גריל שטח גדול',        en: 'Grill, large area',     levels: true },
      'grill-small':  { he: 'גריל שטח קטן',         en: 'Grill, small area',     levels: true },
      'pizza':        { he: 'פיצה',                 en: 'Pizza setting' },
      'bottom':       { he: 'חום תחתון',            en: 'Bottom heating' },
      'slow':         { he: 'בישול איטי',           en: 'Slow cooking' }
    }
  }
};

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), top_ = $('#top'), sheet = $('#sheet'), timersEl = $('#timers'), toastEl = $('#toast');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
};
const DIET = ['טבעוני', 'צמחוני', 'קיטו', 'ללא גלוטן', 'חלבי', 'בשרי', 'פרווה'];
const S = { list: null, cache: {}, view: store.get('view2', 'grid'), q: '', tag: '', diet: store.get('diet', []) };

/* ---------- data ---------- */
async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(url + ' ' + res.status);
  return res.json();
}
async function loadRecipe(id) {
  if (S.cache[id]) return S.cache[id];
  const r = await getJSON(`recipes/${encodeURIComponent(id)}.json`);
  r.id = r.id || id;
  return (S.cache[id] = r);
}
async function loadIndex() {
  if (S.list) return S.list;
  const ids = await getJSON('recipes/index.json');
  S.list = await Promise.all(ids.map(loadRecipe));
  return S.list;
}

/* ---------- quantities ---------- */
const FR = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' };
function frac(x, steps = 4) {
  let q = Math.round(x * steps) / steps;
  if (q === 0 && x > 0) q = 1 / steps;
  const w = Math.floor(q), f = FR[+(q - w).toFixed(2)] ?? '';
  return w ? `${w}${f}` : (f || '0');
}
const num = n => Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, '');
const SPOON = { tsp: ['כפית', 'כפיות'], tbsp: ['כף', 'כפות'], cup: ['כוס', 'כוסות'] };

function qtyParts(ing, f) {
  if (ing.qty == null) return { n: '', u: ing.unitText || 'לפי הטעם' };
  let x = ing.qty * (ing.fixed ? 1 : f), u = ing.unit || 'pcs';
  if (u === 'g' || u === 'ml') {
    const r = x < 10 ? Math.round(x * 2) / 2 : x < 100 ? Math.round(x) : Math.round(x / 5) * 5;
    return { n: num(r || 0.5), u: u === 'g' ? 'גרם' : 'מ״ל' };
  }
  if (u === 'tbsp' && x < 1) { x *= 3; u = 'tsp'; }
  else if (u === 'tsp' && x >= 3) { x /= 3; u = 'tbsp'; }
  if (SPOON[u]) return { n: frac(x), u: Math.round(x * 4) / 4 <= 1 ? SPOON[u][0] : SPOON[u][1] };
  if (u === 'pinch') return { n: '', u: 'קורט' };
  return { n: frac(x, 2), u: ing.unitText || '' };
}
const qtyStr = (ing, f) => { const p = qtyParts(ing, f); return [p.n, p.u].filter(Boolean).join(' '); };
const qtyHTML = (ing, f) => { const p = qtyParts(ing, f); return `<bdi class="n">${esc(p.n)}</bdi>${p.u ? ` <span class="u">${esc(p.u)}</span>` : ''}`; };

function stepText(s, r, f) {
  const byId = Object.fromEntries(r.ingredients.map(i => [i.id, i]));
  return esc(s.text).replace(/\{([\w-]+)\}/g, (m, id) => byId[id] ? `<span class="iq">(${esc(qtyStr(byId[id], f))})</span>` : m);
}
const plainStep = s => s.text.replace(/\s*\{[\w-]+\}/g, '');

function fmtMin(m) {
  if (m < 60) return `${m} דק׳`;
  const h = Math.floor(m / 60), mm = m % 60;
  return mm ? `${h} ש׳ ${mm} דק׳` : `${h} ש׳`;
}
const totalMin = r => r.steps.reduce((a, s) => a + (s.timer || s.dur || 0), 0);
/* Oven: the first step with a temperature is the bake step. Walk backwards summing step durations
   (timer, or dur, or ~3 min for hands-on steps) until the preheat time is covered:
   the oven is switched on at the start of that step. */
function ovenPlan(r) {
  const b = r.steps.findIndex(s => s.temp);
  if (b < 0) return null;
  const O = CONFIG.oven, ov = r.oven || {}, m = O.modes[ov.mode] || null;
  const rapid = !!(ov.rapid && m?.rapid && +r.steps[b].temp >= 100);
  const P = ov.preheat ?? m?.preheat ?? (rapid ? O.rapidPreheat : O.preheat);
  let k = b, sum = 0;
  while (k > 0 && sum < P) { k--; sum += r.steps[k].timer || r.steps[k].dur || 3; }
  const into = sum - P, tk = r.steps[k].timer;
  const left = P > 0 && k < b && into >= 3 && tk > into ? Math.round(tk - into) : null;
  return { at: P === 0 ? b : k, temp: r.steps[b].temp, m, shelf: ov.shelf, rapid, bake: b, noPre: P === 0, left };
}
const deg = t => `<bdi dir="ltr">${esc(t)}°</bdi>`;
const ovenTemp = o => o.m?.levels ? `דרגה ${esc(o.temp)}` : deg(o.temp);
const ovenSetting = o => [
  o.m ? `${esc(o.m.he)} <span class="en" dir="ltr">${esc(o.m.en)}</span>` : '',
  ovenTemp(o),
  o.shelf ? `מדף ${esc(o.shelf)}` : '',
  o.rapid ? '⚡ חימום מהיר' : ''
].filter(Boolean).join(' · ');
const ovenWhen = o => o.noPre ? 'בלי חימום מראש, נכנס לתנור קר'
  : o.left ? `להדליק בשלב ${o.at + 1}, כשנשארות כ-${o.left} דק׳ לטיימר`
  : o.at === 0 ? 'להדליק לפני שמתחילים' : `להדליק בתחילת שלב ${o.at + 1}`;
const ovenCall = (o, k) => o && o.at === k ? `<div class="ovencall">🔥 ${o.noPre ? 'מכניסים לתנור קר' : o.left ? `כשנשארות ${o.left} דק׳ לטיימר מדליקים תנור` : 'מדליקים תנור'}: ${ovenSetting(o)}</div>` : '';
const fmtF = f => '×' + (Math.round(f * 100) / 100);

/* ---------- scale state ---------- */
const getScale = id => store.get('scale:' + id, { f: 1, label: '' });
const setScale = (id, s) => store.set('scale:' + id, s);
const yieldStr = (r, f) => r.yield ? `${Math.max(1, Math.round(r.yield.amount * f))} ${r.yield.label}` : '';

/* ---------- header / chrome ---------- */
function cartCount() { return store.get('cart', []).filter(c => !c.checked).length; }
function header({ back } = {}) {
  const n = cartCount();
  top_.innerHTML = `
    ${back ? `<a class="icon-btn" href="${back}" aria-label="חזרה">→</a>` : `<a class="brand" href="#/">${esc(CONFIG.title)}</a>`}
    <a class="icon-btn cart" href="#/shop" aria-label="רשימת קניות">🛒${n ? `<i>${n}</i>` : ''}</a>`;
}
let toastT;
function toast(msg) {
  toastEl.textContent = msg; toastEl.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('on'), 2200);
}

/* ---------- router ---------- */
window.addEventListener('hashchange', route);
async function route() {
  const [, a, b] = (location.hash.slice(1) || '/').split('/');
  closeSheet(); closeCook();
  try {
    if (a === 'r' && b) await renderRecipe(decodeURIComponent(b));
    else if (a === 'shop') renderShop();
    else await renderHome();
  } catch (e) {
    app.innerHTML = `<p class="err">לא הצלחתי לטעון: ${esc(e.message)}</p>`;
  }
  window.scrollTo(0, 0);
}

/* ---------- home ---------- */
async function renderHome() {
  header();
  const list = await loadIndex();
  const tags = [...new Set(list.flatMap(r => r.tags || []))];
  const diets = DIET.filter(d => list.some(r => (r.diet || []).includes(d)));
  app.innerHTML = `
  <section class="home">
    <input id="q" class="search" type="search" placeholder="חיפוש לפי שם או מצרך" value="${esc(S.q)}" autocomplete="off">
    <div class="chips diet" id="diet">${diets.map(d => `<button class="chip ${S.diet.includes(d) ? 'on' : ''}" data-diet="${esc(d)}">${esc(d)}</button>`).join('')}</div>
    <div class="chips cats">${['', ...tags].map(t => `<button class="chip ${t === S.tag ? 'on' : ''}" data-tag="${esc(t)}">${t ? esc(t) : 'הכול'}</button>`).join('')}</div>
    <div id="cards" class="cards"></div>
  </section>`;
  const draw = () => {
    const q = S.q.trim();
    const res = list.filter(r =>
      (!S.tag || (r.tags || []).includes(S.tag)) &&
      S.diet.every(d => (r.diet || []).includes(d)) &&
      (!q || r.title.includes(q) || r.ingredients.some(i => i.name.includes(q))));
    $('#cards').innerHTML = res.length ? res.map(r => {
      const sc = getScale(r.id), t = totalMin(r);
      return `<a class="card" href="#/r/${encodeURIComponent(r.id)}">
        ${r.image ? `<img src="${esc(r.image)}" alt="" loading="lazy">` : `<div class="ph" aria-hidden="true">${esc(r.title[0])}</div>`}
        <div class="card-b"><h3>${esc(r.title)}</h3>
        <p>${[t ? fmtMin(t) : '', yieldStr(r, 1), sc.f !== 1 ? fmtF(sc.f) : ''].filter(Boolean).map(esc).join(' · ')}</p>
        <p class="tags">${(r.diet || []).map(d => `<span class="dt">${esc(d)}</span>`).join('')} ${(r.tags || []).map(esc).join(' · ')}</p></div></a>`;
    }).join('') : `<p class="empty">לא נמצאו מתכונים</p>`;
  };
  draw();
  $('#q').addEventListener('input', e => { S.q = e.target.value; draw(); });
  app.querySelector('.cats').addEventListener('click', e => {
    const b = e.target.closest('[data-tag]'); if (!b) return;
    S.tag = b.dataset.tag; renderHome();
  });
  $('#diet').addEventListener('click', e => {
    const b = e.target.closest('[data-diet]'); if (!b) return;
    const d = b.dataset.diet;
    S.diet = S.diet.includes(d) ? S.diet.filter(x => x !== d) : [...S.diet, d];
    store.set('diet', S.diet); renderHome();
  });
}

/* ---------- recipe ---------- */
async function renderRecipe(id) {
  const r = await loadRecipe(id);
  S.r = r;
  header({ back: '#/' });
  const t = totalMin(r);
  app.innerHTML = `
  <article class="recipe">
    ${r.image ? `<img class="hero" src="${esc(r.image)}" alt="">` : ''}
    <h1>${esc(r.title)}</h1>
    ${r.subtitle ? `<p class="sub">${esc(r.subtitle)}</p>` : ''}
    <div class="meta">
      ${t ? `<span>⏱ ${fmtMin(t)}</span>` : ''}
      ${r.temp ? `<span>🌡 ${deg(r.temp)}</span>` : ''}
      ${(r.diet || []).map(x => `<span class="tag dt">${esc(x)}</span>`).join('')}
      ${(r.tags || []).map(x => `<span class="tag">${esc(x)}</span>`).join('')}
    </div>
    <button class="scalebar" id="scaleBtn"></button>
    <div class="ovenbar" id="oven" hidden></div>
    <div class="seg" id="seg">
      <button data-v="grid">טבלה</button>
      <button data-v="list">מצרכים והוראות</button>
    </div>
    <div id="body"></div>
    ${r.notes?.length ? `<section class="notes"><h2>הערות</h2><ul>${r.notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></section>` : ''}
    ${r.source ? `<p class="source">מקור: <a href="${esc(r.source.url || '#')}" target="_blank" rel="noopener">${esc(r.source.name || r.source.url)}</a></p>` : ''}
  </article>
  <div class="dock">
    <button class="btn" id="addShop">לרשימת קניות</button>
    <button class="btn primary" id="cook">מצב בישול</button>
  </div>`;
  $('#scaleBtn').onclick = openScale;
  $('#seg').onclick = e => { const b = e.target.closest('[data-v]'); if (!b) return; S.view = b.dataset.v; store.set('view2', S.view); drawBody(); };
  $('#cook').onclick = () => openCook(0);
  $('#addShop').onclick = addToShop;
  drawBody();
}

function drawBody() {
  const r = S.r, sc = getScale(r.id), f = sc.f;
  const y = yieldStr(r, f);
  $('#scaleBtn').innerHTML = `<span class="sf ${f !== 1 ? 'on' : ''}">${fmtF(f)}</span>
    <span class="sl">${esc([y, sc.label].filter(Boolean).join(' · ') || 'כמויות מקוריות')}</span>
    <span class="sc">שינוי כמויות</span>`;
  const o = ovenPlan(r);
  $('#oven').innerHTML = o ? `<span>🔥</span><span><b>${ovenSetting(o)}</b><br><small>${ovenWhen(o)}</small></span>` : '';
  $('#oven').hidden = !o;
  [...$('#seg').children].forEach(b => b.classList.toggle('on', b.dataset.v === S.view));
  $('#body').innerHTML = S.view === 'grid' ? gridView(r, f) : listView(r, f);
  $('#body').onclick = e => {
    const g = e.target.closest('[data-gs]');
    if (g) { const w = $('#gw'), col = w.querySelector('.gs')?.offsetWidth || 150; return w.scrollBy({ left: +g.dataset.gs * col * 2, behavior: 'smooth' }); }
    const c = e.target.closest('[data-cook]'); if (c) return openCook(+c.dataset.cook);
    const tm = e.target.closest('[data-timer]'); if (tm) startTimer(+tm.dataset.timer, tm.dataset.label);
  };
}

function ingList(r, f, check) {
  let g = null, out = '';
  r.ingredients.forEach(i => {
    if (i.group && i.group !== g) { g = i.group; out += `<li class="grp">${esc(g)}</li>`; }
    out += `<li><label>${check ? '<input type="checkbox">' : ''}<span class="q">${qtyHTML(i, f)}</span>
      <span class="nm">${esc(i.name)}${i.note ? ` <small>${esc(i.note)}</small>` : ''}</span></label></li>`;
  });
  return `<ul class="ings">${out}</ul>`;
}
const stepChips = (s, k) => (s.timer || s.temp) ? `<div class="schips">
  ${s.timer ? `<button class="chip timer" data-timer="${s.timer}" data-label="שלב ${k + 1}">⏱ ${fmtMin(s.timer)}</button>` : ''}
  ${s.temp ? `<span class="chip">🌡 ${deg(s.temp)}</span>` : ''}</div>` : '';

function listView(r, f) {
  const o = ovenPlan(r);
  return `
  <section><h2>מצרכים</h2>${ingList(r, f, true)}</section>
  <section><h2>הוראות הכנה</h2><ol class="steps">${r.steps.map((s, k) =>
    `<li>${ovenCall(o, k)}<div class="st">${stepText(s, r, f)}</div>${stepChips(s, k)}</li>`).join('')}</ol></section>`;
}

/* Engineer table: ingredient rows × step columns. Each step spans the rows of the
   ingredients it uses, plus the mixture of the previous step (unless "new": true),
   plus any steps listed in "with" (1-based step numbers). */
function spans(r) {
  const row = Object.fromEntries(r.ingredients.map((i, k) => [i.id, k]));
  const out = [], carry = [];
  r.steps.forEach((s, k) => {
    let rows = (s.uses || []).map(u => row[u]).filter(x => x != null);
    if (!s.new && k > 0 && carry[k - 1]) rows.push(...carry[k - 1]);
    (s.with || []).forEach(n => carry[n - 1] && rows.push(...carry[n - 1]));
    // a step with no ingredients and nothing before it (e.g. preheating) spans the
    // whole column, but the next step must not inherit that full span
    if (!rows.length) { out.push([0, r.ingredients.length - 1]); carry.push(null); return; }
    const sp = [Math.min(...rows), Math.max(...rows)];
    out.push(sp); carry.push(sp);
  });
  return out;
}
function gridView(r, f) {
  const o = ovenPlan(r);
  const sp = spans(r), n = r.steps.length, m = r.ingredients.length;
  let h = `<div class="gtools"><span class="hint">נגיעה בשלב פותחת אותו במצב בישול</span>
    <button class="gnav" data-gs="1" aria-label="שלבים קודמים">→</button><button class="gnav" data-gs="-1" aria-label="שלבים הבאים">←</button></div>
  <div class="gridwrap" id="gw"><div class="grid" style="--cols:${n}">
    <div class="gh ingh" style="grid-row:1;grid-column:1">מצרכים</div>`;
  r.steps.forEach((s, k) => h += `<div class="gh" style="grid-row:1;grid-column:${k + 2}">שלב ${k + 1}</div>`);
  r.ingredients.forEach((i, k) => {
    h += `<div class="gi" style="grid-row:${k + 2};grid-column:1"><span class="q">${qtyHTML(i, f)}</span> ${esc(i.name)}</div>`;
    for (let c = 0; c < n; c++) h += `<div class="gbg" style="grid-row:${k + 2};grid-column:${c + 2}"></div>`;
  });
  r.steps.forEach((s, k) => {
    const [lo, hi] = sp[k];
    h += `<button class="gs" style="grid-row:${lo + 2}/${hi + 3};grid-column:${k + 2}" data-cook="${k}">
      ${o && o.at === k ? `<em class="gov">🔥 ${o.m ? esc(o.m.he) + ' ' : ''}${ovenTemp(o)}</em>` : ''}<span>${esc(plainStep(s))}</span>
      ${s.timer || s.temp ? `<small>${[s.timer ? fmtMin(s.timer) : '', s.temp ? deg(s.temp) : ''].filter(Boolean).join(' · ')}</small>` : ''}</button>`;
  });
  return h + `</div></div>`;
}

/* ---------- scaling sheet ---------- */
function openScale() {
  const r = S.r, cur = getScale(r.id);
  const modes = [['x', 'מכפיל']];
  if (r.yield) modes.push(['y', r.yield.label]);
  modes.push(['i', 'לפי מצרך']);
  if (r.pan) modes.push(['p', 'תבנית']);
  let mode = cur.mode && modes.some(m => m[0] === cur.mode) ? cur.mode : 'x';
  let pend = { ...cur };
  sheet.hidden = false;
  sheet.innerHTML = `<div class="sheet-bg" data-close></div><div class="sheet-card">
    <div class="sheet-h"><b>שינוי כמויות</b><button class="link" data-close>סגור</button></div>
    <div class="seg small" id="smodes">${modes.map(([k, l]) => `<button data-m="${k}">${esc(l)}</button>`).join('')}</div>
    <div id="sbody" class="sbody"></div>
    <div class="sheet-f"><span class="sprev" id="sprev"></span>
      <button class="btn" data-reset>איפוס</button><button class="btn primary" data-apply>החל</button></div></div>`;
  const prev = () => $('#sprev').innerHTML = `${fmtF(pend.f)}${r.yield ? ` <small>${esc(yieldStr(r, pend.f))}</small>` : ''}`;
  const set = (f, label) => { if (isFinite(f) && f > 0) { pend = { f, label, mode }; prev(); } };
  const body = () => {
    [...$('#smodes').children].forEach(b => b.classList.toggle('on', b.dataset.m === mode));
    const sb = $('#sbody');
    if (mode === 'x') {
      sb.innerHTML = `<div class="presets">${[0.5, 1, 1.5, 2, 3].map(v => `<button class="chip" data-f="${v}">×${v}</button>`).join('')}</div>
        <label class="field">מכפיל אחר<input type="number" inputmode="decimal" step="0.25" min="0.1" id="fx" value="${pend.f}"></label>`;
      sb.onclick = e => { const b = e.target.closest('[data-f]'); if (b) { $('#fx').value = b.dataset.f; set(+b.dataset.f, ''); } };
      $('#fx').oninput = e => set(+e.target.value, '');
    } else if (mode === 'y') {
      const base = r.yield.amount;
      sb.innerHTML = `<p class="base">במתכון: ${esc(base + ' ' + r.yield.label)}</p>
        <div class="stepper"><button data-d="-1">−</button><input type="number" inputmode="numeric" id="fy" value="${Math.round(base * pend.f)}"><button data-d="1">+</button></div>`;
      const go = v => set(v / base, `${v} ${r.yield.label}`);
      sb.onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; const i = $('#fy'); i.value = Math.max(1, +i.value + +b.dataset.d); go(+i.value); };
      $('#fy').oninput = e => go(+e.target.value);
    } else if (mode === 'i') {
      const opts = r.ingredients.filter(i => i.qty != null && ['g', 'ml', 'pcs', undefined].includes(i.unit));
      sb.innerHTML = `<label class="field">המצרך<select id="si">${opts.map(i => `<option value="${esc(i.id)}">${esc(i.name)} (${esc(qtyStr(i, 1))})</option>`).join('')}</select></label>
        <label class="field">כמה יש לך? <span id="su"></span><input type="number" inputmode="decimal" id="sa"></label>`;
      const ing = () => opts.find(i => i.id === $('#si').value);
      const upd = () => { const i = ing(); $('#su').textContent = i.unit === 'g' ? 'גרם' : i.unit === 'ml' ? 'מ״ל' : 'יח׳'; };
      const go = () => { const i = ing(), a = +$('#sa').value; if (a > 0) set(a / i.qty, `לפי ${num(a)} ${$('#su').textContent} ${i.name}`); };
      $('#si').onchange = () => { upd(); go(); }; $('#sa').oninput = go; upd();
    } else if (mode === 'p') {
      const p = r.pan;
      sb.innerHTML = `<p class="base">במתכון: ${esc(panStr(p))}</p>
        <div class="presets" id="shape">${[['round', 'עגולה'], ['rect', 'מלבנית'], ['square', 'מרובעת']].map(([k, l]) => `<button class="chip" data-s="${k}">${l}</button>`).join('')}</div>
        <div id="dims"></div>`;
      let shape = pend.pan?.shape || p.shape;
      const dims = () => {
        [...$('#shape').children].forEach(b => b.classList.toggle('on', b.dataset.s === shape));
        const d = pend.pan?.shape === shape ? pend.pan : (shape === p.shape ? p : {});
        $('#dims').innerHTML = shape === 'round'
          ? `<label class="field">קוטר (ס״מ)<input type="number" inputmode="decimal" id="d1" value="${d.d || ''}"></label>`
          : shape === 'square'
            ? `<label class="field">צלע (ס״מ)<input type="number" inputmode="decimal" id="d1" value="${d.w || ''}"></label>`
            : `<div class="row2"><label class="field">אורך<input type="number" inputmode="decimal" id="d1" value="${d.w || ''}"></label>
               <label class="field">רוחב<input type="number" inputmode="decimal" id="d2" value="${d.h || ''}"></label></div>`;
        $('#dims').oninput = () => {
          const a = +$('#d1').value, b = +($('#d2')?.value || 0);
          const np = shape === 'round' ? { shape, d: a } : shape === 'square' ? { shape, w: a, h: a } : { shape, w: a, h: b };
          const ar = panArea(np); if (ar > 0) { set(ar / panArea(p), 'תבנית ' + panStr(np)); pend.pan = np; }
        };
      };
      $('#shape').onclick = e => { const b = e.target.closest('[data-s]'); if (b) { shape = b.dataset.s; dims(); } };
      dims();
    }
  };
  sheet.onclick = e => {
    if (e.target.closest('[data-close]')) return closeSheet();
    const m = e.target.closest('[data-m]'); if (m) { mode = m.dataset.m; body(); return; }
    if (e.target.closest('[data-reset]')) { setScale(r.id, { f: 1, label: '' }); closeSheet(); drawBody(); return; }
    if (e.target.closest('[data-apply]')) { setScale(r.id, pend.f === 1 ? { f: 1, label: '' } : pend); closeSheet(); drawBody(); toast('הכמויות עודכנו'); }
  };
  body(); prev();
}
const panArea = p => p.shape === 'round' ? Math.PI * (p.d / 2) ** 2 : (p.w || 0) * (p.h || p.w || 0);
const panStr = p => p.shape === 'round' ? `עגולה ${num(p.d)} ס״מ` : p.shape === 'square' ? `מרובעת ${num(p.w)} ס״מ` : `מלבנית ${num(p.w)}×${num(p.h)} ס״מ`;
function closeSheet() { sheet.hidden = true; sheet.innerHTML = ''; }

/* ---------- cooking mode ---------- */
let wake = null, cookEl = null;
async function requestWake() { try { wake = await navigator.wakeLock?.request('screen'); } catch (e) { } }
document.addEventListener('visibilitychange', () => { if (cookEl && document.visibilityState === 'visible') requestWake(); });
function closeCook() {
  if (!cookEl) return;
  cookEl.remove(); cookEl = null; document.body.classList.remove('noscroll');
  try { wake?.release(); } catch (e) { } wake = null;
}
function openCook(k) {
  const r = S.r, f = getScale(r.id).f, n = r.steps.length;
  closeCook();
  cookEl = document.createElement('div'); cookEl.className = 'cook';
  document.body.append(cookEl); document.body.classList.add('noscroll');
  requestWake();
  const done = new Set(), o = ovenPlan(r);
  const draw = () => {
    const s = r.steps[k];
    const used = (s.uses || []).map(u => r.ingredients.find(i => i.id === u)).filter(Boolean);
    cookEl.innerHTML = `
      <div class="cook-top"><button class="link" data-x>סגור</button><span>שלב ${k + 1} מתוך ${n}</span>
        <span class="sf ${f !== 1 ? 'on' : ''}">${fmtF(f)}</span></div>
      <div class="prog"><i style="width:${(k + 1) / n * 100}%"></i></div>
      <div class="cook-body">
        ${ovenCall(o, k)}
        ${used.length ? `<ul class="cook-ings">${used.map(i => `<li class="${done.has(i.id) ? 'done' : ''}" data-ing="${esc(i.id)}">
          <span class="q">${qtyHTML(i, f)}</span><span>${esc(i.name)}</span></li>`).join('')}</ul>` : ''}
        <p class="cook-text">${stepText(s, r, f)}</p>
        ${stepChips(s, k)}
      </div>
      <div class="cook-nav">
        <button class="btn" data-prev ${k === 0 ? 'disabled' : ''}>הקודם</button>
        <button class="btn primary" data-next>${k === n - 1 ? 'סיום' : 'הבא'}</button>
      </div>`;
  };
  cookEl.onclick = e => {
    if (e.target.closest('[data-x]')) return closeCook();
    const ing = e.target.closest('[data-ing]');
    if (ing) { const id = ing.dataset.ing; done.has(id) ? done.delete(id) : done.add(id); return draw(); }
    const tm = e.target.closest('[data-timer]'); if (tm) return startTimer(+tm.dataset.timer, tm.dataset.label);
    if (e.target.closest('[data-prev]') && k > 0) { k--; draw(); }
    if (e.target.closest('[data-next]')) { if (k < n - 1) { k++; draw(); } else { closeCook(); toast('בתיאבון!'); } }
  };
  draw();
}

/* ---------- timers ---------- */
const T = []; let actx;
function startTimer(min, label) {
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); } catch (e) { }
  T.push({ id: Date.now() + Math.random(), label, end: Date.now() + min * 60000, done: false });
  drawTimers(); toast(`טיימר ${fmtMin(min)} הופעל`);
}
function beep() {
  if (!actx) return;
  for (let i = 0; i < 4; i++) {
    const o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime + i * 0.35;
    o.frequency.value = 880; o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.start(t); o.stop(t + 0.3);
  }
}
const mmss = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
function drawTimers() {
  timersEl.innerHTML = T.map(t => `<button class="tm ${t.done ? 'done' : ''}" data-tid="${t.id}">
    <span>${esc(t.label)}</span><bdi>${t.done ? 'נגמר!' : mmss(t.end - Date.now())}</bdi><i>✕</i></button>`).join('');
}
setInterval(() => {
  if (!T.length) return;
  T.forEach(t => { if (!t.done && Date.now() >= t.end) { t.done = true; beep(); toast(`${t.label}: הזמן נגמר`); } });
  drawTimers();
}, 1000);
timersEl.onclick = e => { const b = e.target.closest('[data-tid]'); if (!b) return; T.splice(T.findIndex(t => String(t.id) === b.dataset.tid), 1); drawTimers(); };

/* ---------- shopping list ---------- */
function addToShop() {
  const r = S.r, f = getScale(r.id).f, cart = store.get('cart', []);
  r.ingredients.forEach(i => {
    if (i.noShop) return;
    const name = i.shopName || i.name, qty = i.qty == null ? null : i.qty * (i.fixed ? 1 : f);
    const ex = cart.find(c => c.name === name && c.unit === i.unit && !c.checked);
    if (ex) {
      if (ex.qty != null && qty != null) ex.qty += qty;
      if (!ex.from.includes(r.title)) ex.from.push(r.title);
    } else cart.push({ name, unit: i.unit, unitText: i.unitText, qty, from: [r.title], checked: false });
  });
  store.set('cart', cart); header({ back: '#/' }); toast('המצרכים נוספו לרשימת הקניות');
}
const shopLine = c => c.qty == null ? c.name : `${c.name} — ${qtyStr(c, 1)}`;
function renderShop() {
  header({ back: '#/' });
  const cart = store.get('cart', []);
  app.innerHTML = `<section class="shop"><h1>רשימת קניות</h1>
    ${cart.length ? `<ul class="shoplist">${cart.map((c, k) => `<li class="${c.checked ? 'done' : ''}"><label>
      <input type="checkbox" data-k="${k}" ${c.checked ? 'checked' : ''}>
      <span><b>${esc(c.name)}</b> ${c.qty != null ? `<bdi>${esc(qtyStr(c, 1))}</bdi>` : ''}<small>${esc(c.from.join(', '))}</small></span></label></li>`).join('')}</ul>
      <div class="shop-actions">
        <button class="btn primary" data-share>שיתוף / ייצוא</button>
        <button class="btn" data-copy>העתקה</button>
        <button class="btn" data-clear-done>מחיקת מסומנים</button>
        <button class="btn ghost" data-clear>ניקוי הכול</button>
      </div>
      <p class="hint">"שיתוף" פותח את תפריט השיתוף של האייפון: אפשר לשלוח לפתקים, לוואטסאפ, או לקיצור דרך שמוסיף כל שורה כתזכורת.</p>`
      : `<p class="empty">הרשימה ריקה. בכל מתכון יש כפתור "לרשימת קניות".</p>`}
  </section>`;
  const text = () => store.get('cart', []).filter(c => !c.checked).map(shopLine).join('\n');
  app.onclick = async e => {
    const cart = store.get('cart', []);
    if (e.target.matches('[data-k]')) { cart[+e.target.dataset.k].checked = e.target.checked; store.set('cart', cart); return renderShop(); }
    if (e.target.closest('[data-share]')) {
      if (navigator.share) { try { await navigator.share({ text: text() }); } catch (err) { if (err.name !== 'AbortError') copy(text()); } }
      else { await copy(text()); }
    }
    if (e.target.closest('[data-copy]')) copy(text());
    if (e.target.closest('[data-clear-done]')) { store.set('cart', cart.filter(c => !c.checked)); renderShop(); }
    if (e.target.closest('[data-clear]') && confirmClear()) { store.set('cart', []); renderShop(); }
  };
}
let clearArmed = 0;
function confirmClear() { if (Date.now() - clearArmed < 3000) return true; clearArmed = Date.now(); toast('לחיצה נוספת תנקה את כל הרשימה'); return false; }
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('הרשימה הועתקה'); } catch (e) { toast('ההעתקה נכשלה'); } }

route();
