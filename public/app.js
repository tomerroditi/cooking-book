/* The Cooking Book — front-end SPA (vanilla JS). Helpers for search and parsing live in lib.js. */

const api = {
  async get(path) { const r = await fetch(path); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText); return r.json(); },
  async send(method, path, body) {
    const r = await fetch(path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    return r.json();
  },
  post: (p, b) => api.send('POST', p, b),
  put: (p, b) => api.send('PUT', p, b),
  del: (p) => api.send('DELETE', p),
};

const EMPTY_FILTERS = () => ({ q: '', book: '', cuisine: '', category: '', difficulty: '', tag: '', maxTime: '' });
const PREFS_KEY = 'cooking-book:prefs';
const prefs = (() => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) || {}; } catch { return {}; } })();
function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} }

const state = {
  books: [],
  meta: { cuisines: [], categories: [], tags: [] },
  filters: EMPTY_FILTERS(),
  all: [],            // every recipe, loaded once; filtering and search run on the phone
  loaded: false,
  sort: prefs.sort || 'cat',
  view: prefs.view || 'list',
};

// Tags that mark where a recipe stands. They get their own quick chips and one-tap toggles.
const STATUS = [
  { tag: 'הכנתי', icon: '✓', label: 'הכנתי' },
  { tag: 'לנסות', icon: '🔖', label: 'לנסות' },
  { tag: 'לא הצליח', icon: '✗', label: 'לא הצליח' },
  { tag: 'חסרים פרטים', icon: '⚠', label: 'חסרים פרטים' },
];
const STATUS_TAGS = new Set(STATUS.map((s) => s.tag));
const SORTS = [['cat', 'לפי קטגוריה'], ['az', 'א–ת'], ['quick', 'הכי מהיר'], ['new', 'חדש ביותר']];
const TIMES = [['15', 'עד 15 דק\''], ['30', 'עד חצי שעה'], ['60', 'עד שעה'], ['90', 'עד שעה וחצי']];

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) { if (kid == null || kid === false) continue; n.append(kid.nodeType ? kid : document.createTextNode(kid)); }
  return n;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}

function fmtTime(min) { if (!min) return '—'; if (min < 60) return `${min} דק'`; const h = Math.floor(min / 60), m = min % 60; return m ? `${h} ש' ${m} דק'` : `${h} ש'`; }
const DIFF_LABEL = { easy: 'קל', medium: 'בינוני', hard: 'מאתגר' };
function imgUrl(key) { return key ? `/api/images/${key}` : null; }

/* --------------------------- data loading --------------------------- */

async function loadMeta() {
  const [books, meta] = await Promise.all([api.get('/api/books'), api.get('/api/meta')]);
  state.books = books; state.meta = meta;
}

async function loadAll() {
  state.all = await api.get('/api/recipes');
  state.loaded = true;
}

async function reloadEverything() {
  await Promise.all([loadMeta(), loadAll()]);
}

/* -------------------- overlays and the Android back button -------------------- */

// Every sheet, dialog and cooking mode adds a history entry, so the phone's back
// button closes it instead of leaving the page.
const overlays = [];
function pushOverlay(close) {
  overlays.push(close);
  history.pushState({ overlay: overlays.length }, '');
}
function popOverlay() {
  // closes the top overlay from inside the app, then removes its history entry
  return new Promise((resolve) => {
    if (!overlays.length) return resolve();
    const close = overlays.pop();
    close();
    if (history.state && history.state.overlay) {
      const done = () => { window.removeEventListener('popstate', done); resolve(); };
      skipNextPop = true;
      window.addEventListener('popstate', done);
      history.back();
    } else resolve();
  });
}
let skipNextPop = false;
window.addEventListener('popstate', () => {
  if (skipNextPop) { skipNextPop = false; return; }
  const close = overlays.pop();
  if (close) close();
});

/* ------------------------------ router ------------------------------ */

let listScroll = 0;
let currentView = null;
let cameFromList = false;

async function route() {
  const hash = location.hash.slice(1);
  if (hash.startsWith('/recipe/')) {
    cameFromList = currentView === 'list';
    if (cameFromList) listScroll = window.scrollY;
    currentView = 'detail';
    document.body.classList.add('on-detail');
    return renderDetail(hash.split('/')[2]);
  }
  currentView = 'list';
  document.body.classList.remove('on-detail');
  renderList();
  window.scrollTo(0, listScroll);
}

function go(hash) { location.hash = hash; }

/* ------------------------------ filtering ------------------------------ */

function activeFilterCount() {
  const f = state.filters;
  return ['book', 'cuisine', 'category', 'difficulty', 'tag', 'maxTime'].filter((k) => f[k]).length;
}

// Applies every filter except `skip` (used for counts on chips).
function filtered(skip) {
  const f = state.filters;
  const words = skip === 'q' ? [] : searchWords(f.q);
  const out = [];
  for (const r of state.all) {
    if (skip !== 'book' && f.book && r.book_id !== f.book) continue;
    if (skip !== 'category' && f.category && r.category !== f.category) continue;
    if (skip !== 'cuisine' && f.cuisine && r.cuisine !== f.cuisine) continue;
    if (skip !== 'difficulty' && f.difficulty && r.difficulty !== f.difficulty) continue;
    if (skip !== 'maxTime' && f.maxTime && (r.total_minutes || 0) > Number(f.maxTime)) continue;
    if (skip !== 'tag' && f.tag && !(r.tags || []).includes(f.tag)) continue;
    const m = matchRecipe(r, words);
    if (!m) continue;
    out.push({ r, score: m.score, why: m.why });
  }
  return out;
}

function countBy(list, keyFn) {
  const counts = new Map();
  for (const { r } of list) for (const k of [].concat(keyFn(r))) if (k) counts.set(k, (counts.get(k) || 0) + 1);
  return counts;
}

function setFilter(key, value) {
  state.filters[key] = value;
  if (currentView !== 'list') go('');
  else renderList();
}

function clearFilters() {
  const q = state.filters.q;
  state.filters = EMPTY_FILTERS();
  state.filters.q = q;
  renderList();
}

/* ------------------------------- list ------------------------------- */

function chip(label, active, onclick, count) {
  return el('button', { class: 'chip' + (active ? ' active' : ''), onclick, type: 'button' },
    label, count != null ? el('span', { class: 'chip-count' }, String(count)) : null);
}

function renderChips() {
  const f = state.filters;
  const wrap = $('#chips'); wrap.innerHTML = '';

  // status row: הכנתי / לנסות / …
  const tagCounts = countBy(filtered('tag'), (r) => r.tags || []);
  const statusRow = el('div', { class: 'chip-row', role: 'toolbar', 'aria-label': 'סטטוס' });
  for (const s of STATUS) {
    const n = tagCounts.get(s.tag) || 0;
    if (!n && f.tag !== s.tag) continue;
    statusRow.append(chip(`${s.icon} ${s.label}`, f.tag === s.tag, () => setFilter('tag', f.tag === s.tag ? '' : s.tag), n));
  }

  // category row
  const catCounts = countBy(filtered('category'), (r) => r.category);
  const catRow = el('div', { class: 'chip-row', role: 'toolbar', 'aria-label': 'קטגוריות' });
  catRow.append(chip('הכל', !f.category, () => setFilter('category', '')));
  const cats = [...new Set(state.all.map((r) => r.category).filter(Boolean))]
    .sort((a, b) => (catCounts.get(b) || 0) - (catCounts.get(a) || 0) || a.localeCompare(b, 'he'));
  for (const c of cats) {
    const n = catCounts.get(c) || 0;
    if (!n && f.category !== c) continue;
    catRow.append(chip(`${categoryEmoji(c)} ${c}`, f.category === c, () => setFilter('category', f.category === c ? '' : c), n));
  }
  wrap.append(catRow);
  if (statusRow.childElementCount) wrap.append(statusRow);

  const badge = $('#filterCount');
  const n = activeFilterCount();
  badge.textContent = n ? String(n) : '';
  badge.hidden = !n;
}

