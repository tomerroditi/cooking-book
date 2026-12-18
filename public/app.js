/* The Cooking Book — front-end SPA (vanilla JS) */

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

const state = {
  books: [],
  meta: { cuisines: [], categories: [], tags: [] },
  filters: { q: '', book: '', cuisine: '', category: '', difficulty: '', tag: '', maxTime: '' },
  recipes: [],
};

const $ = (sel, root = document) => root.querySelector(sel);
const el = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) { if (kid == null) continue; n.append(kid.nodeType ? kid : document.createTextNode(kid)); }
  return n;
};
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2400);
}

function fmtTime(min) { if (!min) return '—'; if (min < 60) return `${min} דק'`; const h = Math.floor(min / 60), m = min % 60; return m ? `${h} ש' ${m} דק'` : `${h} ש'`; }
const DIFF_LABEL = { easy: 'קל', medium: 'בינוני', hard: 'מאתגר' };
function imgUrl(key) { return key ? `/api/images/${key}` : null; }

/* --------------------------- data loading --------------------------- */

async function loadMeta() {
  const [books, meta] = await Promise.all([api.get('/api/books'), api.get('/api/meta')]);
  state.books = books; state.meta = meta;
}

function queryString() {
  const f = state.filters; const p = new URLSearchParams();
  for (const k of ['q', 'book', 'cuisine', 'category', 'difficulty', 'tag', 'maxTime']) if (f[k]) p.set(k, f[k]);
  return p.toString();
}

async function loadRecipes() {
  state.recipes = await api.get('/api/recipes' + (queryString() ? '?' + queryString() : ''));
}

/* ------------------------------ router ------------------------------ */

async function route() {
  const hash = location.hash.slice(1);
  if (hash.startsWith('/recipe/')) return renderDetail(hash.split('/')[2]);
  return renderList();
}

function go(hash) { location.hash = hash; }

/* ----------------------------- sidebar ------------------------------ */

function renderSidebar() {
  const f = state.filters;
  const sb = $('#sidebar'); sb.innerHTML = '';

  // books
  const bookGroup = el('div', { class: 'filter-group' }, el('h4', {}, 'ספרים'));
  const bookList = el('div', { class: 'book-list' });
  bookList.append(el('div', { class: 'book-item' + (f.book === '' ? ' active' : ''), onclick: () => setFilter('book', '') },
    el('span', { class: 'book-dot', style: 'background:#bbb' }), el('span', {}, 'כל המתכונים')));
  for (const b of state.books) {
    bookList.append(el('div', { class: 'book-item' + (f.book === b.id ? ' active' : ''), onclick: () => setFilter('book', f.book === b.id ? '' : b.id) },
      el('span', { class: 'book-dot', style: `background:${esc(b.color || '#e07a5f')}` }),
      el('span', {}, b.title),
      el('span', { class: 'count' }, String(b.recipe_count))));
  }
  bookGroup.append(bookList);
  sb.append(bookGroup);

  // selects
  const selGroup = el('div', { class: 'filter-group' }, el('h4', {}, 'סינון'));
  selGroup.append(makeSelect('cuisine', 'כל המטבחים', state.meta.cuisines));
  selGroup.append(el('div', { style: 'height:8px' }));
  selGroup.append(makeSelect('category', 'כל הקטגוריות', state.meta.categories));
  selGroup.append(el('div', { style: 'height:8px' }));
  selGroup.append(makeSelect('difficulty', 'כל רמות הקושי', [['easy', 'קל'], ['medium', 'בינוני'], ['hard', 'מאתגר']]));
  selGroup.append(el('div', { style: 'height:8px' }));
  selGroup.append(makeSelect('maxTime', 'כל זמן הכנה', [['15', 'עד 15 דקות'], ['30', 'עד חצי שעה'], ['60', 'עד שעה'], ['90', 'עד שעה וחצי']]));
  sb.append(selGroup);

  // tags
  if (state.meta.tags.length) {
    const tagGroup = el('div', { class: 'filter-group' }, el('h4', {}, 'תגיות'));
    const chips = el('div', { class: 'chip-list' });
    for (const t of state.meta.tags) {
      chips.append(el('button', { class: 'chip' + (f.tag === t ? ' active' : ''), onclick: () => setFilter('tag', f.tag === t ? '' : t) }, t));
    }
    tagGroup.append(chips);
    sb.append(tagGroup);
  }
}

