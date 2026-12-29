// Languages for the game's panels: English (the source), Tiếng Việt, 中文.
// The game writes its text in English; this layer swaps what is on screen for the chosen language. It
// looks each piece of text up in a dictionary (src/lang/*.js) keyed by the English, so the game code
// stays as it is and a line with no translation simply stays English. Text drawn inside the 3D scene
// (signs, floating numbers) is not touched.
export const LANGS = [['en', 'English'], ['vi', 'Tiếng Việt'], ['zh', '中文']];
const KEY = 'basecity:lang';
const LOADERS = { vi: () => import('./lang/vi.js'), zh: () => import('./lang/zh.js') };

export function currentLang() {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved && LANGS.some(([k]) => k === saved)) return saved;
  } catch { /* none */ }
  // nobody chose yet: follow the browser when it is one of ours
  const nav = (typeof navigator !== 'undefined' && (navigator.language || '')).toLowerCase();
  if (nav.startsWith('vi')) return 'vi';
  if (nav.startsWith('zh')) return 'zh';
  return 'en';
}

// Switching reloads the page: every panel is then drawn once, in one language.
export function setLang(lang) {
  try { localStorage.setItem(KEY, lang); } catch { /* none */ }
  location.reload();
}

const ATTRS = ['placeholder', 'title', 'aria-label'];
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'NOSCRIPT', 'CODE']);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s) => s.replace(/\s+/g, ' ').trim();

let exact = null; // Map: English -> translation
let patterns = []; // [{ re, out, frag }] for lines with changing parts, written with {} in the dictionary
const cache = new Map(); // text -> translation | null
const done = new WeakMap(); // text node -> the translation we last wrote into it
let missEl = null; // dev: English left on screen -> the element holding it
export const missed = new Set(); // English left on screen (dev: window.__i18nMiss)

function build(dict) {
  exact = new Map();
  patterns = [];
  for (const [en, out] of Object.entries(dict)) {
    if (!out) continue;
    if (!en.includes('{}')) { exact.set(en, out); continue; }
    const parts = en.split('{}');
    if (parts.join('').replace(/[^A-Za-z]/g, '').length < 3) continue; // too loose: it would match anything
    const frag = parts.reduce((a, b) => (b.length > a.length ? b : a), '');
    // A changing part is a number or a name, not a stretch of sentence. Two places where a loose match would turn
    // "Post a task" into half a translation: a part that opens the line before a plain word ("{} task") is a count,
    // so it needs a digit; a part glued to the end of a word ("task{}") is a plural ending or starts a new clause.
    const checks = parts.slice(0, -1).map((before, i) => {
      const after = parts[i + 1];
      if (i === 0 && before === '' && /^ [A-Za-z]/.test(after)) return (v) => /\d/.test(v);
      if (/[A-Za-z]$/.test(before)) return (v) => v === '' || v === 's' || v === 'es' || !/^[A-Za-z]/.test(v);
      return null;
    });
    patterns.push({ re: new RegExp(`^${parts.map(esc).join('(.*?)')}$`, 's'), out, frag, checks, weight: parts.join('').length });
  }
  patterns.sort((a, b) => b.weight - a.weight); // the most specific line wins
}

function lookup(text, depth = 0) {
  if (exact.has(text)) return exact.get(text);
  if (cache.has(text)) return cache.get(text);
  let res = null;
  for (const p of patterns) {
    if (!text.includes(p.frag)) continue;
    const m = p.re.exec(text);
    if (!m) continue;
    if (p.checks.some((ok, k) => ok && !ok(m[k + 1] ?? ''))) continue;
    let i = 0;
    // {} takes the changing parts in order; {2} picks one by position. Each part is translated too
    res = p.out.replace(/\{(\d*)\}/g, (_, n) => {
      const part = m[n ? Number(n) : ++i] ?? '';
      const core = part.trim();
      const got = depth < 2 && /[A-Za-z]{2}/.test(core) && lookup(core, depth + 1);
      return got ? part.replace(core, () => got) : part;
    });
    break;
  }
  // "A · B · C" lines: translate the pieces we know
  if (res == null && depth === 0 && text.includes(' · ')) {
    let hit = false;
    const bits = text.split(' · ').map((b) => { const t = lookup(b, 1); if (t != null) hit = true; return t ?? b; });
    if (hit) res = bits.join(' · ');
  }
  if (cache.size > 6000) cache.clear();
  cache.set(text, res);
  return res;
}

function tr(raw) {
  const text = squash(raw);
  if (text.length < 2 || !/[A-Za-z]{2}/.test(text)) return null;
  const out = lookup(text);
  if (out == null) { if (missed.size < 4000) missed.add(text); return null; }
  return raw.replace(/^(\s*)[\s\S]*?(\s*)$/, (_, a, b) => a + out + b);
}

function textNode(n) {
  const v = n.nodeValue;
  if (!v || done.get(n) === v) return;
  const out = tr(v);
  if (out != null && out !== v) { done.set(n, out); n.nodeValue = out; }
  else if (out == null && missEl) missEl.set(squash(v), n.parentElement);
}

function attrs(el) {
  for (const a of ATTRS) {
    const v = el.getAttribute?.(a);
    if (!v || el[`__i18n_${a}`] === v) continue;
    const out = tr(v);
    if (out != null && out !== v) { el[`__i18n_${a}`] = out; el.setAttribute(a, out); }
  }
}

const skipped = (el) => !el || SKIP.has(el.nodeName) || el.closest?.('[data-noi18n]') || el.isContentEditable;

function walk(root) {
  if (root.nodeType === 3) { if (!skipped(root.parentElement)) textNode(root); return; }
  if (root.nodeType !== 1 || skipped(root)) return;
  attrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => (n.nodeType === 1 && (SKIP.has(n.nodeName) || n.hasAttribute('data-noi18n')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 3) textNode(n); else attrs(n); }
}

// Translate a line the game is about to hand to something this layer cannot see (canvas text, share text)
export function t(text) {
  if (!exact) return text;
  return lookup(squash(String(text))) ?? text;
}

export async function startI18n() {
  const lang = currentLang();
  document.documentElement.lang = lang === 'zh' ? 'zh-Hans' : lang;
  document.documentElement.dataset.lang = lang;
  if (lang === 'en' || !LOADERS[lang]) return;
  // our own words are on screen: keep the browser's auto-translate from rewriting them a second time
  document.documentElement.setAttribute('translate', 'no');
  const meta = document.createElement('meta'); meta.name = 'google'; meta.content = 'notranslate'; document.head.append(meta);
  let dict;
  try { dict = (await LOADERS[lang]()).default; } catch { return; } // no dictionary: the game stays English
  build(dict);
  if (import.meta.env?.DEV) { window.__i18nMiss = missed; window.__i18nMissEl = missEl = new Map(); }
  if (exact.has(document.title)) document.title = exact.get(document.title);
  walk(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') { if (!skipped(m.target.parentElement)) textNode(m.target); }
      else if (m.type === 'attributes') { if (!skipped(m.target)) attrs(m.target); }
      else for (const n of m.addedNodes) walk(n);
    }
  }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