function sortItems(items) {
  const byTitle = (a, b) => a.r.title.localeCompare(b.r.title, 'he');
  if (state.filters.q.trim()) return items.sort((a, b) => b.score - a.score || byTitle(a, b));
  switch (state.sort) {
    case 'az': return items.sort(byTitle);
    case 'quick': return items.sort((a, b) => ((a.r.total_minutes || 9999) - (b.r.total_minutes || 9999)) || byTitle(a, b));
    case 'new': return items.sort((a, b) => String(b.r.created_at).localeCompare(String(a.r.created_at)) || byTitle(a, b));
    default: return items.sort((a, b) => (a.r.category || 'תתתת').localeCompare(b.r.category || 'תתתת', 'he') || byTitle(a, b));
  }
}

function renderList() {
  renderChips();
  const c = $('#content');
  if (!state.loaded) { c.innerHTML = ''; c.append(el('div', { class: 'loading' }, 'טוען מתכונים…')); return; }
  c.innerHTML = '';

  const f = state.filters;
  const items = sortItems(filtered());
  const searching = !!f.q.trim();

  // head: count, sort and view toggle
  const sortSel = el('select', { class: 'sort-select', 'aria-label': 'מיון', onchange: (e) => { state.sort = prefs.sort = e.target.value; savePrefs(); renderList(); } },
    ...SORTS.map(([v, l]) => el('option', { value: v, selected: state.sort === v }, l)));
  if (searching) sortSel.disabled = true;
  c.append(el('div', { class: 'list-head' },
    el('div', { class: 'count' }, items.length === 1 ? 'מתכון אחד' : `${items.length} מתכונים`, searching ? ' · לפי התאמה' : ''),
    el('div', { class: 'list-tools' },
      sortSel,
      el('div', { class: 'view-toggle', role: 'group', 'aria-label': 'תצוגה' },
        el('button', { class: state.view === 'list' ? 'on' : '', title: 'רשימה', 'aria-label': 'רשימה', onclick: () => setView('list') }, '☰'),
        el('button', { class: state.view === 'grid' ? 'on' : '', title: 'כרטיסים', 'aria-label': 'כרטיסים', onclick: () => setView('grid') }, '▦')))));

  // filters that are set in the sheet show as removable pills
  const pills = [];
  const pillDefs = [
    ['book', f.book && (state.books.find((b) => b.id === f.book)?.title)], ['cuisine', f.cuisine],
    ['difficulty', DIFF_LABEL[f.difficulty] || f.difficulty], ['maxTime', f.maxTime && `עד ${f.maxTime} דק'`],
    ['tag', f.tag && !STATUS_TAGS.has(f.tag) && `#${f.tag}`],
  ];
  for (const [key, label] of pillDefs) if (label) pills.push(el('span', { class: 'pill' }, label, el('button', { 'aria-label': 'הסרה', onclick: () => setFilter(key, '') }, '×')));
  if (activeFilterCount() || searching) pills.push(el('button', { class: 'link-btn', onclick: () => { $('#searchInput').value = ''; state.filters = EMPTY_FILTERS(); renderList(); } }, 'ניקוי הכל'));
  if (pills.length) c.append(el('div', { class: 'active-filters' }, ...pills));

  if (!items.length) {
    c.append(el('div', { class: 'empty' },
      el('div', { class: 'big' }, '🍽️'),
      el('div', {}, searching ? `לא מצאתי מתכון עם "${f.q.trim()}".` : 'אין מתכונים שמתאימים לסינון.'),
      el('div', { class: 'empty-actions' },
        activeFilterCount() ? el('button', { class: 'btn ghost small', onclick: clearFilters }, 'ניקוי הסינון') : null,
        el('button', { class: 'btn primary small', onclick: () => openRecipeModal(null, searching ? { title: f.q.trim() } : null) }, '+ מתכון חדש'))));
    return;
  }

  const words = searchWords(f.q);
  const container = el('div', { class: state.view === 'grid' ? 'grid' : 'rows' });
  const grouped = !searching && state.sort === 'cat' && !f.category;
  let lastCat = null;
  for (const it of items) {
    if (grouped && (it.r.category || '') !== lastCat) {
      lastCat = it.r.category || '';
      const n = items.filter((x) => (x.r.category || '') === lastCat).length;
      container.append(el('div', { class: 'group-head' }, `${categoryEmoji(lastCat)} ${lastCat || 'בלי קטגוריה'}`, el('span', {}, String(n))));
    }
    container.append(state.view === 'grid' ? recipeCard(it, words, grouped) : recipeRow(it, words, grouped));
  }
  c.append(container);
}

function setView(v) { state.view = prefs.view = v; savePrefs(); renderList(); }