function makeSelect(key, allLabel, options) {
  const sel = el('select', { class: 'select', onchange: (e) => setFilter(key, e.target.value) });
  sel.append(el('option', { value: '' }, allLabel));
  for (const o of options) {
    const [val, label] = Array.isArray(o) ? o : [o, o];
    const opt = el('option', { value: val }, label);
    if (state.filters[key] === String(val)) opt.selected = true;
    sel.append(opt);
  }
  return sel;
}

async function setFilter(key, value) {
  state.filters[key] = value;
  if (location.hash.startsWith('#/recipe/')) go('');
  await refreshList();
}

/* ------------------------------- list ------------------------------- */

async function renderList() {
  renderSidebar();
  const c = $('#content');
  c.innerHTML = '';
  c.append(el('div', { class: 'loading' }, 'טוען מתכונים…'));
  await refreshList();
}

async function refreshList() {
  renderSidebar();
  try { await loadRecipes(); } catch (e) { toast('הטעינה נכשלה: ' + e.message); return; }
  const c = $('#content'); c.innerHTML = '';

  const activeCount = Object.entries(state.filters).filter(([k, v]) => v).length;
  const head = el('div', { class: 'content-head' },
    el('div', {},
      el('h1', {}, 'מתכונים'),
      el('div', { class: 'sub' }, `${state.recipes.length === 1 ? 'מתכון אחד' : state.recipes.length + ' מתכונים'}${activeCount ? ' · מסונן' : ''}`)));
  c.append(head);

  // active filter pills
  const f = state.filters;
  const pills = [];
  const pillDefs = [
    ['q', f.q && `“${f.q}”`], ['book', f.book && (state.books.find((b) => b.id === f.book)?.title)],
    ['cuisine', f.cuisine], ['category', f.category], ['difficulty', DIFF_LABEL[f.difficulty] || f.difficulty],
    ['tag', f.tag && `#${f.tag}`], ['maxTime', f.maxTime && `עד ${f.maxTime} דק'`],
  ];
  for (const [key, label] of pillDefs) if (label) pills.push(el('span', { class: 'pill' }, label, el('button', { onclick: () => { if (key === 'q') $('#searchInput').value = ''; setFilter(key, ''); } }, '×')));
  if (pills.length) { const pf = el('div', { class: 'active-filters' }, ...pills, el('button', { class: 'btn ghost small', onclick: clearFilters }, 'ניקוי הכל')); c.append(pf); }

  if (!state.recipes.length) {
    c.append(el('div', { class: 'empty' }, el('div', { class: 'big' }, '🍽️'), el('div', {}, 'אין מתכונים שמתאימים. אפשר לשנות את הסינון או להוסיף מתכון חדש.')));
    return;
  }

  const grid = el('div', { class: 'grid' });
  for (const r of state.recipes) grid.append(recipeCard(r));
  c.append(grid);
}

function recipeCard(r) {
  const media = imgUrl(r.image_key)
    ? el('div', { class: 'card-img' }, el('img', { src: imgUrl(r.image_key), loading: 'lazy', alt: r.title }))
    : el('div', { class: 'card-img' }, el('div', { class: 'placeholder' }, '🍲'));
  const tags = el('div', { class: 'tag-row' }, ...(r.tags || []).slice(0, 3).map((t) => el('span', { class: 'tag' }, t)));
  return el('div', { class: 'card', onclick: () => go('/recipe/' + r.id) },
    media,
    el('div', { class: 'card-body' },
      el('div', { class: 'card-title', dir: 'auto' }, r.title),
      r.description ? el('div', { class: 'card-desc', dir: 'auto' }, r.description) : null,
      tags,
      el('div', { class: 'card-meta' },
        el('span', { class: 'card-book' }, el('span', { class: 'book-dot', style: `background:${esc(r.book_color || '#ccc')}` }), r.book_title || ''),
        el('span', {}, '⏱ ' + fmtTime(r.total_minutes)))));
}

