/* Pure helpers shared by the app: search normalisation and the "paste a recipe" parser.
   No DOM here, so the same file runs in Node for tests. */

/* ------------------------------ search ------------------------------ */

const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };

// Lower-case, drop niqqud and quote marks, and treat final letters like regular ones,
// so "עגבניה", "עגבנייה" and "עַגְבָנִיּוֹת" all find each other well enough.
function normalize(s) {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[ךםןףץ]/g, (c) => FINALS[c])
    .replace(/["'׳״`]/g, '')
    .replace(/יי/g, 'י')
    .replace(/וו/g, 'ו')
    .replace(/[-–—_/.,:;()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function searchWords(q) { return normalize(q).split(' ').filter(Boolean); }

// Drops a Hebrew plural or feminine ending so "עגבניה" also finds "עגבניות" and "ביצה" finds "ביצים".
function stem(w) {
  if (w.length < 4 || !/[\u05D0-\u05EA]$/.test(w)) return w;
  return w.replace(/(?:יות|ות|ים|ה|ת)$/, '');
}
const has = (text, w) => text.includes(w) || (stem(w) !== w && text.includes(stem(w)));

// Builds (once per recipe) the normalised text for each searchable field.
function searchIndex(r) {
  if (r._idx) return r._idx;
  r._idx = {
    title: normalize(r.title),
    desc: normalize([r.description, r.category, r.cuisine, r.book_title].filter(Boolean).join(' ')),
    tags: normalize((r.tags || []).join(' ')),
    ing: (r.ingredient_names || []).map((n) => [n, normalize(n)]),
    rest: normalize([r.steps_text, r.notes].filter(Boolean).join(' ')),
  };
  return r._idx;
}

// Returns null when the recipe doesn't match, otherwise { score, why } where `why` names the
// ingredient that matched when the title didn't, so the list can show "מצרך: שום".
function matchRecipe(r, words) {
  if (!words.length) return { score: 0, why: null };
  const idx = searchIndex(r);
  let score = 0; let why = null;
  for (const w of words) {
    if (has(idx.title, w)) { score += idx.title.startsWith(w) ? 12 : 10; continue; }
    const ing = idx.ing.find(([, n]) => has(n, w));
    if (ing) { score += 6; if (!why) why = 'מצרך: ' + ing[0]; continue; }
    if (has(idx.tags, w) || has(idx.desc, w)) { score += 4; continue; }
    if (has(idx.rest, w)) { score += 1; if (!why) why = 'מופיע באופן ההכנה'; continue; }
    return null;
  }
  return { score, why };
}

/* ---------------------------- categories ---------------------------- */

const CATEGORY_EMOJI = {
  'בשר': '🥩', 'עוף': '🍗', 'דגים': '🐟', 'מאפים': '🥐', 'מרקים': '🍲', 'מתוקים': '🍰',
  'סלטים וממרחים': '🥗', 'סלטים': '🥗', 'פסטה': '🍝', 'תוספות': '🍚', 'ארוחת בוקר': '🍳',
  'צמחוני': '🥕', 'שתייה': '🥤', 'רטבים': '🫙',
  'Main': '🍽️', 'Salad': '🥗', 'Breakfast': '🍳', 'Dessert': '🍰', 'Soup': '🍲',
};
function categoryEmoji(cat) { return CATEGORY_EMOJI[cat] || '🍴'; }

const TILE_COLORS = ['#f6e3d9', '#e6efe9', '#f3ead2', '#e9e3f0', '#f4dfe3', '#dfe9f2', '#efe7dc'];
function categoryColor(cat) {
  let h = 0; for (const ch of String(cat || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return TILE_COLORS[h % TILE_COLORS.length];
}

/* --------------------------- recipe parser --------------------------- */

// Units the parser recognises right after a quantity ("2 כוסות קמח").
const UNITS = [
  'כפות גדושות', 'כף גדושה', 'כפיות גדושות', 'כפית גדושה', 'כפות שטוחות', 'כף שטוחה', 'כפיות שטוחות', 'כפית שטוחה',
  'כוסות', 'כוס', 'כפות', 'כף', 'כפיות', 'כפית', 'גרם', 'ג\'', 'גר\'', 'ק"ג', 'קילו', 'מ"ל', 'ליטר', 'ל\'',
  'שיניים', 'שן', 'חבילות', 'חבילה', 'גביעים', 'גביע', 'קופסאות', 'קופסה', 'פחית', 'פחיות', 'פרוסות', 'פרוסה',
  'ענפים', 'ענף', 'צרורות', 'צרור', 'מיכלים', 'מיכל', 'קורט', 'קמצוץ', 'חופן', 'חופנים', 'יחידות', 'יחידה',
  'g', 'gr', 'kg', 'ml', 'l', 'cup', 'cups', 'tbsp', 'tsp', 'oz', 'lb', 'clove', 'cloves', 'pinch',
];
const UNIT_ALIAS = { "ג'": 'גרם', "גר'": 'גרם', 'קילו': 'ק"ג', "ל'": 'ליטר', 'g': 'g', 'gr': 'g' };
const FRACTIONS = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 };
const WORD_QTY = { 'חצי': 0.5, 'רבע': 0.25, 'שלושת רבעי': 0.75, 'אחד': 1, 'אחת': 1, 'שתיים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3, 'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5 };
const NO_QTY_UNITS = ['לפי הטעם', 'קורט', 'קמצוץ', 'חופן', 'לטיגון', 'לפיזור', 'להברשה', 'לקישוט', 'להגשה', 'מעט'];

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const UNIT_RE = new RegExp('^(' + UNITS.slice().sort((a, b) => b.length - a.length).map(escRe).join('|') + ')(?=\\s|$)', 'i');
const NUM = '(\\d+(?:[.,]\\d+)?(?:\\s*/\\s*\\d+)?(?:\\s*[½¼¾⅓⅔⅛])?|[½¼¾⅓⅔⅛])';
const QTY_RE = new RegExp('^' + NUM + '(?:\\s*[-–]\\s*' + NUM + ')?\\s*');

function parseNumber(s) {
  s = s.replace(',', '.').trim();
  let total = 0;
  const frac = s.match(/[½¼¾⅓⅔⅛]/);
  if (frac) { total += FRACTIONS[frac[0]]; s = s.replace(frac[0], '').trim(); }
  if (!s) return total;
  const slash = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (slash) return total + Number(slash[1]) / Number(slash[2]);
  return total + Number(s);
}

// "2 כוסות קמח", "קמח - 2 כוסות", "1/2 כפית מלח", "מלח לפי הטעם", "3 ביצים".
function parseIngredientLine(line) {
  let s = cleanLine(line);
  if (!s) return null;
  const out = { quantity: '', unit: '', name: s, scalable: true };

  // "name - 2 cups" / "name: 2 cups"
  const tail = s.match(/^(.+?)\s*[-–:]\s*((?:\d|[½¼¾⅓⅔⅛]).*)$/);
  if (tail && !QTY_RE.test(s)) {
    const r = parseIngredientLine(tail[2] + ' ' + tail[1]);
    if (r && r.quantity !== '') return r;
  }

  // word quantities: "חצי כוס סוכר"
  for (const [w, v] of Object.entries(WORD_QTY)) {
    if (s.startsWith(w + ' ')) { s = String(v) + s.slice(w.length); break; }
  }

  const m = s.match(QTY_RE);
  if (m) {
    const hi = m[2] ? parseNumber(m[2]) : null;
    const lo = parseNumber(m[1]);
    let rest = s.slice(m[0].length);
    if (hi !== null) {
      // a range ("2-3 שיניים") keeps the range as text in the unit field
      const u = rest.match(UNIT_RE);
      const unitWord = u ? (UNIT_ALIAS[u[1]] || u[1]) : '';
      if (u) rest = rest.slice(u[0].length);
      return { quantity: '', unit: `${fmtNum(lo)}-${fmtNum(hi)}${unitWord ? ' ' + unitWord : ''}`, name: rest.replace(/^(של\s+)/, '').trim() || s, scalable: true };
    }
    const u = rest.match(UNIT_RE);
    if (u) { out.unit = UNIT_ALIAS[u[1]] || u[1]; rest = rest.slice(u[0].length); }
    rest = rest.replace(/^\s*(של\s+)/, '').trim();
    if (Number.isFinite(lo) && rest) { out.quantity = fmtNum(lo); out.name = rest; return out; }
  }

  // "מלח לפי הטעם", "שמן לטיגון"
  for (const nq of NO_QTY_UNITS) {
    const i = s.indexOf(' ' + nq);
    if (i > 0) return { quantity: '', unit: nq, name: s.slice(0, i).replace(/[,]$/, '').trim(), scalable: false };
    if (s.startsWith(nq + ' ')) return { quantity: '', unit: nq, name: s.slice(nq.length).trim(), scalable: false };
  }
  return out;
}

function fmtNum(n) { const r = Math.round(n * 1000) / 1000; return String(r); }

// Strips bullets, list numbers and check boxes from a pasted line.
function cleanLine(line) {
  return String(line || '')
    .replace(/^\s*(?:[-*•·▪◦–—✓✔☐☑□]|\d{1,2}[.)](?!\d)|\(\d{1,2}\))\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/^#+\s*/, '')
    .trim();
}

const ING_HEAD = /^(?:#+\s*)?(?:ה?מצרכים|ה?רכיבים|מה צריך|ingredients)(?=[\s:]|$)[^\n]*$/i;
const STEP_HEAD = /^(?:#+\s*)?(?:אופן ה?הכנה|ה?הוראות(?: הכנה)?|ה?הכנה|שלבי ה?הכנה|דרך ה?הכנה|method|instructions|directions|preparation)(?=[\s:]|$)[^\n]*$/i;
const NOTE_HEAD = /^(?:#+\s*)?(?:הערות|טיפים|טיפ|notes|tips)\s*:?\s*$/i;

function looksLikeIngredient(line) {
  const s = cleanLine(line);
  if (!s || s.length > 70) return false;
  if (QTY_RE.test(s) && !/[.!?]$/.test(s)) return true;
  if (Object.keys(WORD_QTY).some((w) => s.startsWith(w + ' ')) && s.split(' ').length <= 6) return true;
  return NO_QTY_UNITS.some((u) => s.includes(u)) && s.split(' ').length <= 6;
}

// Turns free text (a message, a website, a note) into { title, servings, ingredients, steps, notes }.
function parseRecipeText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  const res = { title: '', servings: null, prep_minutes: null, cook_minutes: null, ingredients: [], steps: [], notes: [] };
  let mode = null; let section = '';
  let sawHeads = false;

  const firstReal = lines.find((l) => l);
  if (firstReal && !ING_HEAD.test(firstReal) && !STEP_HEAD.test(firstReal) && !looksLikeIngredient(firstReal) && cleanLine(firstReal).length <= 60) {
    res.title = cleanLine(firstReal).replace(/:$/, '');
  }
  let skippedTitle = !res.title;

  for (const raw of lines) {
    if (!raw) continue;
    if (!skippedTitle && raw === firstReal) { skippedTitle = true; continue; }
    const line = cleanLine(raw);

    const serv = line.match(/(?:ל|עבור\s*|מספיק ל[-־]?\s*)?[-־]?(\d+)\s*(?:מנות|סועדים|אנשים|servings|portions)/i);
    // "4 מנות" alone on a line is the yield, even though it starts with a number like an ingredient does
    const servOnly = serv && /^[^\d]{0,20}\d+\s*(?:מנות|סועדים|אנשים|servings|portions)[\s.):]*$/i.test(line);
    if (serv && line.length < 50 && (servOnly || !looksLikeIngredient(raw))) { res.servings = Number(serv[1]); continue; }
    const prep = line.match(/^(?:זמן )?הכנה\s*:?\s*(\d+)\s*דק/); if (prep) { res.prep_minutes = Number(prep[1]); continue; }
    const cook = line.match(/^(?:זמן )?(?:בישול|אפייה)\s*:?\s*(\d+)\s*דק/); if (cook) { res.cook_minutes = Number(cook[1]); continue; }

    if (ING_HEAD.test(raw) || ING_HEAD.test(line)) { mode = 'ing'; section = ''; sawHeads = true; continue; }
    if (STEP_HEAD.test(raw) || STEP_HEAD.test(line)) { mode = 'step'; sawHeads = true; continue; }
    if (NOTE_HEAD.test(raw) || NOTE_HEAD.test(line)) { mode = 'note'; sawHeads = true; continue; }

    // a short line ending with ":" inside ingredients is a section heading ("לבצק:")
    if (/:$/.test(line) && line.length <= 30 && !looksLikeIngredient(line)) {
      if (mode === 'ing' || (!mode && !res.steps.length)) { section = line.slice(0, -1).trim(); mode = mode || 'ing'; continue; }
      if (mode === 'step') continue;
    }

    let target = mode;
    if (!target) target = looksLikeIngredient(raw) ? 'ing' : (res.ingredients.length || line.length > 40 ? 'step' : 'ing');
    if (!sawHeads && target === 'ing' && res.steps.length) target = 'step';

    if (target === 'ing') {
      const ing = parseIngredientLine(line);
      if (ing) res.ingredients.push({ ...ing, section });
    } else if (target === 'step') {
      res.steps.push(line);
    } else {
      res.notes.push(line);
    }
  }
  return res;
}

if (typeof module !== 'undefined') {
  module.exports = { normalize, searchWords, matchRecipe, parseIngredientLine, parseRecipeText, categoryEmoji, categoryColor };
}