// Wraps the parts of `text` that match a search word in <mark>.
function highlight(text, words) {
  if (!words.length) return [text];
  const norm = normalize(text);
  // only highlight when normalising kept the length, so positions still line up
  if (norm.length !== text.length) return [text];
  const marks = [];
  for (let w of words) {
    if (!norm.includes(w)) w = stem(w); // "עגבניה" also marks "עגבניות"
    let i = w ? norm.indexOf(w) : -1;
    while (i !== -1) { marks.push([i, i + w.length]); i = norm.indexOf(w, i + w.length); }
  }
  if (!marks.length) return [text];
  marks.sort((a, b) => a[0] - b[0]);
  const out = []; let at = 0;
  for (const [s, e] of marks) { if (s < at) continue; if (s > at) out.push(text.slice(at, s)); out.push(el('mark', {}, text.slice(s, e))); at = e; }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function statusIcons(r) {
  return STATUS.filter((s) => (r.tags || []).includes(s.tag)).map((s) => el('span', { class: 'st st-' + STATUS.indexOf(s), title: s.label }, s.icon));
}

function thumb(r, cls) {
  const t = el('span', { class: cls, style: `background:${categoryColor(r.category)}` });
  if (r.image_key) t.append(el('img', { src: imgUrl(r.image_key), loading: 'lazy', alt: '' }));
  else t.append(categoryEmoji(r.category));
  return t;
}

function recipeRow({ r, why }, words, grouped) {
  const sub = [];
  if (r.total_minutes) sub.push('⏱ ' + fmtTime(r.total_minutes));
  if (!grouped && r.category) sub.push(r.category);
  if (why) sub.push(why);
  return el('a', { class: 'row', href: '#/recipe/' + r.id },
    thumb(r, 'tile'),
    el('span', { class: 'row-main' },
      el('span', { class: 'row-title', dir: 'auto' }, ...highlight(r.title, words)),
      el('span', { class: 'row-sub', dir: 'auto' }, sub.join(' · ') || (r.description || ''))),
    el('span', { class: 'row-status' }, ...statusIcons(r)));
}

function recipeCard({ r, why }, words, grouped) {
  return el('a', { class: 'card', href: '#/recipe/' + r.id },
    thumb(r, 'card-img'),
    el('span', { class: 'card-body' },
      el('span', { class: 'card-title', dir: 'auto' }, ...highlight(r.title, words)),
      el('span', { class: 'card-meta' },
        r.total_minutes ? el('span', {}, '⏱ ' + fmtTime(r.total_minutes)) : null,
        !grouped && r.category ? el('span', {}, r.category) : null,
        el('span', { class: 'card-status' }, ...statusIcons(r))),
      why ? el('span', { class: 'card-why' }, why) : null));
}

/* ---------------------------- filter sheet ---------------------------- */

function openFilterSheet() {
  const body = el('div', { class: 'sheet-body' });
  const paint = () => {
    body.innerHTML = '';
    const f = state.filters;
    const section = (title, ...kids) => el('div', { class: 'sheet-sec' }, el('h4', {}, title), el('div', { class: 'chip-wrap' }, ...kids));

    body.append(section('מיון',
      ...SORTS.map(([v, l]) => chip(l, state.sort === v, () => { state.sort = prefs.sort = v; savePrefs(); update(); }))));

    const bookCounts = countBy(filtered('book'), (r) => r.book_id);
    body.append(section('ספר',
      chip('כל הספרים', !f.book, () => set('book', '')),
      ...state.books.map((b) => chip(b.title, f.book === b.id, () => set('book', f.book === b.id ? '' : b.id), bookCounts.get(b.id) || 0)),
      el('button', { class: 'chip add', type: 'button', onclick: async () => { await openBookModal(); paint(); } }, '+ ספר חדש')));

    const tagCounts = countBy(filtered('tag'), (r) => r.tags || []);
    const tags = [...STATUS.map((s) => s.tag), ...state.meta.tags.filter((t) => !STATUS_TAGS.has(t))].filter((t) => tagCounts.get(t) || f.tag === t);
    if (tags.length) body.append(section('תגיות', ...tags.map((t) => chip((STATUS.find((s) => s.tag === t)?.icon || '#') + ' ' + t, f.tag === t, () => set('tag', f.tag === t ? '' : t), tagCounts.get(t) || 0))));

    const timeCounts = (lim) => filtered('maxTime').filter(({ r }) => (r.total_minutes || 0) <= lim).length;
    body.append(section('זמן כולל', chip('כל זמן', !f.maxTime, () => set('maxTime', '')),
      ...TIMES.map(([v, l]) => chip(l, f.maxTime === v, () => set('maxTime', f.maxTime === v ? '' : v), timeCounts(Number(v))))));

    const diffCounts = countBy(filtered('difficulty'), (r) => r.difficulty);
    body.append(section('רמת קושי', chip('הכל', !f.difficulty, () => set('difficulty', '')),
      ...Object.entries(DIFF_LABEL).filter(([v]) => diffCounts.get(v)).map(([v, l]) => chip(l, f.difficulty === v, () => set('difficulty', f.difficulty === v ? '' : v), diffCounts.get(v)))));

    const cuiCounts = countBy(filtered('cuisine'), (r) => r.cuisine);
    const cuisines = state.meta.cuisines.filter((x) => cuiCounts.get(x) || f.cuisine === x);
    if (cuisines.length) body.append(section('מטבח', chip('הכל', !f.cuisine, () => set('cuisine', '')),
      ...cuisines.map((x) => chip(x, f.cuisine === x, () => set('cuisine', f.cuisine === x ? '' : x), cuiCounts.get(x) || 0))));

    showBtn.textContent = `הצגת ${filtered().length} מתכונים`;
  };
  const update = () => { paint(); renderList(); };
  const set = (k, v) => { state.filters[k] = v; update(); };
  const showBtn = el('button', { class: 'btn primary', onclick: () => popOverlay() }, '');
  const foot = el('div', { class: 'modal-foot' },
    el('button', { class: 'btn ghost', onclick: () => { clearFilters(); paint(); } }, 'ניקוי'),
    showBtn);
  paint();
  openModal('סינון ומיון', body, foot, 'sheet');
}

/* ------------------------------ detail ------------------------------ */

let detailState = null;

async function renderDetail(id) {
  const c = $('#content'); c.innerHTML = '';
  window.scrollTo(0, 0);
  // show what we already know straight away, then fill in the full recipe
  const known = state.all.find((r) => r.id === id);
  if (known) c.append(el('div', { class: 'detail' }, el('h1', { dir: 'auto' }, known.title), el('div', { class: 'loading' }, 'טוען…')));
  else c.append(el('div', { class: 'loading' }, 'טוען…'));
  let recipe;
  try { recipe = await api.get('/api/recipes/' + id); } catch (e) { c.innerHTML = ''; c.append(el('div', { class: 'empty' }, 'המתכון לא נמצא.', el('div', { class: 'empty-actions' }, el('button', { class: 'btn ghost small', onclick: () => go('') }, '→ חזרה לרשימה')))); return; }
  if (location.hash.slice(1) !== '/recipe/' + id) return; // moved on while loading
  detailState = { recipe, servings: recipe.servings };
  paintDetail();
}

function paintDetail() {
  const { recipe } = detailState;
  const servings = detailState.servings;
  const factor = servings / (recipe.baseServings || 1);
  const c = $('#content'); c.innerHTML = '';

  const view = el('div', { class: 'detail' });
  view.append(el('button', { class: 'back', onclick: goBackToList }, '→ חזרה למתכונים'));
  if (imgUrl(recipe.image_key)) view.append(el('div', { class: 'detail-hero' }, el('img', { src: imgUrl(recipe.image_key), alt: recipe.title })));
  view.append(el('h1', { dir: 'auto' }, recipe.title));
  if (recipe.description) view.append(el('div', { class: 'desc', dir: 'auto' }, recipe.description));

  const book = state.books.find((b) => b.id === recipe.book_id);
  view.append(el('div', { class: 'meta-row' },
    recipe.category ? el('button', { class: 'meta-link', onclick: () => { state.filters = EMPTY_FILTERS(); $('#searchInput').value = ''; setFilter('category', recipe.category); } }, categoryEmoji(recipe.category) + ' ', el('b', {}, recipe.category)) : null,
    el('span', {}, ['⏱ ', el('b', {}, fmtTime((recipe.prep_minutes || 0) + (recipe.cook_minutes || 0))),
      recipe.prep_minutes && recipe.cook_minutes ? ` (הכנה ${fmtTime(recipe.prep_minutes)} · בישול ${fmtTime(recipe.cook_minutes)})` : '']),
    el('span', {}, ['📊 ', el('b', {}, DIFF_LABEL[recipe.difficulty] || recipe.difficulty)]),
    recipe.cuisine ? el('span', {}, ['🌍 ', el('b', {}, recipe.cuisine)]) : null,
    book ? el('span', {}, ['📗 ', book.title]) : null));

  // one-tap status
  view.append(el('div', { class: 'status-row' },
    ...STATUS.slice(0, 3).map((s) => {
      const on = recipe.tags.includes(s.tag);
      return el('button', { class: 'status-btn' + (on ? ' on st-' + STATUS.indexOf(s) : ''), 'aria-pressed': on ? 'true' : 'false', onclick: () => toggleStatus(s.tag) }, `${s.icon} ${s.label}`);
    })));

  view.append(el('div', { class: 'detail-actions' },
    recipe.steps.length ? el('button', { class: 'btn primary', onclick: () => openCookMode() }, '👩‍🍳 מצב בישול') : null,
    el('button', { class: 'btn ghost', onclick: () => copyIngredients() }, '📋 העתקת מצרכים'),
    el('button', { class: 'btn ghost', onclick: () => openRecipeModal(recipe) }, '✎ עריכה')));

  const cols = el('div', { class: 'detail-cols' });

  const ingPanel = el('div', { class: 'panel' });
  ingPanel.append(el('h3', {}, 'מצרכים'));
  const stepper = el('div', { class: 'stepper' },
    el('button', { onclick: () => changeServings(-1), 'aria-label': 'פחות מנות' }, '−'),
    el('input', { type: 'number', inputmode: 'numeric', min: '1', value: String(servings), id: 'servInput', onchange: (e) => setServings(parseInt(e.target.value, 10)) }),
    el('button', { onclick: () => changeServings(1), 'aria-label': 'יותר מנות' }, '+'));
  ingPanel.append(el('div', { class: 'serving-ctl' }, el('span', { class: 'label' }, 'מנות'), stepper));
  ingPanel.append(el('div', { class: 'scale-note' }, Math.abs(factor - 1) > 0.001 ? `הכמויות הותאמו פי ${prettyNum(factor)} (המתכון המקורי ל-${recipe.baseServings} מנות)` : ''));

  let ul = null, lastSection;
  for (const ing of recipe.ingredients) {
    if (!ul || (ing.section || '') !== lastSection) {
      lastSection = ing.section || '';
      if (lastSection) ingPanel.append(el('h4', { class: 'ing-section', dir: 'auto' }, lastSection));
      ul = el('ul', { class: 'ing-list' });
      ingPanel.append(ul);
    }
    ul.append(el('li', {},
      el('span', { class: 'ing-qty', dir: 'auto' }, amountText(ing, factor)),
      el('span', { dir: 'auto' }, ing.name)));
  }
  if (!recipe.ingredients.length) ingPanel.append(el('div', { class: 'hint' }, 'אין עדיין מצרכים. אפשר להוסיף בעריכה.'));
  cols.append(ingPanel);

  const stepPanel = el('div', { class: 'panel' });
  stepPanel.append(el('h3', {}, 'אופן ההכנה'));
  const ol = el('ol', { class: 'step-list' });
  for (const s of recipe.steps) ol.append(el('li', { dir: 'auto' }, ...withTimers(s.instruction)));
  stepPanel.append(ol);
  if (!recipe.steps.length) stepPanel.append(el('div', { class: 'hint' }, 'אין עדיין שלבים. אפשר להוסיף בעריכה.'));
  if (recipe.notes) stepPanel.append(el('div', { class: 'notes', dir: 'auto' }, el('b', {}, 'הערות'), el('div', {}, recipe.notes)));
  const otherTags = recipe.tags.filter((t) => !STATUS_TAGS.has(t));
  if (otherTags.length) stepPanel.append(el('div', { class: 'tag-row', style: 'margin-top:16px' }, ...otherTags.map((t) => el('button', { class: 'tag', onclick: () => { state.filters = EMPTY_FILTERS(); $('#searchInput').value = ''; setFilter('tag', t); } }, '#' + t))));
  cols.append(stepPanel);

  view.append(cols);
  view.append(el('div', { class: 'detail-foot' },
    el('button', { class: 'btn danger small', onclick: () => deleteRecipe(recipe.id) }, 'מחיקת המתכון')));
  c.append(view);
}

function goBackToList() {
  // when we came from the list, step back in history so the phone's back button stays in sync
  if (cameFromList) history.back();
  else go('');
}

async function toggleStatus(tag) {
  const { recipe } = detailState;
  const had = recipe.tags.includes(tag);
  let tags = had ? recipe.tags.filter((t) => t !== tag) : [...recipe.tags, tag];
  // "הכנתי" and "לנסות" don't go together; "לא הצליח" still counts as made
  if (!had && tag === 'הכנתי') tags = tags.filter((t) => t !== 'לנסות');
  if (!had && tag === 'לנסות') tags = tags.filter((t) => t !== 'הכנתי' && t !== 'לא הצליח');
  if (!had && tag === 'לא הצליח') tags = tags.filter((t) => t !== 'לנסות');
  const before = recipe.tags;
  recipe.tags = tags; paintDetail();
  try {
    await api.put(`/api/recipes/${recipe.id}/tags`, { tags });
    const cached = state.all.find((r) => r.id === recipe.id);
    if (cached) { cached.tags = tags; delete cached._idx; }
    toast(had ? `הורד הסימון "${tag}"` : `סומן "${tag}"`);
  } catch (e) {
    recipe.tags = before; paintDetail();
    toast('השמירה נכשלה: ' + e.message);
  }
}

function prettyNum(n) { const r = Math.round(n * 100) / 100; return Number.isInteger(r) ? String(r) : String(parseFloat(r.toFixed(2))); }
function changeServings(d) { setServings(detailState.servings + d); }
function setServings(v) { if (!Number.isFinite(v) || v < 1) v = 1; if (v > 999) v = 999; detailState.servings = v; paintDetail(); }

async function deleteRecipe(id) {
  if (!confirm('למחוק את המתכון? אי אפשר לבטל את זה.')) return;
  try {
    await api.del('/api/recipes/' + id); toast('המתכון נמחק');
    state.all = state.all.filter((r) => r.id !== id);
    go(''); reloadEverything().then(() => { if (currentView === 'list') renderList(); });
  } catch (e) { toast('המחיקה נכשלה: ' + e.message); }
}

/* ------------------------------ modals ------------------------------ */

function openModal(title, bodyNode, footNode, kind = '') {
  const root = $('#modalRoot');
  root.innerHTML = '';
  const modal = el('div', { class: 'modal ' + kind, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'modal-head' }, el('h2', {}, title), el('button', { class: 'x', 'aria-label': 'סגירה', onclick: closeModal }, '×')),
    el('div', { class: 'modal-body' }, bodyNode),
    footNode);
  root.append(el('div', { class: 'modal-backdrop', onclick: closeModal }), modal);
  root.classList.add('open'); root.setAttribute('aria-hidden', 'false');
  document.body.classList.add('no-scroll');
  pushOverlay(hideModal);
}
function hideModal() { const root = $('#modalRoot'); root.classList.remove('open'); root.setAttribute('aria-hidden', 'true'); root.innerHTML = ''; document.body.classList.remove('no-scroll'); }
function closeModal() { return popOverlay(); }