async function clearFilters() {
  state.filters = { q: '', book: '', cuisine: '', category: '', difficulty: '', tag: '', maxTime: '' };
  $('#searchInput').value = '';
  await refreshList();
}

/* ------------------------------ detail ------------------------------ */

let detailState = null;

async function renderDetail(id) {
  const c = $('#content'); c.innerHTML = ''; c.append(el('div', { class: 'loading' }, 'טוען…'));
  let recipe;
  try { recipe = await api.get('/api/recipes/' + id); } catch (e) { c.innerHTML = ''; c.append(el('div', { class: 'empty' }, 'המתכון לא נמצא.')); return; }
  detailState = { recipe, servings: recipe.servings };
  paintDetail();
}

function paintDetail() {
  const { recipe } = detailState;
  const servings = detailState.servings;
  const factor = servings / (recipe.baseServings || 1);
  const c = $('#content'); c.innerHTML = '';

  const hero = imgUrl(recipe.image_key)
    ? el('div', { class: 'detail-hero' }, el('img', { src: imgUrl(recipe.image_key), alt: recipe.title }))
    : el('div', { class: 'detail-hero' }, el('div', { class: 'placeholder' }, '🍲'));

  const view = el('div', { class: 'detail' });
  view.append(el('button', { class: 'back', onclick: () => go('') }, '→ חזרה למתכונים'));
  view.append(hero);
  view.append(el('h1', { dir: 'auto' }, recipe.title));
  if (recipe.description) view.append(el('div', { class: 'desc', dir: 'auto' }, recipe.description));

  const book = state.books.find((b) => b.id === recipe.book_id);
  view.append(el('div', { class: 'meta-row' },
    el('span', {}, book ? ['📗 ', el('b', {}, book.title)] : ''),
    recipe.cuisine ? el('span', {}, ['🌍 ', el('b', {}, recipe.cuisine)]) : null,
    recipe.category ? el('span', {}, ['🍽 ', el('b', {}, recipe.category)]) : null,
    el('span', {}, ['⏱ הכנה ', el('b', {}, fmtTime(recipe.prep_minutes)), ' · בישול ', el('b', {}, fmtTime(recipe.cook_minutes))]),
    el('span', {}, ['📊 ', el('b', {}, DIFF_LABEL[recipe.difficulty] || recipe.difficulty)])));

  view.append(el('div', { class: 'detail-actions' },
    recipe.steps.length ? el('button', { class: 'btn primary small', onclick: () => openCookMode() }, '👩‍🍳 מצב בישול') : null,
    el('button', { class: 'btn ghost small', onclick: () => copyIngredients() }, '📋 העתקת מצרכים'),
    el('button', { class: 'btn ghost small', onclick: () => openRecipeModal(recipe) }, '✎ עריכה'),
    el('button', { class: 'btn danger small', onclick: () => deleteRecipe(recipe.id) }, 'מחיקה')));

  // columns
  const cols = el('div', { class: 'detail-cols' });

  // ingredients panel with serving control
  const ingPanel = el('div', { class: 'panel' });
  ingPanel.append(el('h3', {}, 'מצרכים'));
  const stepper = el('div', { class: 'stepper' },
    el('button', { onclick: () => changeServings(-1) }, '−'),
    el('input', { type: 'number', min: '1', value: String(servings), id: 'servInput', onchange: (e) => setServings(parseInt(e.target.value, 10)) }),
    el('button', { onclick: () => changeServings(1) }, '+'));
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
  cols.append(ingPanel);

  // steps
  const stepPanel = el('div', { class: 'panel' });
  stepPanel.append(el('h3', {}, 'אופן ההכנה'));
  const ol = el('ol', { class: 'step-list' });
  for (const s of recipe.steps) ol.append(el('li', { dir: 'auto' }, ...withTimers(s.instruction)));
  stepPanel.append(ol);
  if (recipe.notes) stepPanel.append(el('div', { class: 'notes', dir: 'auto' }, el('b', {}, 'הערות'), el('div', {}, recipe.notes)));
  if (recipe.tags?.length) stepPanel.append(el('div', { class: 'tag-row', style: 'margin-top:16px' }, ...recipe.tags.map((t) => el('span', { class: 'tag' }, '#' + t))));
  cols.append(stepPanel);

  view.append(cols);
  c.append(view);
}

