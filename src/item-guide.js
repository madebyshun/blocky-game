// Item Guide (I): everything in the game on one searchable board. What it does, where it comes from, what it
// costs, and a button that walks you there. It reads the same tables the game plays by, so it cannot go stale.
import { SHOP_CATALOG, FAB_RECIPES, WEAPON_DMG, FX_SKINS, GAME_NODES, STARTER_BLUEPRINTS, trophyCost } from './game-world.js';
import { GLITCH_TYPES } from './combat.js';
import { itemSprite } from './items.js';
import { esc } from './names.js';

const CATS = [
  { id: 'all', label: 'All' },
  { id: 'resource', label: 'Resources' },
  { id: 'gear', label: 'Weapons & armor' },
  { id: 'use', label: 'Consumables' },
  { id: 'tool', label: 'Tools' },
  { id: 'build', label: 'Plot' },
  { id: 'look', label: 'Looks' },
  { id: 'glitch', label: 'Glitches' },
];
const CAT_LABEL = Object.fromEntries(CATS.map((c) => [c.id, c.label]));
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const cost = (c) => [c.si ? `${c.si.toLocaleString()} Si` : '', c.chips ? `${c.chips.toLocaleString()} Chips` : '', c.cores ? `${c.cores} Core${c.cores > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ') || 'Free';
const node = (id) => GAME_NODES.find((n) => n.id === id);

const GLITCH_NOTE = {
  bug: 'Runs at you and bites. Comes in packs.',
  wisp: 'Floats out of reach and shoots orbs. Close the gap or shoot back.',
  golem: 'Slow and heavy. Its ground pound hits everything around it: step out when it winds up.',
  mite: 'Fast. It lights a fuse and blows up: kill it first or dash away.',
  boss: 'Waits at the end of every Rift. Always drops Cores, more on higher tiers.',
};

function buildEntries() {
  const out = [];
  const add = (e) => out.push(e);

  add({ id: 'silicon', cat: 'resource', name: 'Silicon', sprite: 'silicon', desc: 'The raw block everything is made from.',
    get: ['Mine it at the River Silicon Quarry (each swing costs Energy).', 'Every Glitch drops some.', 'Daily missions, Outbreak chests, cleared Rifts and Night Shifts pay it.'], go: 'quarry' });
  add({ id: 'chips', cat: 'resource', name: 'AI Chips', sprite: 'chips', desc: 'Refined silicon. Gear, plot buildings and upgrades all need them.',
    get: ['Refine 10 Silicon into 4 Chips at the Chip Fab.', 'Mini Chip Rigs on your plot make them every hour.', 'Glitches drop them: Wisps and Golems most.'], go: 'fab' });
  add({ id: 'energy', cat: 'resource', name: 'Energy', sprite: 'energy', desc: 'Spent on mining and on the Arc Staff.',
    get: ['Refills by itself over time.', 'A gm Espresso gives +50 at once.', 'Neon Lamps raise the cap, Tree Groves refill it faster.'] });
  add({ id: 'core', cat: 'resource', name: 'Core', sprite: 'core', desc: 'The rare one. Higher gear levels and City Trophies need Cores.',
    get: ['Elite Glitches and The Rugger always drop them; other Glitches rarely do.', 'Outbreak chests, cleared Rifts and held Night Shifts pay them.', 'Or press 120 Silicon and 40 Chips into one at the Chip Fab.'], go: 'rift' });

  for (const r of FAB_RECIPES) {
    if (r.levels) {
      const dmg = WEAPON_DMG[r.id];
      add({ id: `fab-${r.id}`, cat: 'gear', name: r.name, sprite: r.sprite, desc: r.desc, gear: r.id,
        get: ['Made and upgraded at the Chip Fab. Never for sale.'], go: 'fab',
        levels: r.levels.map((c, i) => ({ lv: i + 1, cost: c ? cost(c) : 'You start with it', stat: dmg ? `${dmg[i]} damage` : `${100 + (i + 1) * 25} max HP` })) });
    } else if (r.id === 'trophy') {
      add({ id: 'fab-trophy', cat: 'look', name: r.name, sprite: r.sprite, desc: r.desc, get: [`Made at the Chip Fab. The first costs ${cost(trophyCost(0))}.`], go: 'fab' });
    }
  }

  for (const it of SHOP_CATALOG) {
    const c = { si: it.costSilicon, chips: it.costChips };
    if (it.cat === 'consumables') {
      add({ id: it.id, cat: 'use', name: it.name, sprite: it.id, desc: it.desc, price: cost(c), si: it.costSilicon, chips: it.costChips,
        get: [it.id === 'patch-kit' ? 'Made at the Chip Fab, or in the Blueprint Shop.' : 'Made in the Blueprint Shop: open Plot Studio (P), then the shop.'], go: it.id === 'patch-kit' ? 'fab' : 'myplot' });
    } else if (it.cat === 'tools') {
      add({ id: it.id, cat: 'tool', name: it.name, sprite: it.id, desc: it.desc, price: cost(c),
        get: ['Unlocked in the Blueprint Shop: open Plot Studio (P), then the shop.'], go: 'myplot' });
    } else {
      const free = STARTER_BLUEPRINTS.includes(it.id) || (!it.costSilicon && !it.costChips);
      add({ id: it.id, cat: 'build', name: it.name, sprite: it.id, desc: it.desc, si: it.costSilicon, chips: it.costChips,
        price: `${cost({ si: it.buildSi, chips: it.buildChips })} to place`,
        get: [free ? 'The blueprint is yours from the start.' : `Unlock the blueprint in the Blueprint Shop for ${cost(c)}.`, `Place it on your plot in Plot Studio (P). Up to ${it.maxPlot} on a plot; each one upgrades to Lv.3.`], go: 'myplot' });
    }
  }

  for (const k of FX_SKINS) {
    add({ id: `skin-${k.id}`, cat: 'look', name: `${k.name} slash`, color: hex(k.color), desc: 'The colour of your slash, your bolts and your dash. Looks only: it changes no number.', skin: k.id, usd: k.usd, cores: k.cores, si: k.si, cup: k.cup,
      price: k.cup ? 'Won, not sold' : k.usd ? `$${k.usd} of $BASECITY` : cost({ si: k.si, cores: k.cores }),
      get: [k.cup ? 'Finish in the top 10 of the Rift Cup. Then pick it at the Chip Fab.' : k.usd ? 'Picked at the Chip Fab and paid for in $BASECITY from your wallet.' : 'Picked at the Chip Fab.'], go: 'fab' });
  }

  for (const [id, T] of Object.entries(GLITCH_TYPES)) {
    const [s0, s1, c0, c1, coreP] = T.loot;
    add({ id: `glitch-${id}`, cat: 'glitch', name: T.name, color: hex(T.color), desc: GLITCH_NOTE[id] || '',
      stats: [`${T.hp} HP`, `${T.dmg} damage a hit`, T.ranged ? 'Ranged' : 'Melee'],
      get: [`Drops ${s0}-${s1} Silicon and ${c0}-${c1} Chips.`, T.boss ? 'Always drops Cores.' : `Core chance ${Math.round(coreP * 100)}%. An Elite gives four times the loot and a Core every time.`],
      go: T.boss ? 'rift' : 'quarry', goNote: T.boss ? '' : 'Glitches roam around the quarry; the Rift has them in waves.' });
  }
  return out;
}

// How hard an entry is to come by, read off what it costs and where it drops. Only a frame colour: it
// changes no number in the game.
const RARITY = [
  { id: 'common', label: 'Common' }, { id: 'uncommon', label: 'Uncommon' }, { id: 'rare', label: 'Rare' },
  { id: 'epic', label: 'Epic' }, { id: 'legendary', label: 'Legendary' },
];
function rarityOf(e) {
  if (e.id === 'core' || e.id === 'fab-trophy' || e.id === 'glitch-boss') return 4;
  if (e.cat === 'gear') return 3;
  if (e.cat === 'glitch') return e.id === 'glitch-golem' ? 2 : e.id === 'glitch-wisp' ? 1 : 0;
  if (e.cat === 'look') return e.usd || e.cup ? 4 : e.cores ? 3 : e.si ? 2 : 0;
  if (e.id === 'chips') return 1;
  if (e.cat === 'tool') return 2;
  const worth = (e.si || 0) + (e.chips || 0) * 4; // a blueprint or a consumable: by what it costs
  return worth >= 600 ? 3 : worth >= 200 ? 2 : worth > 0 ? 1 : 0;
}

const icon = (e, size) => (e.color
  ? `<span class="mc-slot ig-swatch" style="width:${size}px;height:${size}px" aria-hidden="true"><i style="background:${e.color}"></i></span>`
  : itemSprite(e.sprite, size));

export function createItemGuide({ world, onGo }) {
  const entries = buildEntries();
  let cat = 'all', query = '', picked = entries[0].id;

  const wrap = document.createElement('div');
  wrap.className = 'gm-modal-wrap ig-wrap';
  wrap.hidden = true;
  wrap.innerHTML = `
    <div class="td ig" role="dialog" aria-modal="true" aria-label="Item Guide">
      <div class="td-head">
        ${itemSprite('compass-gold', 38)}
        <div class="td-title"><b>ITEM GUIDE</b><span>Everything in BaseCity: what it does and where to get it</span><em class="ig-count"></em></div>
        <div class="td-head-acts"><button type="button" class="td-x" data-ig-close>Close</button></div>
      </div>
      <input class="ig-search" type="search" placeholder="Search items, Glitches, costs..." aria-label="Search the item guide" autocomplete="off" spellcheck="false">
      <div class="ig-cats" role="tablist">${CATS.map((c) => `<button type="button" class="ig-cat" data-ig-cat="${c.id}">${c.label}</button>`).join('')}</div>
      <div class="ig-body">
        <div class="ig-list" role="listbox" aria-label="Items"></div>
        <div class="ig-detail" aria-live="polite"></div>
      </div>
    </div>`;
  document.body.appendChild(wrap);
  const listEl = wrap.querySelector('.ig-list'), detailEl = wrap.querySelector('.ig-detail'), searchEl = wrap.querySelector('.ig-search'), countEl = wrap.querySelector('.ig-count');

  for (const e of entries) {
    e.rar = RARITY[rarityOf(e)];
    e.nameText = e.name.toLowerCase();
    e.text = [e.name, e.desc, CAT_LABEL[e.cat], e.price, ...(e.get || []), ...(e.stats || []), ...(e.levels || []).map((l) => `lv.${l.lv} ${l.stat} ${l.cost}`)].join(' ').toLowerCase();
  }
  // every word has to be somewhere in the entry; a match in the name comes first
  const shown = () => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const rows = entries.filter((e) => (cat === 'all' || e.cat === cat) && words.every((w) => e.text.includes(w)));
    if (!words.length) return rows;
    const inName = (e) => (words.some((w) => e.nameText.includes(w)) ? 0 : 1);
    return rows.map((e, i) => [e, i]).sort((x, y) => inName(x[0]) - inName(y[0]) || x[1] - y[1]).map((x) => x[0]);
  };

  function yours(e) {
    const p = world.getCombatProfile?.();
    if (!p) return '';
    if (e.gear === 'armor') { const lv = Math.round((p.maxHp - 100) / 25); return lv ? `You have Lv.${lv}` : 'Not made yet'; }
    if (e.gear) { const lv = p.weapons?.[e.gear] || 0; return lv ? `You have Lv.${lv}` : 'Not made yet'; }
    if (e.id === 'silicon') return `You have ${Math.floor(p.silicon).toLocaleString()}`;
    if (e.id === 'core') return `You have ${p.cores}`;
    if (e.id === 'energy') return `You have ${Math.floor(p.energy)} / ${p.maxEnergy}`;
    if (e.id === 'patch-kit') return `You have ${p.kits}`;
    return '';
  }

  // Is it in the player's collection? null for what cannot be held (Glitches).
  function collected(e, col = world.getCollection?.(), p = world.getCombatProfile?.()) {
    if (!col || !p || e.cat === 'glitch') return null;
    if (e.cat === 'resource') return e.id === 'core' ? p.cores > 0 : true;
    if (e.gear === 'armor') return p.maxHp > 100;
    if (e.gear) return (p.weapons?.[e.gear] || 0) > 0;
    if (e.id === 'fab-trophy') return col.trophies > 0;
    if (e.skin) return col.skins.includes(e.skin);
    if (e.cat === 'use') return col.have.includes(e.id);
    return col.owned.includes(e.id);
  }

  function renderDetail() {
    const e = entries.find((x) => x.id === picked);
    if (!e) { detailEl.innerHTML = ''; return; }
    const n = e.go ? node(e.go) : null;
    const mine = yours(e), got = collected(e);
    detailEl.innerHTML = `
      <div class="ig-show rar-${e.rar.id}${got === false ? ' missing' : ''}">
        <div class="ig-show-art">${icon(e, 96)}</div>
        <span class="ig-rar">${e.rar.label}</span>
        ${got === null ? '' : `<span class="ig-got">${got ? 'Collected' : 'Not yet yours'}</span>`}
      </div>
      <div class="ig-d-head"><div><b>${esc(e.name)}</b><span>${CAT_LABEL[e.cat]}${mine ? ` · <em>${esc(mine)}</em>` : ''}</span></div></div>
      <p class="ig-d-desc">${esc(e.desc)}</p>
      ${e.stats ? `<div class="ig-tags">${e.stats.map((s) => `<span>${esc(s)}</span>`).join('')}</div>` : ''}
      ${e.price ? `<div class="ig-row"><small>COST</small><b>${esc(e.price)}</b></div>` : ''}
      ${e.levels ? `<table class="ig-levels"><thead><tr><th>Level</th><th>Gives</th><th>Cost</th></tr></thead><tbody>${e.levels.map((l) => `<tr><td>Lv.${l.lv}</td><td>${esc(l.stat)}</td><td>${esc(l.cost)}</td></tr>`).join('')}</tbody></table>` : ''}
      <div class="ig-how"><small>${e.cat === 'glitch' ? 'WHAT IT DROPS' : 'HOW TO GET IT'}</small><ul>${e.get.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>
      ${e.goNote ? `<p class="ig-note">${esc(e.goNote)}</p>` : ''}
      ${n ? `<button type="button" class="btn primary ig-go" data-ig-go="${n.id}">Show me the way · ${esc(n.full)}</button>` : ''}`;
  }

  function renderList() {
    const rows = shown();
    if (rows.length && !rows.some((e) => e.id === picked)) picked = rows[0].id;
    wrap.querySelectorAll('[data-ig-cat]').forEach((b) => { const on = b.dataset.igCat === cat; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    const col = world.getCollection?.(), p = world.getCombatProfile?.();
    const state = entries.map((e) => collected(e, col, p)).filter((v) => v !== null);
    countEl.textContent = state.length ? `Collected ${state.filter(Boolean).length} of ${state.length}` : '';
    listEl.innerHTML = rows.length
      ? rows.map((e) => {
        const got = collected(e, col, p);
        return `<button type="button" class="ig-item rar-${e.rar.id}${got === false ? ' missing' : ''}${e.id === picked ? ' on' : ''}" role="option" aria-selected="${e.id === picked}" aria-label="${esc(e.name)}, ${e.rar.label}${got === false ? ', not yet yours' : ''}" data-ig-item="${e.id}">${icon(e, 44)}<b>${esc(e.name)}</b></button>`;
      }).join('')
      : `<p class="ig-empty">Nothing matches "${esc(query)}". Try a shorter word.</p>`;
    if (rows.length) renderDetail(); else detailEl.innerHTML = '';
  }

  function close() { wrap.hidden = true; }
  function open(find = '') {
    query = find; searchEl.value = find; cat = 'all';
    wrap.hidden = false;
    renderList();
    if (!matchMedia('(pointer: coarse)').matches) searchEl.focus(); // no keyboard popping up over the list on a phone
  }

  searchEl.addEventListener('input', () => { query = searchEl.value; renderList(); });
  wrap.addEventListener('click', (ev) => {
    if (ev.target === wrap || ev.target.closest('[data-ig-close]')) { close(); return; }
    const c = ev.target.closest('[data-ig-cat]');
    if (c) { cat = c.dataset.igCat; renderList(); return; }
    const it = ev.target.closest('[data-ig-item]');
    if (it) {
      picked = it.dataset.igItem;
      listEl.querySelectorAll('.ig-item').forEach((b) => { const on = b === it; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
      renderDetail();
      if (matchMedia('(max-width: 720px)').matches) detailEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      return;
    }
    const go = ev.target.closest('[data-ig-go]');
    if (go) { close(); onGo?.(go.dataset.igGo); }
  });

  return {
    open, close,
    toggle() { if (wrap.hidden) open(); else close(); },
    get isOpen() { return !wrap.hidden; },
    get count() { return entries.length; },
  };
}