/* ---- book modal ---- */
const BOOK_COLORS = ['#e07a5f', '#c9a227', '#3d7068', '#6d597a', '#b56576', '#457b9d'];

// Opens on top of whatever is open; resolves with the new book's id (or null).
function openBookModal() {
  return new Promise((resolve) => {
    const body = el('div', {});
    const fTitle = inputField('שם', 'text', 'למשל: אפייה של שישי');
    const fAuthor = inputField('מחבר (לא חובה)', 'text', 'למשל: סבתא');
    const colorWrap = el('div', { class: 'color-swatches' });
    BOOK_COLORS.forEach((col, i) => {
      const id = 'col' + i;
      colorWrap.append(el('label', { for: id },
        el('input', { type: 'radio', name: 'bookColor', id, value: col, ...(i === 0 ? { checked: 'checked' } : {}) }),
        el('span', { style: `background:${col}` })));
    });
    body.append(fTitle.wrap, fAuthor.wrap, el('div', { class: 'field' }, el('label', {}, 'צבע'), colorWrap));

    const layer = el('div', { class: 'layer' });
    const close = () => { layer.remove(); };
    const foot = el('div', { class: 'modal-foot' },
      el('button', { class: 'btn ghost', onclick: () => { popOverlay(); resolve(null); } }, 'ביטול'),
      el('button', { class: 'btn primary', onclick: async () => {
        if (!fTitle.input.value.trim()) { toast('צריך שם לספר'); return; }
        const color = $('input[name=bookColor]:checked', body)?.value || BOOK_COLORS[0];
        try {
          const { id } = await api.post('/api/books', { title: fTitle.input.value, author: fAuthor.input.value, color });
          toast('הספר נוצר'); await loadMeta(); await popOverlay(); resolve(id);
          if (currentView === 'list') renderList();
        } catch (e) { toast('נכשל: ' + e.message); }
      } }, 'יצירת ספר'));
    layer.append(el('div', { class: 'modal-backdrop', onclick: () => { popOverlay(); resolve(null); } }),
      el('div', { class: 'modal small', role: 'dialog', 'aria-modal': 'true' },
        el('div', { class: 'modal-head' }, el('h2', {}, 'ספר חדש'), el('button', { class: 'x', 'aria-label': 'סגירה', onclick: () => { popOverlay(); resolve(null); } }, '×')),
        el('div', { class: 'modal-body' }, body), foot));
    $('#modalRoot').classList.add('open');
    document.body.classList.add('no-scroll');
    $('#modalRoot').append(layer);
    pushOverlay(() => { close(); if (!$('#modalRoot .modal:not(.small)')) hideModal(); });
    setTimeout(() => fTitle.input.focus(), 50);
  });
}