function prettyNum(n) { const r = Math.round(n * 100) / 100; return Number.isInteger(r) ? String(r) : String(parseFloat(r.toFixed(2))); }
function changeServings(d) { setServings(detailState.servings + d); }
function setServings(v) { if (!Number.isFinite(v) || v < 1) v = 1; if (v > 999) v = 999; detailState.servings = v; paintDetail(); }

async function deleteRecipe(id) {
  if (!confirm('למחוק את המתכון? אי אפשר לבטל את זה.')) return;
  try { await api.del('/api/recipes/' + id); toast('המתכון נמחק'); await loadMeta(); go(''); } catch (e) { toast('המחיקה נכשלה: ' + e.message); }
}

/* ------------------------------ modals ------------------------------ */

function openModal(title, bodyNode, footNode) {
  const root = $('#modalRoot');
  root.innerHTML = '';
  const modal = el('div', { class: 'modal' },
    el('div', { class: 'modal-head' }, el('h2', {}, title), el('button', { class: 'x', onclick: closeModal }, '×')),
    el('div', { class: 'modal-body' }, bodyNode),
    footNode);
  root.append(el('div', { class: 'modal-backdrop', onclick: closeModal }), modal);
  root.classList.add('open'); root.setAttribute('aria-hidden', 'false');
}
function closeModal() { const root = $('#modalRoot'); root.classList.remove('open'); root.setAttribute('aria-hidden', 'true'); root.innerHTML = ''; }

/* ---- book modal ---- */
const BOOK_COLORS = ['#e07a5f', '#c9a227', '#3d7068', '#6d597a', '#b56576', '#457b9d'];

function openBookModal() {
  const body = el('div', {});
  const fTitle = inputField('שם', 'text', 'למשל: אפייה של שישי');
  const fAuthor = inputField('מחבר (לא חובה)', 'text', 'למשל: סבתא');
  const fDesc = textareaField('תיאור (לא חובה)', 'על מה הספר?');
  const colorWrap = el('div', { class: 'color-swatches' });
  BOOK_COLORS.forEach((col, i) => {
    const id = 'col' + i;
    colorWrap.append(el('label', { for: id },
      el('input', { type: 'radio', name: 'bookColor', id, value: col, ...(i === 0 ? { checked: 'checked' } : {}) }),
      el('span', { style: `background:${col}` })));
  });
  body.append(fTitle.wrap, fAuthor.wrap, fDesc.wrap, el('div', { class: 'field' }, el('label', {}, 'צבע'), colorWrap));

  const foot = el('div', { class: 'modal-foot' },
    el('button', { class: 'btn ghost', onclick: closeModal }, 'ביטול'),
    el('button', { class: 'btn primary', onclick: async () => {
      if (!fTitle.input.value.trim()) { toast('צריך שם'); return; }
      const color = $('input[name=bookColor]:checked', body)?.value || BOOK_COLORS[0];
      try {
        await api.post('/api/books', { title: fTitle.input.value, author: fAuthor.input.value, description: fDesc.input.value, color });
        toast('הספר נוצר'); closeModal(); await loadMeta(); renderSidebar(); await refreshList();
      } catch (e) { toast('נכשל: ' + e.message); }
    } }, 'יצירת ספר'));
  openModal('ספר חדש', body, foot);
}

/* ---- recipe modal ---- */
function openRecipeModal(existing) {
  const r = existing || {};
  const body = el('div', {});
  let imageKey = r.image_key || null;

  const fTitle = inputField('שם המתכון', 'text', 'למשל: ריזוטו לימון', r.title || '');
  const bookSel = el('select', {});
  for (const b of state.books) { const o = el('option', { value: b.id }, b.title); if (r.book_id === b.id) o.selected = true; bookSel.append(o); }
  const fBook = { wrap: fieldWrap('ספר', bookSel), input: bookSel };
  const fDesc = textareaField('תיאור', 'תיאור קצר: כמה זה יוצא וכמה זמן לוקח', r.description || '');

  const fServings = inputField('מספר מנות', 'number', '4', r.baseServings || r.servings || 4);
  const fPrep = inputField('הכנה (דקות)', 'number', '10', r.prep_minutes ?? 0);
  const fCook = inputField('בישול (דקות)', 'number', '20', r.cook_minutes ?? 0);

  const diffSel = el('select', {});
  for (const d of ['easy', 'medium', 'hard']) { const o = el('option', { value: d }, DIFF_LABEL[d]); if ((r.difficulty || 'easy') === d) o.selected = true; diffSel.append(o); }
  const fDiff = { input: diffSel };
  const fCuisine = inputField('מטבח', 'text', 'למשל: איטלקי', r.cuisine || '');
  const fCategory = inputField('קטגוריה', 'text', 'למשל: עוף', r.category || '');
  const fTags = inputField('תגיות (מופרדות בפסיק)', 'text', 'מהיר, צמחוני', (r.tags || []).join(', '));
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
  const drop = el('div', { class: 'img-drop', onclick: () => fileInput.click() }, imageKey ? '📷 החלפת תמונה' : '📷 הוספת תמונה (לא חובה)');

  // ingredient rows
  const ingWrap = el('div', { class: 'row-editor' });
  const addIng = (ing = {}) => ingWrap.insertBefore(ingredientRow(ing), addIngBtn);
  const addIngBtn = el('button', { class: 'btn ghost small add-line', onclick: () => addIng({ section: lastSectionIn(ingWrap) }) }, '+ מצרך');
  ingWrap.append(addIngBtn);
  (r.ingredients && r.ingredients.length ? r.ingredients : [{}]).forEach((i) => addIng(i));

  // step rows
  const stepWrap = el('div', { class: 'row-editor' });
  const addStep = (s = '') => stepWrap.insertBefore(stepRow(s), addStepBtn);
  const addStepBtn = el('button', { class: 'btn ghost small add-line', onclick: () => addStep('') }, '+ שלב');
  stepWrap.append(addStepBtn);
  (r.steps && r.steps.length ? r.steps.map((s) => s.instruction) : ['']).forEach((s) => addStep(s));

  body.append(
    fTitle.wrap, fBook.wrap, fDesc.wrap,
    el('div', { class: 'field-row-3' }, fServings.wrap, fPrep.wrap, fCook.wrap),
    el('div', { class: 'field-row-3' }, fieldWrap('רמת קושי', diffSel), fCuisine.wrap, fCategory.wrap),
    el('div', { class: 'field' }, el('label', {}, 'תמונה'), drop, preview, fileInput),
    el('div', { class: 'field' }, el('label', {}, 'מצרכים'), el('div', { class: 'hint', style: 'margin:-2px 0 8px' }, 'כמות, יחידה ומצרך. "חלק" מקבץ מצרכים תחת כותרת, למשל "לבצק".'), ingWrap),
    el('div', { class: 'field' }, el('label', {}, 'אופן ההכנה'), el('div', { class: 'hint', style: 'margin:-2px 0 8px' }, 'זמנים כמו "10 דקות" הופכים לטיימר.'), stepWrap),
    fNotes.wrap,
    fTags.wrap,
  );

  const foot = el('div', { class: 'modal-foot' },
    el('button', { class: 'btn ghost', onclick: closeModal }, 'ביטול'),
    el('button', { class: 'btn primary', onclick: async () => {
      const payload = {
        title: fTitle.input.value, book_id: fBook.input.value, description: fDesc.input.value, notes: fNotes.input.value,
        image_key: imageKey, servings: parseInt(fServings.input.value, 10) || 4,
        prep_minutes: parseInt(fPrep.input.value, 10) || 0, cook_minutes: parseInt(fCook.input.value, 10) || 0,
        difficulty: fDiff.input.value, cuisine: fCuisine.input.value, category: fCategory.input.value,
        tags: fTags.input.value.split(',').map((s) => s.trim()).filter(Boolean),
        ingredients: [...ingWrap.querySelectorAll('.ing-row')].map((row) => ({
          section: row.querySelector('.i-sec').value, quantity: row.querySelector('.i-qty').value, unit: row.querySelector('.i-unit').value,
          name: row.querySelector('.i-name').value, scalable: !row.querySelector('.i-fixed').checked,
        })).filter((i) => i.name.trim()),
        steps: [...stepWrap.querySelectorAll('.s-text')].map((t) => t.value).filter((s) => s.trim()),
      };
      if (!payload.title.trim()) { toast('צריך שם למתכון'); return; }
      if (!payload.book_id) { toast('צריך לבחור ספר (או ליצור אחד)'); return; }
      try {
        if (existing) await api.put('/api/recipes/' + r.id, payload);
        else await api.post('/api/recipes', payload);
        toast(existing ? 'המתכון עודכן' : 'המתכון נוסף'); closeModal();
        await loadMeta();
        if (existing) { await renderDetail(r.id); } else { go(''); await refreshList(); }
      } catch (e) { toast('השמירה נכשלה: ' + e.message); }
    } }, existing ? 'שמירת שינויים' : 'הוספת מתכון'));

  openModal(existing ? 'עריכת מתכון' : 'מתכון חדש', body, foot);
}