/* ---- recipe modal ---- */
function defaultBookId() {
  if (state.filters.book) return state.filters.book;
  if (prefs.lastBook && state.books.some((b) => b.id === prefs.lastBook)) return prefs.lastBook;
  const counts = countBy(state.all.map((r) => ({ r })), (r) => r.book_id);
  return [...state.books].sort((a, b) => (counts.get(b.id) || 0) - (counts.get(a.id) || 0))[0]?.id || '';
}

function openRecipeModal(existing, preset) {
  const r = existing || { ...(preset || {}), book_id: defaultBookId(), category: state.filters.category || '' };
  const isNew = !existing;
  const body = el('div', {});
  let imageKey = r.image_key || null;
  let tagsNow = new Set(r.tags || []);

  // --- paste box (new recipes): paste any recipe text and fill the form from it
  let pasteBox = null;
  if (isNew) {
    const ta = el('textarea', { class: 'paste-text', rows: '5', placeholder: 'הדביקו כאן מתכון מכל מקום (הודעה, אתר, פתק). השורה הראשונה הופכת לשם, שורות עם כמויות למצרכים, והשאר לשלבים.' });
    pasteBox = el('div', { class: 'paste-box' },
      el('div', { class: 'paste-title' }, '📋 יש לכם את המתכון כטקסט?'),
      ta,
      el('div', { class: 'paste-actions' },
        el('button', { class: 'btn primary small', type: 'button', onclick: () => fillFromText(ta.value) }, 'מילוי השדות מהטקסט'),
        navigator.clipboard?.readText ? el('button', { class: 'btn ghost small', type: 'button', onclick: async () => {
          try { ta.value = await navigator.clipboard.readText(); if (ta.value.trim()) fillFromText(ta.value); } catch { toast('אין גישה ללוח. אפשר להדביק בתיבה בלחיצה ארוכה.'); }
        } }, 'הדבקה מהלוח') : null));
  }

  const fTitle = inputField('שם המתכון', 'text', 'למשל: ריזוטו לימון', r.title || '');
  fTitle.input.required = true;

  // category: free text with suggestions and quick chips
  const catList = el('datalist', { id: 'catOptions' }, ...[...new Set(state.all.map((x) => x.category).filter(Boolean))].map((c) => el('option', { value: c })));
  const catInput = el('input', { type: 'text', list: 'catOptions', placeholder: 'למשל: עוף', value: r.category || '' });
  const catChips = el('div', { class: 'chip-wrap tight' });
  const paintCatChips = () => {
    catChips.innerHTML = '';
    const cats = [...new Set(state.all.map((x) => x.category).filter(Boolean))].filter((c) => /[\u0590-\u05FF]/.test(c));
    for (const cat of cats) catChips.append(chip(`${categoryEmoji(cat)} ${cat}`, catInput.value === cat, () => { catInput.value = catInput.value === cat ? '' : cat; paintCatChips(); }));
  };
  catInput.addEventListener('input', paintCatChips);
  paintCatChips();

  const bookSel = el('select', { onchange: async (e) => {
    if (e.target.value !== '__new') return;
    const id = await openBookModal();
    paintBooks(id || defaultBookId());
  } });
  const paintBooks = (sel) => {
    bookSel.innerHTML = '';
    for (const b of state.books) bookSel.append(el('option', { value: b.id, selected: b.id === sel }, b.title));
    bookSel.append(el('option', { value: '__new' }, '+ ספר חדש…'));
  };
  paintBooks(r.book_id || defaultBookId());

  const fServings = inputField('מנות', 'number', '4', r.baseServings || r.servings || 4); fServings.input.inputMode = 'numeric';
  const fPrep = inputField('הכנה (דק\')', 'number', '0', r.prep_minutes || ''); fPrep.input.inputMode = 'numeric';
  const fCook = inputField('בישול (דק\')', 'number', '0', r.cook_minutes || ''); fCook.input.inputMode = 'numeric';

  const statusChips = el('div', { class: 'chip-wrap tight' });
  const paintStatus = () => {
    statusChips.innerHTML = '';
    for (const s of STATUS) statusChips.append(chip(`${s.icon} ${s.label}`, tagsNow.has(s.tag), () => { tagsNow.has(s.tag) ? tagsNow.delete(s.tag) : tagsNow.add(s.tag); paintStatus(); }));
  };
  paintStatus();

  const diffSel = el('select', {});
  for (const d of ['easy', 'medium', 'hard']) diffSel.append(el('option', { value: d, selected: (r.difficulty || 'easy') === d }, DIFF_LABEL[d]));
  const fDesc = textareaField('תיאור קצר', 'כמה זה יוצא, כמה זמן לוקח', r.description || '');
  const fCuisine = inputField('מטבח', 'text', 'למשל: איטלקי', r.cuisine || '');
  const fTags = inputField('תגיות נוספות (מופרדות בפסיק)', 'text', 'מהיר, צמחוני', (r.tags || []).filter((t) => !STATUS_TAGS.has(t)).join(', '));
  const fNotes = textareaField('הערות', 'טיפים, גרסאות קודמות, מאיפה המתכון', r.notes || '');

  // image uploader
  const preview = el('img', { class: 'img-preview', style: imageKey ? '' : 'display:none', ...(imageKey ? { src: imgUrl(imageKey) } : {}) });
  const fileInput = el('input', { type: 'file', accept: 'image/*', style: 'display:none', onchange: async (e) => {
    const file = e.target.files[0]; if (!file) return;
    drop.textContent = 'מעלה…';
    try {
      const res = await fetch('/api/images', { method: 'POST', headers: { 'content-type': file.type }, body: file });
      if (!res.ok) throw new Error('upload failed');
      const data = await res.json(); imageKey = data.key;
      preview.src = imgUrl(imageKey); preview.style.display = ''; drop.textContent = '📷 החלפת תמונה';
    } catch (err) { toast('העלאת התמונה נכשלה'); drop.textContent = '📷 הוספת תמונה'; }
  } });
  const drop = el('button', { class: 'img-drop', type: 'button', onclick: () => fileInput.click() }, imageKey ? '📷 החלפת תמונה' : '📷 הוספת תמונה (לא חובה)');

  // ingredient rows
  const ingWrap = el('div', { class: 'row-editor' });
  const addIng = (ing = {}, focus, after) => {
    const row = ingredientRow(ing, () => addIng({ section: row.querySelector('.i-sec').value }, true, row));
    ingWrap.insertBefore(row, after ? after.nextSibling : addIngBtn);
    if (focus) row.querySelector('.i-name').focus();
    return row;
  };
  const addIngBtn = el('button', { class: 'btn ghost small add-line', type: 'button', onclick: () => addIng({ section: lastSectionIn(ingWrap) }, true) }, '+ מצרך');
  ingWrap.append(addIngBtn);
  (r.ingredients && r.ingredients.length ? r.ingredients : [{}]).forEach((i) => addIng(i));

  // step rows
  const stepWrap = el('div', { class: 'row-editor' });
  const addStep = (s = '', focus) => { const row = stepRow(s); stepWrap.insertBefore(row, addStepBtn); if (focus) row.querySelector('textarea').focus(); };
  const addStepBtn = el('button', { class: 'btn ghost small add-line', type: 'button', onclick: () => addStep('', true) }, '+ שלב');
  stepWrap.append(addStepBtn);
  (r.steps && r.steps.length ? r.steps.map((s) => s.instruction ?? s) : ['']).forEach((s) => addStep(s));

  function fillFromText(text) {
    if (!text.trim()) { toast('התיבה ריקה'); return; }
    const p = parseRecipeText(text);
    if (p.title && !fTitle.input.value.trim()) fTitle.input.value = p.title;
    if (p.servings) fServings.input.value = p.servings;
    if (p.prep_minutes) fPrep.input.value = p.prep_minutes;
    if (p.cook_minutes) fCook.input.value = p.cook_minutes;
    if (p.ingredients.length) {
      ingWrap.querySelectorAll('.ing-row').forEach((row) => { if (!row.querySelector('.i-name').value.trim()) row.remove(); });
      p.ingredients.forEach((i) => addIng(i));
    }
    if (p.steps.length) {
      stepWrap.querySelectorAll('.step-row').forEach((row) => { if (!row.querySelector('textarea').value.trim()) row.remove(); });
      p.steps.forEach((s) => addStep(s));
    }
    if (p.notes.length) fNotes.input.value = [fNotes.input.value, ...p.notes].filter(Boolean).join('\n');
    if (p.notes.length) more.open = true;
    pasteBox.classList.add('done');
    toast(`מילאתי ${p.ingredients.length} מצרכים ו-${p.steps.length} שלבים. כדאי לעבור על זה לפני השמירה.`);
    fTitle.input.focus();
  }

  const more = el('details', { class: 'more', ...(existing && (r.description || r.notes || r.cuisine) ? { open: 'open' } : {}) },
    el('summary', {}, 'פרטים נוספים: תיאור, הערות, רמת קושי, מטבח ותגיות'),
    fDesc.wrap, fNotes.wrap,
    el('div', { class: 'field-row' }, fieldWrap('רמת קושי', diffSel), fCuisine.wrap),
    fTags.wrap);

  body.append(
    pasteBox,
    fTitle.wrap,
    el('div', { class: 'field' }, el('label', {}, 'קטגוריה'), catInput, catList, catChips),
    el('div', { class: 'field-row-3' }, fServings.wrap, fPrep.wrap, fCook.wrap),
    el('div', { class: 'field' }, el('label', {}, 'מצרכים'), el('div', { class: 'hint', style: 'margin:-2px 0 8px' }, 'אפשר לכתוב שורה שלמה בשדה המצרך, למשל "2 כוסות קמח", והכמות תתפצל לבד.'), ingWrap),
    el('div', { class: 'field' }, el('label', {}, 'אופן ההכנה'), el('div', { class: 'hint', style: 'margin:-2px 0 8px' }, 'זמנים כמו "10 דקות" הופכים לטיימר.'), stepWrap),
    el('div', { class: 'field' }, el('label', {}, 'סטטוס'), statusChips),
    el('div', { class: 'field-row' }, fieldWrap('ספר', bookSel), el('div', { class: 'field' }, el('label', {}, 'תמונה'), drop, preview, fileInput)),
    more,
  );

  const saveBtn = el('button', { class: 'btn primary', onclick: save }, isNew ? 'שמירת המתכון' : 'שמירת שינויים');
  const foot = el('div', { class: 'modal-foot' }, el('button', { class: 'btn ghost', onclick: closeModal }, 'ביטול'), saveBtn);

  async function save() {
    const extraTags = fTags.input.value.split(',').map((s) => s.trim()).filter(Boolean);
    const payload = {
      title: fTitle.input.value, book_id: bookSel.value, description: fDesc.input.value, notes: fNotes.input.value,
      image_key: imageKey, servings: parseInt(fServings.input.value, 10) || 4,
      prep_minutes: parseInt(fPrep.input.value, 10) || 0, cook_minutes: parseInt(fCook.input.value, 10) || 0,
      difficulty: diffSel.value, cuisine: fCuisine.input.value.trim(), category: catInput.value.trim(),
      tags: [...new Set([...STATUS.map((s) => s.tag).filter((t) => tagsNow.has(t)), ...extraTags])],
      ingredients: [...ingWrap.querySelectorAll('.ing-row')].map((row) => {
        splitRow(row);
        return {
          section: row.querySelector('.i-sec').value, quantity: parseQty(row.querySelector('.i-qty').value), unit: row.querySelector('.i-unit').value,
          name: row.querySelector('.i-name').value, scalable: !row.querySelector('.i-fixed').checked,
        };
      }).filter((i) => i.name.trim()),
      steps: [...stepWrap.querySelectorAll('.s-text')].map((t) => t.value).filter((s) => s.trim()),
    };
    if (!payload.title.trim()) { toast('צריך שם למתכון'); fTitle.input.focus(); return; }
    if (!payload.book_id || payload.book_id === '__new') {
      if (state.books.length) payload.book_id = state.books[0].id;
      else { const { id } = await api.post('/api/books', { title: 'המתכונים שלי', color: BOOK_COLORS[0] }); payload.book_id = id; }
    }
    saveBtn.disabled = true; saveBtn.textContent = 'שומר…';
    try {
      let id = r.id;
      if (existing) await api.put('/api/recipes/' + r.id, payload);
      else id = (await api.post('/api/recipes', payload)).id;
      prefs.lastBook = payload.book_id; savePrefs();
      await popOverlay();
      toast(existing ? 'המתכון עודכן' : 'המתכון נוסף');
      await reloadEverything();
      if (existing) await renderDetail(id); else go('/recipe/' + id);
    } catch (e) { toast('השמירה נכשלה: ' + e.message); saveBtn.disabled = false; saveBtn.textContent = isNew ? 'שמירת המתכון' : 'שמירת שינויים'; }
  }

  openModal(existing ? 'עריכת מתכון' : 'מתכון חדש', body, foot, 'full');
}