function ingredientRow(ing) {
  const row = el('div', { class: 'ing-row' });
  row.append(
    el('input', { class: 'i-qty', type: 'text', placeholder: 'כמות', value: ing.quantity ?? '' }),
    el('input', { class: 'i-unit', type: 'text', placeholder: 'יחידה', value: ing.unit ?? '' }),
    el('input', { class: 'i-name', type: 'text', placeholder: 'מצרך', value: ing.name ?? '' }),
    el('button', { class: 'mini-x', title: 'הסרה', onclick: () => row.remove() }, '×'),
    el('input', { class: 'i-sec', type: 'text', placeholder: 'חלק (לא חובה), למשל: לבצק', value: ing.section ?? '' }));
  const fixedId = 'fx' + Math.random().toString(36).slice(2, 7);
  const fixed = el('input', { class: 'i-fixed', type: 'checkbox', id: fixedId, ...(ing.scalable === false ? { checked: 'checked' } : {}) });
  row.append(el('label', { for: fixedId, class: 'hint', style: 'grid-column:1 / -1; display:flex; gap:6px; align-items:center; margin-top:-2px' }, fixed, 'כמות קבועה (לא משתנה עם מספר המנות)'));
  return row;
}

function stepRow(text) {
  const row = el('div', { class: 'step-row' });
  row.append(
    el('textarea', { class: 's-text', rows: '2', placeholder: 'מה עושים בשלב הזה…' }, text || ''),
    el('button', { class: 'mini-x', title: 'הסרה', onclick: () => row.remove() }, '×'));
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
  try { cook.lock = await navigator.wakeLock?.request('screen'); } catch {}
  paintCook();
}
function closeCookMode() {
  $('#cook').classList.remove('open');
  document.body.style.overflow = '';
  try { cook.lock?.release(); } catch {}
  cook.lock = null;
}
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

let searchTimer;
function onSearch(e) {
  clearTimeout(searchTimer);
  const v = e.target.value;
  searchTimer = setTimeout(async () => { state.filters.q = v; if (location.hash.startsWith('#/recipe/')) go(''); await refreshList(); }, 250);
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
  $('#homeBtn').addEventListener('click', () => { go(''); });
  $('#addRecipeBtn').addEventListener('click', () => {
    if (!state.books.length) { toast('קודם צריך ליצור ספר'); openBookModal(); return; }
    openRecipeModal(null);
  });
  $('#addBookBtn').addEventListener('click', openBookModal);
  $('#searchInput').addEventListener('input', onSearch);
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', (e) => {
    if ($('#cook').classList.contains('open')) { cookKey(e); return; }
    if (e.key === 'Escape') closeModal();
  });

  try { await loadMeta(); } catch (e) { $('#content').innerHTML = `<div class="empty">אין חיבור לשרת. ${esc(e.message)}</div>`; return; }
  await route();
}

boot();