// "1/2", "½", "1,5" → a number the server accepts; leaves anything else as typed
function parseQty(v) {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const p = parseIngredientLine(s + ' x');
  if (p && p.quantity !== '' && p.name === 'x') return p.quantity;
  return s;
}

// If the whole line was typed into the name field ("2 כוסות קמח"), split it into quantity, unit and name.
function splitRow(row) {
  const q = row.querySelector('.i-qty'), u = row.querySelector('.i-unit'), n = row.querySelector('.i-name');
  if (q.value.trim() || u.value.trim() || !n.value.trim()) return;
  const p = parseIngredientLine(n.value);
  if (!p || (p.quantity === '' && !p.unit)) return;
  q.value = p.quantity; u.value = p.unit; n.value = p.name;
  if (p.scalable === false) row.querySelector('.i-fixed').checked = true;
}

function ingredientRow(ing, onEnter) {
  const row = el('div', { class: 'ing-row' });
  const name = el('input', { class: 'i-name', type: 'text', placeholder: 'מצרך (או שורה שלמה)', value: ing.name ?? '', enterkeyhint: 'next' });
  name.addEventListener('blur', () => splitRow(row));
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); splitRow(row); onEnter(); } });
  row.append(
    el('input', { class: 'i-qty', type: 'text', inputmode: 'decimal', placeholder: 'כמות', value: ing.quantity ?? '' }),
    el('input', { class: 'i-unit', type: 'text', placeholder: 'יחידה', value: ing.unit ?? '' }),
    name,
    el('button', { class: 'mini-x', type: 'button', title: 'הסרה', 'aria-label': 'הסרת מצרך', onclick: () => row.remove() }, '×'));
  const fixedId = 'fx' + Math.random().toString(36).slice(2, 7);
  const fixed = el('input', { class: 'i-fixed', type: 'checkbox', id: fixedId, ...(ing.scalable === false ? { checked: 'checked' } : {}) });
  const sec = el('input', { class: 'i-sec', type: 'text', placeholder: 'חלק, למשל: לבצק', value: ing.section ?? '' });
  row.append(el('div', { class: 'ing-extra' }, sec, el('label', { for: fixedId, class: 'hint fixed-lbl' }, fixed, 'כמות קבועה')));
  return row;
}

function stepRow(text) {
  const row = el('div', { class: 'step-row' });
  row.append(
    el('textarea', { class: 's-text', rows: '2', placeholder: 'מה עושים בשלב הזה…' }, text || ''),
    el('button', { class: 'mini-x', type: 'button', title: 'הסרה', 'aria-label': 'הסרת שלב', onclick: () => row.remove() }, '×'));
  return row;
}

/* ---- field helpers ---- */
function fieldWrap(label, inputNode) { return el('div', { class: 'field' }, el('label', {}, label), inputNode); }
function inputField(label, type, ph, value = '') { const input = el('input', { type, placeholder: ph, value: value }); return { wrap: fieldWrap(label, input), input }; }
function textareaField(label, ph, value = '') { const input = el('textarea', { placeholder: ph }, value); return { wrap: fieldWrap(label, input), input }; }

/* ------------------------- amounts & scaling ------------------------- */

// Hebrew units: singular <-> plural, so "1 כף" scaled ×2 reads "2 כפות".
const PLURAL = { 'כף': 'כפות', 'כפית': 'כפיות', 'כוס': 'כוסות', 'שן': 'שיניים', 'חבילה': 'חבילות', 'גביע': 'גביעים', 'קופסה': 'קופסאות', 'פרוסה': 'פרוסות', 'ענף': 'ענפים', 'צרור': 'צרורות', 'מיכל': 'מיכלים' };
const SINGULAR = Object.fromEntries(Object.entries(PLURAL).map(([a, b]) => [b, a]));
const ADJ = { 'גדושה': 'גדושות', 'שטוחה': 'שטוחות', 'קטנה': 'קטנות', 'גדולה': 'גדולות' };
const ADJ_S = Object.fromEntries(Object.entries(ADJ).map(([a, b]) => [b, a]));

const METRIC = /^(גרם|מ"ל|ק"ג|ליטר)/;
function fmtQty(n, unit) {
  if (n === null || n === undefined || !Number.isFinite(n)) return '';
  if (unit && METRIC.test(unit)) return prettyNum(n >= 20 ? Math.round(n) : Math.round(n * 10) / 10);
  const whole = Math.floor(n + 1e-9), frac = n - whole;
  const nice = [[0.25, '¼'], [1 / 3, '⅓'], [0.5, '½'], [2 / 3, '⅔'], [0.75, '¾']];
  if (n >= 10) return String(Math.round(n));
  for (const [v, sym] of nice) if (Math.abs(frac - v) < 0.04) return whole ? `${whole}${sym}` : sym;
  if (frac < 0.04) return String(whole);
  if (frac > 0.96) return String(whole + 1);
  return prettyNum(Math.round(n * 10) / 10);
}

function agreeUnit(unit, n) {
  if (!unit) return unit;
  const [head, ...rest] = unit.split(' ');
  const many = n > 1 + 1e-9;
  let h = head;
  if (many && PLURAL[h]) h = PLURAL[h];
  if (!many && SINGULAR[h]) h = SINGULAR[h];
  const tail = rest.map((w) => (many && ADJ[w]) ? ADJ[w] : (!many && ADJ_S[w]) ? ADJ_S[w] : w);
  return [h, ...tail].join(' ');
}

// Scales the numbers inside free text such as "2-3" or "15-30 מ"ל". Leaves "1 ס"מ"-style sizes alone.
function scaleText(text, factor) {
  if (Math.abs(factor - 1) < 1e-6) return text;
  return text.replace(/(\d+(?:\.\d+)?)(?![\d.])(?!\s*(?:ס"מ|מעלות|%))(\s*(?:גרם|מ"ל|ק"ג|ליטר))?/g,
    (m, num, unit) => fmtQty(parseFloat(num) * factor, unit && unit.trim()) + (unit || ''));
}

function amountText(ing, factor) {
  if (ing.quantity === null || ing.quantity === undefined) {
    if (!ing.unit) return '';
    return ing.scalable ? scaleText(ing.unit, factor) : ing.unit;
  }
  const q = ing.scalable ? ing.quantity * factor : ing.quantity;
  const unit = agreeUnit(ing.unit, q);
  return unit ? `${fmtQty(q, unit)} ${unit}` : fmtQty(q);
}

async function copyIngredients() {
  const { recipe, servings } = detailState;
  const factor = servings / (recipe.baseServings || 1);
  const lines = [`${recipe.title} (${servings} מנות)`];
  let last;
  for (const ing of recipe.ingredients) {
    if ((ing.section || '') !== last) { last = ing.section || ''; if (last) lines.push('', last + ':'); }
    const amt = amountText(ing, factor);
    lines.push(`- ${ing.name}${amt ? ' — ' + amt : ''}`);
  }
  const text = lines.join('\n');
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = el('textarea', { style: 'position:fixed;opacity:0' }, text); document.body.append(ta); ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
  }
  toast('רשימת המצרכים הועתקה');
}

function lastSectionIn(wrap) { const secs = [...wrap.querySelectorAll('.i-sec')]; return secs.length ? secs[secs.length - 1].value : ''; }

/* ------------------------------- timers ------------------------------- */

const WORD_TIMES = [
  [/שעתיים וחצי/, 150], [/שעתיים/, 120], [/שעה וחצי/, 90], [/שעה ורבע/, 75], [/חצי שעה/, 30], [/רבע שעה/, 15],
];
// Finds durations in a step: "10 דקות", "5-7 דקות", "45 שניות", "2 שעות", "חצי שעה", "שעה וחצי".
const TIME_RE = /(\d+(?:\.\d+)?)(?:\s*[-–]\s*(\d+(?:\.\d+)?))?\s*(דקות|דקה|דק'|שניות|שעות|שעה)|שעתיים וחצי|שעתיים|שעה וחצי|שעה ורבע|חצי שעה|רבע שעה/g;

function stepTimers(text) {
  const found = [];
  for (const m of text.matchAll(TIME_RE)) {
    let sec;
    if (m[1]) {
      const n = parseFloat(m[2] || m[1]); // ranges: use the longer end, you can always stop early
      sec = /שני/.test(m[3]) ? n : /שע/.test(m[3]) ? n * 3600 : n * 60;
    } else {
      sec = WORD_TIMES.find(([re]) => re.test(m[0]))[1] * 60;
    }
    if (sec >= 10 && sec <= 12 * 3600) found.push({ index: m.index, length: m[0].length, label: m[0], seconds: sec });
  }
  return found;
}

// Splits a step into text and clickable timer buttons.
function withTimers(text, recipeTitle) {
  const parts = []; let at = 0;
  for (const t of stepTimers(text)) {
    if (t.index > at) parts.push(text.slice(at, t.index));
    parts.push(el('button', { class: 'timer-chip', title: 'הפעלת טיימר', onclick: (e) => { e.stopPropagation(); startTimer(t.seconds, `${recipeTitle || detailState?.recipe?.title || ''} · ${t.label}`); } }, '⏱ ' + t.label));
    at = t.index + t.length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

const timers = [];
let timerTick = null;
function fmtClock(sec) {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
function startTimer(seconds, label) {
  timers.push({ id: Math.random().toString(36).slice(2), label, end: Date.now() + seconds * 1000, done: false });
  toast('הטיימר הופעל');
  if (!timerTick) timerTick = setInterval(paintTimers, 500);
  paintTimers();
}
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.3);
    });
  } catch {}
  if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
}
function paintTimers() {
  const rail = $('#rail'); rail.innerHTML = '';
  const now = Date.now();
  for (const t of timers) {
    const left = (t.end - now) / 1000;
    if (left <= 0 && !t.done) { t.done = true; beep(); toast('⏰ ' + t.label); }
    rail.append(el('div', { class: 'timer' + (t.done ? ' done' : '') },
      el('span', { class: 'timer-time' }, t.done ? 'הזמן נגמר' : fmtClock(left)),
      el('span', { class: 'timer-label', dir: 'auto' }, t.label),
      el('button', { class: 'mini-x', title: 'סגירה', onclick: () => { timers.splice(timers.indexOf(t), 1); paintTimers(); } }, '×')));
  }
  rail.classList.toggle('show', timers.length > 0);
  if (!timers.length) { clearInterval(timerTick); timerTick = null; }
}

/* ---------------------------- cooking mode ---------------------------- */

const cook = { i: 0, lock: null };
async function openCookMode() {
  cook.i = 0;
  $('#cook').classList.add('open');
  document.body.style.overflow = 'hidden';
  pushOverlay(hideCook);
  try { cook.lock = await navigator.wakeLock?.request('screen'); } catch {}
  paintCook();
}
function hideCook() {
  $('#cook').classList.remove('open');
  document.body.style.overflow = '';
  try { cook.lock?.release(); } catch {}
  cook.lock = null;
}
function closeCookMode() { return popOverlay(); }
function cookKey(e) {
  if (e.key === 'Escape') closeCookMode();
  else if (e.key === 'ArrowLeft') cookGo(1);   // RTL: left = next
  else if (e.key === 'ArrowRight') cookGo(-1);
}
function cookGo(d) {
  const n = detailState.recipe.steps.length;
  cook.i = Math.min(n - 1, Math.max(0, cook.i + d));
  paintCook();
}
function paintCook() {
  const { recipe, servings } = detailState;
  const factor = servings / (recipe.baseServings || 1);
  const steps = recipe.steps, n = steps.length;
  const box = $('#cook'); box.innerHTML = '';

  const ingList = el('ul', { class: 'cook-ings' });
  let last;
  for (const ing of recipe.ingredients) {
    if ((ing.section || '') !== last) { last = ing.section || ''; if (last) ingList.append(el('li', { class: 'cook-sec', dir: 'auto' }, last)); }
    const cb = el('input', { type: 'checkbox' });
    ingList.append(el('li', {}, el('label', { dir: 'auto' }, cb, ' ', el('b', {}, amountText(ing, factor)), ' ', ing.name)));
  }

  box.append(
    el('div', { class: 'cook-top' },
      el('div', { class: 'cook-title', dir: 'auto' }, `${recipe.title} · ${servings} מנות`),
      el('button', { class: 'btn ghost small', onclick: closeCookMode }, 'יציאה')),
    el('div', { class: 'cook-progress' }, el('span', { style: `width:${((cook.i + 1) / n) * 100}%` })),
    el('div', { class: 'cook-body' },
      el('div', { class: 'cook-step' },
        el('div', { class: 'cook-count' }, `שלב ${cook.i + 1} מתוך ${n}`),
        el('div', { class: 'cook-text', dir: 'auto' }, ...withTimers(steps[cook.i].instruction, recipe.title)),
        el('div', { class: 'cook-nav' },
          el('button', { class: 'btn ghost', onclick: () => cookGo(-1), ...(cook.i === 0 ? { disabled: 'disabled' } : {}) }, '→ הקודם'),
          cook.i < n - 1
            ? el('button', { class: 'btn primary', onclick: () => cookGo(1) }, 'הבא ←')
            : el('button', { class: 'btn primary', onclick: closeCookMode }, 'סיימתי 🎉'))),
      el('details', { class: 'cook-side', open: window.innerWidth > 860 ? 'open' : null }, el('summary', {}, 'מצרכים'), ingList)));
}


/* ------------------------------ search ------------------------------ */

function onSearch(e) {
  state.filters.q = e.target.value;
  $('#searchClear').hidden = !e.target.value;
  listScroll = 0;
  if (currentView !== 'list') { go(''); return; }
  renderList();
  window.scrollTo(0, 0);
}

/* ------------------------------ install ----------------------------- */

let installPrompt = null;
function setupInstall() {
  const btn = $('#installBtn');
  const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
  }
  if (standalone) return;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installPrompt = e;
    btn.hidden = false;
  });
  btn.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    installPrompt = null;
    btn.hidden = true;
    if (outcome === 'accepted') toast('האפליקציה מותקנת');
  });
  window.addEventListener('appinstalled', () => { btn.hidden = true; installPrompt = null; });
}


/* ------------------------------- boot ------------------------------- */

async function boot() {
  setupInstall();
  $('#homeBtn').addEventListener('click', () => { state.filters = EMPTY_FILTERS(); $('#searchInput').value = ''; $('#searchClear').hidden = true; listScroll = 0; if (currentView === 'list') renderList(); else go(''); });
  $('#fab').addEventListener('click', () => openRecipeModal(null));
  $('#filterBtn').addEventListener('click', openFilterSheet);
  $('#searchInput').addEventListener('input', onSearch);
  $('#searchInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#searchClear').addEventListener('click', () => { const i = $('#searchInput'); i.value = ''; onSearch({ target: i }); i.focus(); });
  window.addEventListener('hashchange', route);
  window.addEventListener('scroll', () => document.body.classList.toggle('scrolled', window.scrollY > 40), { passive: true });
  document.addEventListener('keydown', (e) => {
    if ($('#cook').classList.contains('open')) { cookKey(e); return; }
    if (e.key === 'Escape' && overlays.length) { closeModal(); return; }
    // "/" jumps to search on a computer
    if (e.key === '/' && !overlays.length && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) { e.preventDefault(); $('#searchInput').focus(); }
  });

  renderList();
  try { await reloadEverything(); } catch (e) { $('#content').innerHTML = `<div class="empty">אין חיבור לשרת. ${esc(e.message)}</div>`; return; }
  await route();
}

boot();
