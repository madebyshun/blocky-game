import { createPlayableCity } from './playable-city.js';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CONFIG, holdText } from './config.js';
import { createCity, updateBoards, GRID, setGpuTier, shownH } from './city.js';
import { createAgents } from './agents.js';
import { createCats } from './cats.js';
import { createGpuDistrict } from './gpu.js';
import { createDirectory } from './directory.js';
import { createCinemaRoom } from './cinemaroom.js';
import { createBuilderList } from './builderlist.js';
import { chipEconomy, teamWallets, FAB } from './chips.js';
import { createFabDecor } from './fab.js';
import { createMusic } from './music.js';
import { renderPfp, downloadPfp } from './pfp.js';
import { BuilderView } from './citizens.js';
import { createTraffic } from './vehicles.js';
import { createBaseLive } from './baselive.js';
import { createBaseLivePanel } from './baselivepanel.js';
import { createBlockyStreet } from './stocks.js';
import { createSky } from './sky.js';
import { createWeather, WEATHER, SEASONS } from './weather.js';
import { computeDistricts } from './districts.js';
import { makeBlocky, cityCrew, CitySim, PITCH, TRAIT_LABEL, hash, needFor, LANDMARKS, whaleTier, builtCount } from './sim.js';
import { fetchColony } from './data.js';
import { createAirship } from './airship.js';
import { createMetro } from './metro.js';
import { now } from './time.js';
import { addNames, who, whoHtml, esc } from './names.js';
import { createCinematic } from './cinematic.js';
import { createPlayMode } from './play.js';
import { askGameAccess } from './game-access.js';
import { watchLive } from './live.js';
import { openBlocky10, closeBlocky10 } from './tradedock.js';
import { createWorkHQ } from './workhq.js';
import { createIpoDay } from './ipoday.js';
import { createFindMe } from './findme.js';
import { createLaunchpadUI } from './launchpad-ui.js';
import { createDefiUI } from './defi-ui.js';
import { createRanksModal } from './ranks.js';
import { browserWallets, smartWallet, connect, restoreWallet, forgetWallet, rejected } from './wallet.js';
import { privyConfigured, loginWithPrivyOAuth, sendPrivyEmailCode, verifyPrivyEmailCode, shouldResumePlayAfterPrivy, consumeLastPrivyError } from './privy.js';
import { initBaseCitySelects } from './select-ui.js';
import { startI18n } from './i18n.js';

startI18n(); // Tiếng Việt / 中文 over the panels, when chosen

initBaseCitySelects();

const $ = (id) => document.getElementById(id);
const usd = (v) => `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fmt = (n) => Math.floor(n).toLocaleString('en-US');
const plural = CONFIG.citizenPlural || `${CONFIG.citizen}s`;
const HOUR = 3600000;
const size = (L) => `${2 * L + 1}×${2 * L + 1}`;
const money = (v) => (v >= 1000 ? `$${v / 1000}k` : `$${v}`);
// "$1k+ fountain, $2.5k+ tower or $5k+ skyscraper" (CONFIG.whaleTiers)
const whaleTiersText = () => (CONFIG.whaleTiers || []).map((t) => `<em>${money(t.usd)}+</em> ${t.build}`).join(', ').replace(/, ([^,]*)$/, ' or $1');
let price = CONFIG.usdPerBlocky; // USD of $BLOCKY per Blocky (the API's)
const badge = (b) => (b.kind === 'legend' ? '' : b.rarity && b.rarity.id !== 'common' && b.rarity.id !== 'uncommon' ? '' : '');
const rareText = (b) => (b.trait ? `${b.rarity.label} · ${TRAIT_LABEL[b.trait]}` : '');
function dur(ms) {
  const m = Math.max(1, Math.round(ms / 60000));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ${m % 60}m` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

function ago(ms) {
  const s = Math.max(0, (now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// ---------- static copy ----------

document.title = `${CONFIG.cityName} · ${CONFIG.tagline}`;
$('title').textContent = CONFIG.cityName;
$('tagline').textContent = CONFIG.tagline;
$('pop-label').textContent = plural;
$('leaders-title').textContent = `Top ${plural}`;
// phones: the stats panel sits right under the progress panel, however tall that gets
{
  const progress = document.querySelector('.progress'), stats = document.querySelector('.stats');
  const place = () => { stats.style.top = innerWidth <= 900 ? `${Math.round(progress.getBoundingClientRect().bottom + 8)}px` : ''; };
  if (typeof ResizeObserver === 'function') new ResizeObserver(place).observe(progress);
  addEventListener('resize', place);
}
if (CONFIG.showToken && (CONFIG.buyUrl || CONFIG.tokenAddress)) { $('buy').hidden = false; $('buy').href = '#trade-blocky'; $('buy').removeAttribute('target'); $('buy').textContent = `Buy ${CONFIG.ticker}`; $('buy').onclick = (e) => { e.preventDefault(); openBlocky10('blocky'); }; }
if (CONFIG.showToken && CONFIG.chartUrl) { $('chart').hidden = false; $('chart').href = CONFIG.chartUrl; }
{
  const bc = CONFIG.flywheel?.basecityToken || (CONFIG.showToken && CONFIG.tokenAddress);
  if (bc) {
    const ca = $('ca');
    const sym = CONFIG.flywheel?.basecityToken ? '$BASECITY' : CONFIG.ticker;
    const label = `${sym} CA ${bc.slice(0, 6)}…${bc.slice(-4)}`;
    ca.hidden = false;
    ca.textContent = label;
    ca.onclick = async () => {
      try { await navigator.clipboard.writeText(bc); ca.textContent = `Copied ${sym} CA`; } catch { ca.textContent = bc; }
      setTimeout(() => (ca.textContent = label), 1500);
    };
  }
  $('powered-blocky').hidden = !CONFIG.showToken;
  $('fees').parentElement.hidden = !CONFIG.showToken;
  const pb = $('powered-blocky-btn');
  if (pb) { if (CONFIG.showToken) pb.textContent = CONFIG.ticker; pb.onclick = () => openBlocky10('blocky'); }
}

const CAPTIONS = [
  ...(CONFIG.showToken ? [() => `Every <em>${money(price)}</em> of ${CONFIG.ticker} you buy brings <em>1 ${CONFIG.citizen}</em>`] : []),
  `At most <em>${fmt(CONFIG.supply)}</em> ${plural} live in the city`,
  `<em>1%</em> of ${plural} are Legendary: Diamond Skin or a Crown`,
  `Real Base builders build here as <em>Base Builders</em>`,
  () => `A ${whaleTiersText()} with your name on it`,
  `Every buy shows up in the <em>city log</em>`,
  `${plural} build <em>24/7</em>, even when no one is watching`,
  `Land full? More ${plural} <em>expand the land</em>`,
  () => `Hold a ${CONFIG.citizen} <em>${dayText()}</em>: it's an <em>NFT</em> you claim`,
  () => `Only <em>${fmt(supply)}</em> ${plural} NFTs, ever: first come, first claimed`,
];
let capIdx = 0;
function rotateCaption() {
  const el = $('caption');
  el.style.opacity = 0;
  setTimeout(() => { const c = CAPTIONS[capIdx++ % CAPTIONS.length]; el.innerHTML = typeof c === 'function' ? c() : c; el.style.opacity = 1; }, 400);
}
rotateCaption();
setInterval(rotateCaption, 4500);

// ---------- three.js setup ----------

const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.OrthographicCamera();
camera.position.set(40, 34, 40);
camera.zoom = innerWidth < innerHeight ? 1.5 : 1.05;
const controls = new OrbitControls(camera, canvas);
Object.assign(controls, {
  enableDamping: true, enablePan: true, screenSpacePanning: false, autoRotate: false, autoRotateSpeed: 0.3,
  minZoom: 0.6, maxZoom: 6, minPolarAngle: 0.5, maxPolarAngle: 1.48, zoomToCursor: true,
});
// drag: rotate, down to street level · wheel or pinch: zoom in on what's under the pointer, close
// enough to see a Blocky's face (maxZoom follows the city's size, set in resize) ·
// shift+drag, right-drag or two fingers: move around the city
let goHome = true;
// Auto-rotate is a preference (button or R key) and always stops in photo mode, so screenshots
// and screen recordings hold still. ?still starts without rotation, ?photo starts in photo mode.
const qs = new URLSearchParams(location.search);
const archive = import.meta.env.DEV && qs.has('archive');
document.body.classList.toggle('player-city', !archive);
// The camera holds still by default; ⟳ Rotate (or R, or ?spin) turns a slow orbit on and is remembered.
let rotatePref = qs.has('spin') && !qs.has('still');
try { const saved = localStorage.getItem('basecity:spin'); if (saved !== null && !qs.has('still') && !qs.has('spin')) rotatePref = saved === '1'; } catch { /* ignore */ }
let photo = false;
let idleTimer;
const syncRotate = () => {
  controls.autoRotate = rotatePref && !photo;
  $('rotate-btn').innerHTML = `⟳<span> ${rotatePref ? 'Rotating' : 'Rotate: off'}</span>`; // phones show the icon alone
  $('rotate-btn').classList.toggle('on', rotatePref);
};
function setRotate(on) {
  rotatePref = on;
  try { localStorage.setItem('basecity:spin', on ? '1' : '0'); } catch { /* ignore */ }
  syncRotate();
}
let baseLive = null; // Base Live (src/baselive.js): Base's own blocks, in a district west of town
function setPhoto(on) {
  photo = on;
  if (!on) baseLive?.setDash(false); // leaving the Dashboard view too
  document.body.classList.toggle('photo', on);
  syncRotate();
}
// ⟳ Rotate tours the city: every 16 s the slow orbit glides to another view (the whole city, from high up
// or near the horizon, downtown's tallest tower, the construction site, a street of houses) and turns
// at its own speed, either way.
const wideZoom = () => (innerWidth < innerHeight ? 1.5 : 1.05);
const TOUR = [
  () => ({ at: [0, 0], zoom: wideZoom(), phi: 0.95 }),
  () => { const t = city.built.reduce((best, b) => (!best || b.h > best.h ? b : best), null); return t && t.h >= 4 && { at: [t.x, t.z], y: Math.min(6, t.h * 0.3), zoom: wideZoom() * 2, phi: 1.08 }; },
  () => ({ at: [0, 0], zoom: wideZoom() * 0.95, phi: 0.55 }),
  () => { const p = sim?.next; return p?.lot && { at: [p.lot[0] * PITCH, p.lot[1] * PITCH], zoom: wideZoom() * 2.8, phi: 0.85 }; },
  () => ({ at: [0, 0], zoom: wideZoom() * 1.35, phi: 1.18 }),
  () => { const lots = city.built.filter((b) => b.h >= 2); const b = lots[Math.floor(Math.random() * lots.length)]; return b && { at: [b.x, b.z], zoom: wideZoom() * 2.4, phi: 1.0 }; },
];
const tour = { i: 0, t: 10, goal: null };
const tourSph = new THREE.Spherical(), tourOff = new THREE.Vector3();
function tourStep(dt) {
  tour.t -= dt;
  if (tour.t <= 0) {
    for (let n = 0; n < TOUR.length; n++) { tour.i = (tour.i + 1) % TOUR.length; tour.goal = TOUR[tour.i](); if (tour.goal) break; }
    tour.t = 16;
    controls.autoRotateSpeed = (0.25 + Math.random() * 0.3) * (Math.random() < 0.3 ? -1 : 1);
  }
  const g = tour.goal;
  if (!g) return;
  goHome = false;
  const k = 1 - Math.exp(-dt * 0.7), tg = controls.target;
  tourOff.copy(camera.position).sub(tg);
  tourSph.setFromVector3(tourOff);
  tourSph.phi += (g.phi - tourSph.phi) * k;
  tg.set(tg.x + (g.at[0] - tg.x) * k, tg.y + ((g.y || 0) - tg.y) * k, tg.z + (g.at[1] - tg.z) * k);
  camera.position.copy(tg).add(tourOff.setFromSpherical(tourSph));
  camera.zoom += (g.zoom - camera.zoom) * k;
  camera.updateProjectionMatrix();
}
controls.addEventListener('start', () => { controls.autoRotate = false; goHome = false; focus = null; clearTimeout(idleTimer); });
controls.addEventListener('end', () => { idleTimer = setTimeout(syncRotate, 8000); }); // the view stays where you leave it
$('rotate-btn').onclick = () => setRotate(!rotatePref);
// The livestream (/live, or ?stream): the film camera's auto shots in 16:9, a HUD made for a stream,
// a cut to every new Blocky, and the music on. For OBS (a 1920×1080 browser source) streaming 24/7.
const STREAM = location.pathname.replace(/\/+$/, '') === '/live' || new URLSearchParams(location.search).has('stream');
// music (src/music.js): on by default. Browsers only play sound after a tap or key, so it starts on the
// visitor's first one; whoever turns it off keeps it off on their next visits.
const music = createMusic({ keepPlaying: STREAM });
const syncMusic = () => { $('music-btn').innerHTML = music.on ? '<span> Music: on</span>' : '<span> Music: off</span>'; $('music-btn').classList.toggle('on', music.on); };
const GESTURES = ['pointerup', 'touchend', 'click', 'keydown']; // pointerdown isn't a gesture on phones
const firstGesture = (e) => {
  if (e.target?.closest?.('#music-btn') || e.key === 'm' || e.key === 'M') return; // those toggle it themselves
  if (!music.playing) setMusic(true);
};
async function setMusic(v) {
  GESTURES.forEach((g) => removeEventListener(g, firstGesture, true)); // any choice beats the default
  await music.set(v);
  try { localStorage.setItem('basecity:music', music.on ? '1' : '0'); } catch { /* ignore */ }
  syncMusic();
}
$('music-btn').onclick = () => setMusic(!music.on);
let musicPref = null;
try { musicPref = localStorage.getItem('basecity:music'); } catch { /* ignore */ }
if (musicPref !== '0' || STREAM) GESTURES.forEach((g) => addEventListener(g, firstGesture, true));
// ---------- the city directory: pick a building, the camera flies there (src/directory.js) ----------

const cinemaRoom = createCinemaRoom(); // inside the BaseCity Cinema
let focus = null; // where the camera is flying: { x, y, z, zoom, t }
const BEACON_MAT = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0, depthWrite: false });
const beacon = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), BEACON_MAT);
beacon.visible = false;
let beaconT = 0;
function flyTo({ lot, h: h0 = 2 }) {
  const h = shownH(h0);
  const x = lot[0] * PITCH, z = lot[1] * PITCH, y = Math.min(6, h * 0.3);
  const zoom = wideZoom() * (h > 10 ? 2.1 : h > 6 ? 2.5 : 3);
  following = false; goHome = false;
  focus = { x, y, z, zoom, t: 0 };
  if (controls.autoRotate) { tour.goal = { at: [x, z], y, zoom, phi: 0.95 }; tour.t = 20; } // Rotate stays on it a while
  if (!beacon.parent) city.root.add(beacon);
  beacon.scale.set(6.6, h + 8, 6.6); beacon.position.set(x, (h + 8) / 2, z);
  beacon.visible = true; beaconT = 0;
}
const directory = createDirectory({
  sim: () => sim,
  districts: () => districts,
  minted: () => minted,
  who: (a) => (a ? whoHtml(a, 28) : ''),
  onPick: (p) => { flyTo(p); if (p.type === 'stage' && !p.sub) setTimeout(() => cinemaRoom.show(), 1600); }, // a cinema: fly there, then go in
  note: (p) => (chips?.waiting.some((w) => w.k === p.k) ? `⏳ waiting for ${fmt(CONFIG.chips.cost[p.type])} chips` : ''),
});
const builderList = createBuilderList({
  crew: () => crew,
  here: (id) => views.has(id),
  onPick: (b) => { const v = views.get(b.id); if (v) { builderList.close(); select(v, true); } }, // the card opens and the camera follows them
});
// Find yourself (src/findme.js): paste a wallet or Basename, pick one of its Blockies, the camera finds it.
// A Blocky the view cap has off screen is drawn on demand so it can be followed at once.
const findMe = createFindMe({
  onPick: (b) => {
    const target = crew.find((x) => x.id === b.id && x.kind === 'blocky');
    if (!target || !inCity(target)) return;
    findMe.close();
    draw(target);
    const v = views.get(b.id);
    if (!v) return;
    select(v, true); // before syncViews, so the view cap keeps it
    syncViews();
  },
  getWhaleBuilding: (addr) => {
    if (!sim) return null;
    const a = addr.toLowerCase();
    for (const p of sim.standing.values()) {
      if (p.whale && p.whale.from?.toLowerCase() === a) return p;
    }
    return null;
  },
  onFlyBuilding: (p) => { findMe.close(); flyTo(p); },
  getBlockyStats: (id) => {
    const b = byId.get(id);
    return b && sim ? { blocksPlaced: sim.blocksBy(b, now()) } : null;
  },
  captureFrame: () => {
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL('image/png');
  },
});
$('dir-btn').onclick = () => { builderList.close(); findMe.close(); directory.toggle(); };
$('bld-btn').onclick = () => { directory.close(); findMe.close(); builderList.toggle(); };
$('find-btn').onclick = () => { directory.close(); builderList.close(); findMe.toggle(); };
// the directory opens right under the brand block (title, tagline, chips, its button), however tall it is
const brandEl = document.querySelector('.brand');
const placeDir = () => document.documentElement.style.setProperty('--brand-bottom', `${Math.ceil(brandEl.getBoundingClientRect().bottom)}px`);
if (typeof ResizeObserver === 'function') new ResizeObserver(placeDir).observe(brandEl);
addEventListener('resize', placeDir);
$('photo-btn').onclick = () => setPhoto(true);
$('photo-exit').onclick = () => setPhoto(false);
addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return; // Cmd/Ctrl+C, R, P: copy, reload, print, not our shortcuts
  if (play?.active) return;
  if (cine.active) { if (e.key === 'Escape' || e.key === 'f' || e.key === 'F') cine.exit(); return; }
  if (e.key === 'g' || e.key === 'G') { enterGame(selected?.b ?? null); return; }
  if (e.key === 'h' || e.key === 'H') { toggleHud(); return; }
  if (e.key === 'r' || e.key === 'R') setRotate(!rotatePref);
  if (e.key === 'm' || e.key === 'M') setMusic(!music.on);
  if (e.key === 'b' || e.key === 'B') directory.toggle();
  if (e.key === 'p' || e.key === 'P') setPhoto(!photo);
  if (e.key === 'f' || e.key === 'F') cine.enter(selected?.b.id ?? null); // F: film
  if (e.key === 'Escape') {
    if (photo) setPhoto(false);
    baseLive?.setDash(false);
  }
});
syncRotate();
if (qs.has('photo')) setPhoto(true);

const city = createCity(scene);
const traffic = createTraffic(city);
baseLive = createBaseLive(city, { camera, renderer, scene, controls, open: () => !!sim?.blOpen && city.land >= 6, log: (html) => log(html), blockiesOf: (a) => crew.filter((b) => b.from === a).length });
// Base Live: fly to the district (the Dashboard view: panels hidden, every LIVE card shown)
const goToBaseLive = (close = false) => {
  const c = baseLive.center;
  following = false; goHome = false; controls.autoRotate = false;
  const tall = innerWidth < innerHeight; // phones: a little wider, centred
  focus = { x: c.x + (close ? 4 : 0), y: close ? 2 : tall ? 3 : 5, z: c.z, zoom: wideZoom() * (close ? 4.6 : tall ? 2.2 : 3.5), t: 0 };
};
const baseLivePanel = createBaseLivePanel({ baseLive, goTo: goToBaseLive, dashboard: () => { goToBaseLive(); baseLive.setDash(true); } });
$('baselive-btn').onclick = () => { directory.close(); builderList.close(); street?.closePanel(); baseLivePanel.toggle(); };
if (CONFIG.showBaseLive && qs.has('baselive') && !qs.has('play')) setTimeout(() => { goToBaseLive(); baseLive.setDash(true); }, 2500); // ?baselive: straight into the Dashboard view
// Blocky Street: Coinbase's stocks on Base, a tower each, built by their transfers (src/stocks.js)
const street = createBlockyStreet(city, { baseLive, open: () => !!sim?.stOpen && city.land >= 6, log: (html) => log(html), goTo: (c) => { following = false; goHome = false; controls.autoRotate = false; focus = { x: c.x, y: 3, z: c.z, zoom: wideZoom() * 4.2, t: 0 }; } });
const workHQ = archive ? createWorkHQ(city, { log: (html) => log(html), from: () => street.center, crew: () => crew, onOpenTasks: (tab) => play.openTasks(tab) }) : { open() {}, close() {}, update() {} };
const launchpadUI = createLaunchpadUI({
  onLaunched: ({ name, symbol, quote }) => {
    const tower = city.addLaunchedTower({ name, symbol });
    weather.celebrate();
    log(`<b>$${esc(symbol)}</b> (${esc(name)}) launched via Quadra v3 (${esc(quote || 'ETH')})`, now());
    toast('TOKEN LAUNCHED', `$${symbol}`, `${name} · new tower built in BaseCity`);
    flyTo({ lot: tower.lot, h: tower.h });
  },
  onFlyTo: () => flyTo({ lot: [-1, 3], h: 14 }),
});
const defiUI = createDefiUI({
  onAction: ({ building, mode, symbol, amount, to }) => {
    const lot = building === 'morpho' ? [1, 3] : [-2, 3];
    const color = building === 'morpho' ? 0x2470ff : 0x2ee87a;
    city.txPulse(lot[0] * PITCH, lot[1] * PITCH, color);
    weather.celebrate();
    if (building === 'morpho') {
      const verb = mode === 'withdraw' ? 'withdrew' : 'deposited';
      log(`Morpho Vault: ${verb} <b>${esc(amount)} USDC</b> on Base`, now());
      toast('MORPHO VAULT', `${amount} USDC`, `${mode === 'withdraw' ? 'Withdrawn from' : 'Deposited into'} Steakhouse USDC Vault`);
    } else {
      log(`USDC Bank: sent <b>${esc(amount)} ${esc(symbol)}</b> to ${esc(to)}`, now());
      toast('USDC BANK', `${amount} ${symbol}`, `Sent to ${to} on Base`);
    }
  },
  onFlyTo: (tab) => flyTo({ lot: tab === 'morpho' ? [1, 3] : [-2, 3], h: 10 }),
});
const goToStreet = () => {
  baseLive.setDash(false);
  const c = street.center;
  following = false; goHome = false; controls.autoRotate = false;
  focus = { x: c.x, y: 4, z: c.z, zoom: wideZoom() * (innerWidth < innerHeight ? 2.4 : 3.6), t: 0 };
};
$('street-btn').onclick = () => { directory.close(); builderList.close(); baseLivePanel.close(); goToStreet(); street.togglePanel(); };
if (qs.has('street')) setTimeout(goToStreet, 2500);

// Blocky Agents (api/agent.js): which citizens have their agent on, so their card can say what it does
async function loadAgents() {
  try {
    const r = await fetch('/api/agent?all');
    if (!r.ok) return;
    const j = await r.json();
    AGENTS.clear();
    for (const [id, a] of Object.entries(j.agents || {})) AGENTS.set(Number(id), a);
    if (selected) renderCard();
  } catch { /* no agents today */ }
}
if (archive) { loadAgents(); setInterval(loadAgents, 5 * 60000); }

// IPO Day (src/ipoday.js): the stocks Coinbase just listed, and the crane Blocky Street put up for each
const ipo = createIpoDay({ feed: '/api', log: (html) => log(html) });
const ipoBtn = $('ipo-btn');
ipo.load().then(() => { ipoBtn.hidden = !ipo.live.length; if (ipo.live.length) ipoBtn.title = `IPO Day: ${ipo.live.map((s) => s.ticker).join(', ')} just listed on Base`; });
setInterval(() => ipo.load().then(() => { ipoBtn.hidden = !ipo.live.length; }), 10 * 60000);
ipoBtn.onclick = () => { directory.close(); builderList.close(); baseLivePanel.close(); street.closePanel(); ipo.toggle(); };
// the city menu (index.html #citynav), tabs along the top: City / Stocks / Live / Blocky 10 (src/tradedock.js)
{
  const nav = $('citynav');
  if (!CONFIG.showBaseLive) nav.querySelector('[data-go="live"]')?.remove();
  const mark = (k) => nav.querySelectorAll('.cn-item[data-go]').forEach((b) => b.classList.toggle('on', b.dataset.go === k));
  nav.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('.cn-mode');
    if (modeBtn) {
      if (modeBtn.dataset.mode === 'play') { play.enter(); }
      else { play.exit(); }
      return;
    }
    const b = e.target.closest('.cn-item');
    if (!b) return;
    if (b.dataset.go === 'b10') { workHQ.close(); defiUI.close(); launchpadUI.close(); openBlocky10(); return; }
    if (b.dataset.go === 'hq') { closeBlocky10(); defiUI.close(); launchpadUI.close(); workHQ.open(); return; }
    if (b.dataset.go === 'defi') { workHQ.close(); closeBlocky10(); launchpadUI.close(); ranksModal.close(); defiUI.open('usdc'); return; }
    if (b.dataset.go === 'launch') { workHQ.close(); closeBlocky10(); defiUI.close(); ranksModal.close(); launchpadUI.open(); return; }
    if (b.dataset.go === 'ranks') { workHQ.close(); closeBlocky10(); defiUI.close(); launchpadUI.close(); ranksModal.open(); return; }
    closeBlocky10(); workHQ.close(); defiUI.close(); launchpadUI.close(); ranksModal.close();
    if (b.dataset.go === 'city') { directory.close(); builderList.close(); baseLivePanel.close(); baseLive?.setDash(false); street?.closePanel(); street?.closeCard(); following = false; goHome = true; controls.autoRotate = false; focus = { x: 0, y: 0, z: 0, zoom: wideZoom(), t: 0 }; mark('city'); }
    if (b.dataset.go === 'stocks') { baseLive?.setDash(false); $('street-btn').click(); mark('stocks'); }
    if (b.dataset.go === 'live') { $('baselive-btn').click(); mark('live'); }
  });
  if (qs.has('b10')) setTimeout(() => openBlocky10(qs.get('b10') || 'trade'), 1200); // ?b10=blocky|trade|basket
  if (qs.has('hq')) setTimeout(() => workHQ.open(qs.get('hq') || 'overview'), 1200); // ?hq=worker|overview
  if (qs.has('launch')) setTimeout(() => launchpadUI.open(qs.get('launch') === 'market' ? 'market' : 'launch'), 1200); // ?launch=launch|market
} // ?street: straight to Blocky Street

// Top-bar City Wallet button & modal (connect once on Base to enter BaseCity, Play, Tasks & Stock Baskets)
{
  const wBtn = $('city-wallet-btn');
  let cityAddr = null;
  let cityWalletName = '';
  const wWrap = document.createElement('div');
  wWrap.className = 'td-wrap';
  wWrap.style.zIndex = 95; // above the game's windows: the task board opens it
  wWrap.hidden = true;
  wWrap.innerHTML = `
    <div class="td cw-modal" role="dialog" aria-modal="true" aria-label="Connect Base Wallet">
      <div class="td-head">
        <div class="td-title"><b>BASE WALLET</b><span>Post tasks and get paid on Base</span></div>
        <button type="button" class="td-x" id="cw-close">Close</button>
      </div>
      <div id="cw-body" style="margin-top:12px"></div>
    </div>`;
  document.body.appendChild(wWrap);

  const syncBtn = () => {
    if (!wBtn) return;
    wBtn.classList.toggle('connected', Boolean(cityAddr));
    wBtn.querySelector('span').textContent = cityAddr ? `${cityAddr.slice(0, 6)}…${cityAddr.slice(-4)}` : 'Connect Wallet';
  };

  const renderWalletModal = (showSwitch = false) => {
    const body = wWrap.querySelector('#cw-body');
    if (cityAddr && !showSwitch) {
      const owned = crew.filter((b) => b.kind === 'blocky' && !Number.isFinite(b.leftAt) && b.from?.toLowerCase() === cityAddr.toLowerCase()).length;
      body.innerHTML = `
        <div class="cw-info">
          <div><span>Wallet</span><b>${esc(cityAddr.slice(0, 6))}…${esc(cityAddr.slice(-4))}</b></div>
          <div><span>Network</span><b>Base Mainnet</b></div>
          ${CONFIG.showToken ? `<div><span>Your Blockies</span><b>${owned}</b></div>` : ''}
        </div>
        <div class="td-actions" style="margin-top:12px">
          <button type="button" class="btn td-go" id="cw-enter-play">${play?.active ? 'Back to the game' : 'Enter City (Play)'}</button>
          <button type="button" class="btn td-copy" id="cw-copy">Copy</button>
          <button type="button" class="btn td-copy" id="cw-switch">Switch</button>
          <button type="button" class="btn td-copy" id="cw-disc">Disconnect</button>
        </div>`;
      body.querySelector('#cw-enter-play').onclick = () => { wWrap.hidden = true; if (!play.active) play.enter(); };
      body.querySelector('#cw-copy').onclick = async (e) => {
        const btn = e.currentTarget;
        try { await navigator.clipboard.writeText(cityAddr); btn.textContent = 'Copied'; } catch { btn.textContent = 'Failed'; }
        toast('ADDRESS COPIED', `${cityAddr.slice(0, 6)}…${cityAddr.slice(-4)}`, 'Base Mainnet wallet address');
        setTimeout(() => { if (btn.isConnected) btn.textContent = 'Copy'; }, 1500);
      };
      body.querySelector('#cw-switch').onclick = () => renderWalletModal(true);
      body.querySelector('#cw-disc').onclick = () => {
        forgetWallet(); cityAddr = null; cityWalletName = ''; syncBtn();
        window.dispatchEvent(new CustomEvent('basecity:wallet-changed', { detail: { address: null } }));
        renderWalletModal(true);
      };
      return;
    }
    const list = browserWallets();
    body.innerHTML = `
      <div class="wcard">
        <div class="wcard-email">
          <input id="cw-email-in" type="email" placeholder="Continue with Gmail or Email..." />
          <button type="button" class="wcard-email-btn" id="cw-email-send">Continue</button>
        </div>
        <div class="wcard-email" id="cw-otp-row" hidden>
          <input id="cw-otp-in" type="text" inputmode="numeric" maxlength="6" placeholder="Enter 6-digit code from inbox" />
          <button type="button" class="wcard-email-btn" id="cw-otp-verify">Verify</button>
        </div>
        <div class="wcard-socials">
          <button type="button" class="wcard-sbtn" data-cw-privy="google"><i class="wcard-mono">G</i><span>Google</span></button>
          <button type="button" class="wcard-sbtn" data-cw-privy="twitter"><i class="wcard-mono">X</i><span>X (Twitter)</span></button>
        </div>
        <div class="wcard-div">or connect wallet</div>
        <div class="wcard-wlist">
          <button type="button" class="wcard-wrow smart" data-cws="1"><span>Base / Coinbase Smart Wallet</span><span class="wcard-tag">Passkey</span></button>
          ${list.map((w, i) => `<button type="button" class="wcard-wrow" data-cwi="${i}"><span>${esc(w.name)}</span><span class="wcard-tag">Detected</span></button>`).join('')}
        </div>
        <div id="cw-msg" class="lp-msg" hidden></div>
        <div class="wcard-foot">Instant Base wallet via Privy · Self-custody</div>
      </div>`;
    const msg = body.querySelector('#cw-msg');
    const showMsg = (text, err = false) => { msg.hidden = false; msg.className = err ? 'lp-msg err' : 'lp-msg'; msg.textContent = text; };
    const onConnected = (addr, name, provider) => {
      cityAddr = addr;
      cityWalletName = name;
      syncBtn();
      window.dispatchEvent(new CustomEvent('basecity:wallet-changed', { detail: { address: addr, name, provider } }));
      toast('WALLET CONNECTED', `${addr.slice(0, 6)}…${addr.slice(-4)}`, `${name} · Base Mainnet`);
      if (play?.active) wWrap.hidden = true; else renderWalletModal(false);
    };
    body.querySelectorAll('[data-cw-privy]').forEach((b) => {
      b.onclick = async () => {
        if (!privyConfigured()) { showMsg('Add VITE_PRIVY_APP_ID to .env and restart Vite to enable social login.', true); return; }
        try { showMsg('Redirecting to Privy...'); await loginWithPrivyOAuth(b.dataset.cwPrivy, { returnToPlay: false }); } catch (err) { showMsg(err.message || 'Privy login failed', true); }
      };
    });
    body.querySelector('#cw-email-send')?.addEventListener('click', async () => {
      const email = body.querySelector('#cw-email-in')?.value || '';
      if (!privyConfigured()) { showMsg('Add VITE_PRIVY_APP_ID to .env and restart Vite to enable email login.', true); return; }
      try {
        showMsg('Sending 6-digit code...');
        await sendPrivyEmailCode(email);
        const row = body.querySelector('#cw-otp-row');
        if (row) { row.hidden = false; row.querySelector('input')?.focus(); }
        showMsg('Code sent! Check your Gmail/Email inbox.');
      } catch (err) { showMsg(err.message || 'Could not send code', true); }
    });
    body.querySelector('#cw-otp-verify')?.addEventListener('click', async () => {
      const email = body.querySelector('#cw-email-in')?.value || '';
      const otp = body.querySelector('#cw-otp-in')?.value || '';
      try {
        showMsg('Verifying code & creating Base wallet...');
        const res = await verifyPrivyEmailCode(email, otp);
        if (res?.address) onConnected(res.address, res.name || 'Privy', res.provider);
      } catch (err) { showMsg(err.message || 'Invalid code', true); }
    });
    body.querySelectorAll('[data-cwi]').forEach((b) => {
      b.onclick = async () => {
        const w = list[Number(b.dataset.cwi)];
        if (!w) return;
        try {
          const addr = await connect(w.provider, w);
          onConnected(addr, w.name, w.provider);
        } catch (err) {
          if (!rejected(err)) { msg.hidden = false; msg.className = 'lp-msg err'; msg.textContent = err.message || 'Connection failed'; }
        }
      };
    });
    body.querySelector('[data-cws]')?.addEventListener('click', async () => {
      try {
        const p = await smartWallet(CONFIG.cityName || 'BaseCity', `${location.origin}/favicon.svg`);
        const addr = await connect(p, { name: 'Smart Wallet' });
        onConnected(addr, 'Smart Wallet', p);
      } catch (err) {
        if (!rejected(err)) { msg.hidden = false; msg.className = 'lp-msg err'; msg.textContent = err.message || 'Connection failed'; }
      }
    });
  };

  if (wBtn) {
    wBtn.onclick = () => { wWrap.hidden = false; renderWalletModal(false); };
  }
  wWrap.querySelector('#cw-close').onclick = () => { wWrap.hidden = true; };
  wWrap.addEventListener('click', (e) => { if (e.target === wWrap) wWrap.hidden = true; });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !wWrap.hidden) { e.preventDefault(); wWrap.hidden = true; } });
  restoreWallet().then((saved) => {
    if (saved?.address) { cityAddr = saved.address; cityWalletName = saved.name || 'Wallet'; syncBtn(); }
    else {
      const perr = consumeLastPrivyError();
      if (perr) toast('PRIVY LOGIN ERROR', 'Auth failed', perr.slice(0, 90));
    }
  });
  window.addEventListener('basecity:wallet-changed', (e) => {
    cityAddr = e.detail?.address || null;
    cityWalletName = e.detail?.name || '';
    syncBtn();
  });
}
const metro = createMetro(city);
const agents = createAgents(city);
const cats = createCats(city);
const gpu = createGpuDistrict(city); // the Power Plant's guest, once it stands
const fabDecor = createFabDecor(city); // the Chip Fab's dredge, pipe and silicon crates
// the NFT market for the news ticker: OpenSea's floor and best offer (api/claim.js), every 5 minutes
let nftMarket = null;
const loadMarket = () => fetch('/api/claim', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.market) nftMarket = j.market; }).catch(() => {});
if (archive) { loadMarket(); setInterval(loadMarket, 5 * 60e3); }
// the citizens' vote for the news ticker (api/vote.js), every 5 minutes
let cityVote = null;
const loadVote = () => fetch('/api/vote', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j?.round) cityVote = j; }).catch(() => {});
if (archive) { loadVote(); setInterval(loadVote, 5 * 60e3); }
const sky = createSky(city, camera);
const weather = createWeather(city);
{
  const order = ['auto', 'spring', 'summer', 'autumn', 'winter'];
  const btn = $('season-btn');
  if (btn) {
    btn.onclick = () => {
      const cur = weather.season || 'auto';
      const next = order[(order.indexOf(cur) + 1) % order.length];
      weather.setSeason(next);
      const s = SEASONS[next] || SEASONS.auto;
      btn.innerHTML = `${s.icon}<span> Season: ${s.label}</span>`;
      btn.classList.toggle('on', next !== 'auto');
    };
  }
}
let market = null;
const airship = createAirship();
airship.visible = false;
city.root.add(airship);

function resize() {
  if (play?.active) return play.resize();
  if (cine.active) return cine.resize();
  const w = innerWidth, h = innerHeight, aspect = w / h;
  const H = Math.max(2, city.land) * PITCH + 4; // isometric square of half-width H: ~2.9H wide, ~1.9H tall
  const s = Math.max(H * 1.9, (H * 2.9) / aspect, 30) * 1.05;
  const lift = aspect < 0.8 ? s * 0.12 : 0; // phones: the HUD covers the top, so show the city a little lower
  Object.assign(camera, { left: (-s * aspect) / 2, right: (s * aspect) / 2, top: s / 2 + lift, bottom: -s / 2 + lift, near: -400, far: 400 });
  controls.maxZoom = Math.max(6, s / 6); // closest: about 6 blocks top to bottom, however big the city gets
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
addEventListener('resize', resize);

// ---------- colony state ----------

let sim = null;
let cityStart = 0;
const crew = []; // every builder in arrival order: the founder, the Base Builders, then Blocky #1, #2, ...
const byId = new Map();
const views = new Map(); // id -> BuilderView; only some builders are drawn, every one of them builds
const AGENTS = new Map(); // Blocky id -> agent state (src/blockyagent.js), for the builder card
const OG = 10; // the first Blockies stay in view for good
let minted = 0; // Blockies in the city now
let known = 0; // Blockies the API has told us about (some may still be on the airship)
let knownGone = 0; // departures the API has told us about
let supply = CONFIG.supply;
let citizenDays = CONFIG.citizenDays; // after opening, a Blocky's newcomer days (the API's): then a citizen, an NFT
let unlockUsd = CONFIG.unlockUsd; // total bought that opens trading
let openedAt = null; // when it did (ms)
const dayText = () => holdText(citizenDays);
let whales = [];
let bought = 0; // USD bought (or fees earned in fee mode)
const loggedBuys = new Set();
const arrivalQueue = [];
let selected = null;
let following = false;

function join(b) { crew.push(b); byId.set(b.id, b); }
function draw(b, arriving = false) {
  if (!views.has(b.id)) views.set(b.id, new BuilderView(b, city, { arriving }));
  return views.get(b.id);
}
const inCity = (b) => !Number.isFinite(b.leftAt);
const countMinted = () => crew.reduce((n, b) => n + (b.kind === 'blocky' && inCity(b) ? 1 : 0), 0);
function undraw(id) {
  const v = views.get(id);
  if (!v) return;
  if (selected === v) select(null);
  city.root.remove(v.group);
  views.delete(id);
}
// How many builders walk the streets grows with the city, so a small town never gets packed; the
// rest build off screen (the HUD, the leaderboard and every card still count them).
const viewCap = () => Math.round(Math.min(110, Math.max(36, 24 + city.built.length * 0.6)));
// In a small town the Base Builders work in shifts: who is in town changes every 15 minutes, the same
// for every visitor. Once the town is big enough, all of them are.
const SHIFT_MS = 15 * 60000;
let shift = { key: '', ids: new Set() };
function onShift(cap) {
  const t = now(), slot = Math.floor(t / SHIFT_MS), quota = Math.max(6, Math.round(cap * 0.25));
  const team = crew.filter((b) => b.kind === 'legend' && b.arrivedAt <= t);
  const key = `${slot}|${quota}|${team.length}`;
  if (shift.key !== key) {
    const pick = team.length <= quota ? team : team.slice().sort((a, b) => hash(a.id, slot, 9) - hash(b.id, slot, 9)).slice(0, quota);
    shift = { key, ids: new Set(pick.map((b) => b.id)) };
  }
  return shift.ids;
}
// Draw: the founder, the Base Builders on shift, the first OG Blockies, every Legendary, the one you
// follow, then the newest arrivals up to the cap.
function syncViews() {
  if (!sim) return;
  const t = now(), cap = viewCap(), legends = onShift(cap), want = new Set();
  for (const b of crew) {
    if (b.arrivedAt > t || !inCity(b)) continue;
    if (b.kind === 'founder' || legends.has(b.id) || (b.kind === 'blocky' && (b.id <= OG || b.rarity?.id === 'legendary'))) want.add(b.id);
  }
  for (let i = crew.length - 1; i >= 0 && want.size < cap; i--) {
    const b = crew[i];
    if (b.kind === 'blocky' && inCity(b) && b.arrivedAt <= t) want.add(b.id);
  }
  if (selected) want.add(selected.b.id);
  city.drawn = want.size; // before drawing: new builders decide whether it's their turn on the site
  for (const id of [...views.keys()]) if (!want.has(id)) undraw(id);
  for (const id of want) if (!views.has(id)) draw(byId.get(id));
}

// community goals: landmarks (Base projects' HQs included) and the metro, unlocked by the Blocky count
const GOALS = [...LANDMARKS, ...(CONFIG.metro ? [CONFIG.metro] : [])].filter((l) => l.at > 0).sort((a, b) => a.at - b.at);
// (one that is built already stays built when Blockies leave and the count drops below it again)
const nextGoal = () => GOALS.find((l) => l.at > minted && !(l.id ? sim?.builtLandmarks.has(l.id) : sim?.metroBuilt));
function nextUnlockText() {
  const next = nextGoal();
  $('goal-name').textContent = next ? next.label : 'Every landmark unlocked';
  $('goal-count').textContent = next ? `${fmt(minted)}/${fmt(next.at)}` : '';
  $('bar-fill').style.width = `${next ? (minted / next.at) * 100 : 100}%`;
  const left = Math.max(0, supply - minted);
  const grow = needFor(sim.land + 1);
  $('next-unlock').innerHTML = `Land ${size(sim.land)}${grow <= supply ? ` (${size(sim.land + 1)} at ${fmt(grow)})` : ''} · ${left ? `<b>${fmt(left)}</b> of ${fmt(supply)} ${plural} left` : `all ${fmt(supply)} ${plural} are here`} · <b>${money(price)}</b> per ${CONFIG.citizen}`;
}

function applyState(s, first) {
  if (!s) return;
  const buys = s.mode !== 'fees';
  const labels = { demo: 'Demo mode: simulated buys', override: 'Test mode: fixed number', prelaunch: 'No fees yet: the founder builds alone' };
  const check = $('check-live');
  check.textContent = labels[s.source] || (buys ? 'Buys tracked onchain, live' : 'Creator fees tracked onchain, live');
  check.classList.toggle('demo', s.source in labels);
  $('fees-label').textContent = buys ? 'Bought' : 'Fees earned';

  const named = addNames(s.names); // Basenames of the wallets in this answer
  if (!first && s.boughtUsd - bought > 0.0001) city.feePulse();
  bought = Math.max(bought, s.boughtUsd);
  if (typeof s.price === 'number') price = s.price;
  supply = s.supply || supply;
  if (typeof s.citizenDays === 'number') citizenDays = s.citizenDays;
  if (typeof s.unlockUsd === 'number') unlockUsd = s.unlockUsd;
  openedAt = s.openedAt ?? null;
  if (s.market) { market = s.market; weather.setMarket(market); }
  updateBoards({ market, population: Math.max(minted, s.minted || 0) });
  let rung = 0; // buys in this answer that rang a bell (src/music.js)
  for (const b of [...(s.recentBuys || [])].reverse()) {
    const key = `${b.at}|${b.from}|${b.usd}|${b.kind}`;
    if (loggedBuys.has(key)) continue;
    loggedBuys.add(key);
    if (first) continue;
    const target = city.built.length ? city.built[Math.floor(Math.random() * city.built.length)] : null;
    city.txPulse(target ? target.x : 0, target ? target.z : 0, b.kind === 'sell' ? 0xff4d6d : b.usd >= CONFIG.whaleUsd ? 0xffd23f : 0x0052ff);
    if (b.kind === 'sell') {
      log(`${whoHtml(b.from)} sold ${usd(b.usd)}${b.left ? ` → ${b.left} ${b.left > 1 ? plural : CONFIG.citizen} left the city` : ''}`, b.at);
      continue;
    }
    const what = b.blockies ? ` → +${b.blockies} ${b.blockies > 1 ? plural : CONFIG.citizen}` : minted >= supply ? ' → waiting for a place in the city' : ' → adds up to the next one';
    log(`${whoHtml(b.from)} bought ${usd(b.usd)}${what}`, b.at);
    if (rung < 8) music.chime({ blockies: b.blockies || 0, whale: b.usd >= CONFIG.whaleUsd, order: rung++ }); // every buy is a note
    if (b.usd >= CONFIG.whaleUsd) {
      weather.celebrate(); setTimeout(() => weather.celebrate(), 900); setTimeout(() => weather.celebrate(), 1800);
      news.unshift(`<b>WHALE ALERT:</b> ${whoHtml(b.from)} just bought ${usd(b.usd)}: ${b.blockies} ${plural} are flying in and the city starts a ${whaleTier(b.usd).label} in their name!`);
    } else if (b.blockies >= 10) {
      weather.celebrate();
      news.unshift(`<b>BIG BUY:</b> ${whoHtml(b.from)} just bought ${usd(b.usd)}, bringing ${b.blockies} ${plural}. Fireworks over the Statue of Blockerty!`);
    }
  }

  // the API sends only what came after `known` and `knownGone` (a stale answer may resend everything)
  const fresh = (s.since ?? 0) === known ? s.blockies : s.blockies.slice(Math.max(0, known - (s.since ?? 0)));
  const gone = (s.dsince ?? 0) === knownGone ? s.departures : s.departures.slice(Math.max(0, knownGone - (s.dsince ?? 0)));
  const whalesChanged = (s.whales?.length || 0) !== whales.length || (named && whales.some((w) => w.name !== who(w.from, 28))); // a late Basename re-signs a fountain
  if (whalesChanged) whales = (s.whales || []).map((w) => ({ ...w, name: who(w.from, 28) }));
  const blocky = (n, [from, at, left, seed]) => {
    const b = makeBlocky(n, Math.max(cityStart, at ?? now()), from, seed);
    if (left != null) b.leftAt = Math.max(b.arrivedAt, left);
    return b;
  };
  if (first) {
    cityStart = s.cityStart ?? (CONFIG.cityStart ? Date.parse(CONFIG.cityStart) : now());
    sim = new CitySim(cityStart);
    for (const b of cityCrew(cityStart)) join(b);
    fresh.forEach((e, i) => join(blocky(i + 1, e)));
    known = fresh.length;
    knownGone = s.departed ?? 0; // already folded into each Blocky's leftAt
    minted = countMinted();
    sim.setCrew(crew, whales); // drawn once the city is laid out (syncViews after the first stepCity)
  } else {
    let changed = whalesChanged;
    fresh.forEach((e, i) => {
      const n = known + i + 1;
      if (e[2] != null) { join(blocky(n, e)); changed = true; } // came and went between two polls
      else arrivalQueue.push({ n, from: e[0], at: e[1] ?? now(), seed: e[3] });
    });
    known += fresh.length;
    // Blockies whose wallets sold leave the city; their places go to the next wallets in line
    const leaving = [];
    for (const [n, at] of gone) {
      const b = byId.get(n);
      if (b) { if (inCity(b)) { b.leftAt = Math.max(b.arrivedAt, at); undraw(n); leaving.push(b); } continue; }
      const q = arrivalQueue.findIndex((x) => x.n === n);
      if (q >= 0) { const [x] = arrivalQueue.splice(q, 1); join(blocky(n, [x.from, x.at, at, x.seed])); }
    }
    knownGone += gone.length;
    if (leaving.length) {
      changed = true;
      const nums = leaving.length > 1 ? `${leaving.length} ${plural}` : leaving[0].name;
      log(`${nums} left the city: ${leaving.length > 1 ? 'their wallets' : 'its wallet'} sold${CONFIG.showToken ? ` ${CONFIG.ticker}` : ''}`, now(), leaving[0].id);
      news.unshift(`<b>MOVING OUT:</b> ${nums} left ${CONFIG.cityName} after ${leaving.length > 1 ? 'their wallets' : 'its wallet'} sold${CONFIG.showToken ? ` ${CONFIG.ticker}` : ''}. Their places go to the next buyers`);
    }
    if (changed) { minted = countMinted(); sim.setCrew(crew, whales); syncViews(); }
  }
  nextUnlockText();
  renderHud();
}

// ---------- airship arrivals: big buys come in batches ----------

const PAD = new THREE.Vector3(city.helipad[0], 1.6, city.helipad[1]);
const FROM = new THREE.Vector3(70, 24, 46);
let flight = null;

function land(batch) {
  const arrived = batch.map(({ n, from, at, seed }) => { const b = makeBlocky(n, Math.max(cityStart, at), from, seed); join(b); draw(b, true); return b; });
  minted = countMinted();
  sim.setCrew(crew, whales);
  syncViews();
  const rares = arrived.filter((b) => b.rarity && b.rarity.id !== 'common');
  const best = rares.sort((a, b) => a.rarity.chance - b.rarity.chance)[0];
  const first = arrived[0], last = arrived[arrived.length - 1];
  const nums = arrived.length > 1 ? `#${first.id}–#${last.id}` : `#${first.id}`;
  if (arrived.length === 1) {
    toast(best ? `${best.rarity.label.toUpperCase()} ${CONFIG.citizen.toUpperCase()}!` : `NEW ${CONFIG.citizen.toUpperCase()} JOINED`, first.name, `${best ? `${TRAIT_LABEL[best.trait]} · ` : ''}${first.role.label}${first.from ? ` · brought by ${whoHtml(first.from)}` : ''}`);
  } else {
    toast(`+${arrived.length} ${plural.toUpperCase()} ARRIVED`, `${CONFIG.citizen} ${nums}`, best ? `incl. ${best.rarity.label} ${TRAIT_LABEL[best.trait]} (${best.name})` : first.from ? `brought by ${whoHtml(first.from)}` : '');
  }
  if (STREAM) featureArrival((best || first).id);
  if (best && best.rarity.id !== 'uncommon') {
    weather.celebrate();
    news.unshift(`<b>RARE ${CONFIG.citizen.toUpperCase()}:</b> ${best.name} arrived with ${TRAIT_LABEL[best.trait]} (${best.rarity.label}, ${+(best.rarity.chance * 100).toFixed(1)}% chance)`);
  }
  const owners = [...new Set(arrived.map((b) => b.from))];
  log(`${arrived.length > 1 ? `${plural} ${nums} joined` : `${first.name} joined`}${owners.length === 1 && owners[0] ? `, brought by ${whoHtml(owners[0])}` : ''}`, now(), first.id);
  stepCity(true);
  nextUnlockText();
  renderHud();
}

function updateAirship(dt) {
  if (!flight && arrivalQueue.length) {
    const take = Math.max(1, Math.min(12, Math.ceil(arrivalQueue.length / 6)));
    flight = { batch: arrivalQueue.splice(0, take), t: 0, phase: 'in' };
    airship.visible = true;
  }
  if (!flight) return;
  const rush = arrivalQueue.length > 2 ? 3 : 1;
  flight.t += (dt / 3.5) * rush;
  airship.userData.prop.rotation.x += dt * 25;
  if (flight.phase === 'in') {
    const t = Math.min(1, flight.t), k = 1 - Math.pow(1 - t, 3);
    airship.position.copy(FROM).lerp(PAD, k);
    airship.rotation.y = Math.atan2(FROM.z - PAD.z, PAD.x - FROM.x);
    if (t >= 1) { flight.phase = 'dock'; flight.t = 0; land(flight.batch); }
  } else if (flight.phase === 'dock') {
    airship.position.copy(PAD);
    if (flight.t > 0.5) { flight.phase = 'out'; flight.t = 0; }
  } else {
    const t = Math.min(1, flight.t);
    airship.position.set(PAD.x - t * t * 60, PAD.y + t * t * 20, PAD.z + t * t * 36);
    airship.rotation.y = Math.atan2(-36, -60);
    if (t >= 1) { airship.visible = false; flight = null; }
  }
}

// ---------- HUD ----------

let toastTimer;
function toast(eyebrow, big, sub = '') {
  const el = $('toast');
  el.innerHTML = `<div class="eyebrow">${eyebrow}</div><div class="big">${big}</div>${sub ? `<div class="label">${sub}</div>` : ''}`;
  el.hidden = false;
  el.style.animation = 'none';
  void el.offsetWidth;
  el.style.animation = '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), STREAM ? 7000 : 3200);
}

const news = []; // freshest first; read by the ticker
function log(html, when = now(), id) {
  news.unshift(`<b>BREAKING:</b> ${html.replace(/^\S+\s/, '')}`);
  news.length = Math.min(news.length, 6);
  const li = document.createElement('li');
  if (id) li.dataset.id = id;
  li.innerHTML = `<span>${html}</span><b class="muted" data-at="${when}">${ago(when)}</b>`;
  const ul = $('feed');
  ul.prepend(li);
  while (ul.children.length > 7) ul.lastChild.remove();
}

const logLine = (p) => (p.kind === 'expand' ? `Land expanded to ${size(p.level)}`
  : p.kind === 'landmark' ? `${p.name} built`
  : p.kind === 'wonder' ? `${p.build === 'fountain' ? '' : ''} ${p.whale.tier || 'Whale Fountain'} built for ${whoHtml(p.whale.from) || 'a whale'}${p.takesOver ? `, taking over ${p.takesOver}` : ''}`
  : p.kind === 'metro' ? `${p.name} opened`
  : p.restores ? `${p.name} rebuilt on the ruins of ${p.rebuilds}`
  : p.rebuilds ? `${p.name} completed, replacing ${p.rebuilds}`
  : `${p.name} completed`);
// what departures did to the city (CitySim.depart)
const eventLine = (e) => (e.kind === 'stocks'
  ? `Blocky Street opened next to Base Live: Coinbase's stocks on Base, built block by block${e.gone.length ? `, where ${e.gone.map((p) => p.name).join(' and ')} stood` : ''}`
  : e.kind === 'baselive'
  ? `Base Live opened on the west side: Base, block by block${e.gone.length ? `, where ${e.gone.map((p) => p.name).join(' and ')} stood` : ''}`
  : e.kind === 'unnamed'
  ? `${e.p.name} went dark: ${whoHtml(e.p.whale.from)} sold. FOR SALE to the next whale`
  : e.kind === 'ruin'
  ? `${e.p.name} abandoned: ${fmt(e.n)} ${plural} left at once`
  : `${e.n ? `${fmt(e.n)} ${e.n > 1 ? plural : CONFIG.citizen} walked off` : 'Builders walked off'} ${e.p.name}: −${fmt(e.blocks)} blocks`);

function renderHud() {
  if (!sim) return;
  $('pop').innerHTML = `${fmt(minted)}<small> / ${fmt(supply)}</small>`;
  $('fees').textContent = usd(bought);
  // standing now, and every build so far: once the land is full the crew rebuilds the old city bigger
  const ever = builtCount(sim);
  $('buildings').textContent = fmt(ever);
  $('buildings').title = `${fmt(sim.buildingCount)} standing · ${fmt(ever)} built since day 1, rebuilds included`;
  $('blocks').textContent = fmt(sim.work ?? 0);
  const a = sim.next;
  const pct = Math.min(99, Math.floor((sim.placed / a.cost) * 100));
  const panel = document.querySelector('.progress');
  panel.classList.toggle('blocked', !!sim.blocked);
  if (sim.blocked) {
    $('site-name').textContent = `Land full: need ${sim.blocked.need} ${plural}`;
    $('site-pct').textContent = `${sim.blocked.have}/${sim.blocked.need}`;
    $('site-fill').style.width = `${(sim.blocked.have / sim.blocked.need) * 100}%`;
    $('site-eta').textContent = `${sim.blocked.need - sim.blocked.have} more ${plural} to reclaim new land`;
  } else {
    $('site-name').textContent = a.name;
    $('site-pct').textContent = `${pct}%`;
    $('site-fill').style.width = `${pct}%`;
    // a site that just lost blocks says so for a while
    const hit = sim.events.findLast((e) => e.kind === 'setback' && e.p === a);
    const lost = hit && now() - hit.at < HOUR ? `−${fmt(hit.blocks)} blocks: ${hit.n > 1 ? `${fmt(hit.n)} ${plural}` : 'a builder'} walked off · ` : '';
    $('site-eta').textContent = `${lost}${a.restores ? `Rebuilding the ruins of ${a.rebuilds} · ` : a.rebuilds ? `Rebuilding ${a.rebuilds} · ` : ''}${sim.eta != null ? `~${dur(sim.eta)} left · ${sim.sites?.length > 1 ? `${sim.sites.length} sites at once · ` : ''}crew speed ${Math.round(sim.rate)} blocks/h` : ''}`;
  }
  const day = Math.floor((now() - cityStart) / 86400000) + 1;
  $('clock').textContent = `Day ${day} · ${city.env.daylight < 0.5 ? 'Night shift' : 'Day shift'}`;
  const w = WEATHER[weather.kind], wEl = $('weather');
  wEl.hidden = false;
  wEl.textContent = `${w.icon} ${w.label}${CONFIG.showToken && market ? ` · ${CONFIG.ticker} ${market.change24h >= 0 ? '+' : ''}${market.change24h.toFixed(1)}% 24h` : ''}`;
  for (const el of document.querySelectorAll('#feed [data-at]')) el.textContent = ago(+el.dataset.at);
}

// the buyers' Blockies that placed the most blocks, one per wallet (its best): not the founder, the
// Base Builders (they have their own page) or the team reserve, who were all there from the first day;
// everyone until a buyer arrives
const reserved = (b) => b.id <= (CONFIG.nft.reserve?.count || 0) && b.from === CONFIG.nft.reserve?.wallet?.toLowerCase();
const owner = (a) => { const w = whoHtml(a, 15); return w.startsWith('0x') ? w.slice(0, 7) : w; }; // a Basename, or 0x1234…
function topBuilders(n) {
  const ts = now(), here = crew.filter(inCity);
  const bought = here.filter((b) => b.kind === 'blocky' && !reserved(b));
  const ranked = (bought.length ? bought : here).map((b) => [b, sim.blocksBy(b, ts)]).sort((a, b) => b[1] - a[1]);
  const wallets = new Set();
  return ranked.filter(([b]) => !b.from || (!wallets.has(b.from) && wallets.add(b.from))).slice(0, n);
}
let leadersMore = false; // the board shows 5, or 20 after "Show more"
function renderLeaders() {
  $('leaders').innerHTML = topBuilders(leadersMore ? 20 : 5)
    .map(([b, blocks], i) => `<li data-id="${b.id}"${b.from ? ` title="${esc(b.name)} · brought by ${whoHtml(b.from, 42)}"` : ''}><span><span class="rank">${i + 1}</span>${badge(b)}${b.name} <span class="muted">· ${b.kind === 'blocky' ? (b.from ? owner(b.from) : `#${b.id}`) : b.office ? b.office.label : b.role.label}</span></span><b>${fmt(blocks)} </b></li>`)
    .join('');
}

$('leaders-more').onclick = () => {
  leadersMore = !leadersMore;
  $('leaders-more').textContent = leadersMore ? 'Show less' : 'Show more';
  document.querySelector('.board').classList.toggle('more', leadersMore);
  renderLeaders();
};

for (const id of ['leaders', 'feed']) {
  $(id).addEventListener('click', (ev) => {
    const li = ev.target.closest('li[data-id]');
    const b = li && byId.get(Number(li.dataset.id));
    if (b) select(draw(b), true);
  });
}

function renderCard() {
  if (!selected) return;
  const b = selected.b, ts = now(), placed = sim.blocksBy(b, ts);
  const rare = b.trait ? ` · ${rareText(b).toUpperCase()}` : '';
  $('card-eyebrow').textContent = `${b.kind === 'founder' ? 'FOUNDER' : b.kind === 'legend' ? `${b.office ? `${b.office.label.toUpperCase()} · CITY COUNCIL` : 'BASE BUILDER'}` : `${CONFIG.citizen.toUpperCase()} #${b.id} OF ${fmt(supply)}`}${rare}`;
  $('card-name').textContent = b.name;
  $('card-role').textContent = [b.role.label, `${b.skill.toFixed(1)}× skill`].join(' · ');
  $('card-status').textContent = selected.status;
  $('card-blocks').textContent = fmt(placed);
  $('card-hours').textContent = fmt((ts - b.arrivedAt) / HOUR);
  $('card-share').textContent = `${sim.work ? ((placed / sim.work) * 100).toFixed(1) : 0}%`;
  const citizen = Math.max(b.arrivedAt + citizenDays * 86400e3, openedAt ?? Infinity);
  const left = citizen - ts;
  $('card-joined').textContent = `${ago(b.arrivedAt)}${b.kind !== 'blocky' ? '' : left <= 0 ? ' · citizen' : !openedAt ? ' · NFT soon' : ` · citizen in ${left > 3600e3 ? `${Math.ceil(left / 3600e3)}h` : `${Math.ceil(left / 60e3)}m`}`}`;
  const team = b.kind === 'blocky' && b.id <= (CONFIG.nft.reserve?.count || 0) && b.from === CONFIG.nft.reserve.wallet.toLowerCase();
  $('card-by').textContent = b.kind === 'founder' ? 'Founder' : b.kind === 'legend' ? 'Base Builder' : team ? `Team reserve (${who(b.from)})` : b.from ? who(b.from, 28) : '—';
  // Blocky Agent (api/agent.js): a citizen NFT whose agent is on shows what it has done
  const ag = AGENTS.get(b.id);
  const agRow = $('card-agent'), agKey = $('card-agent-k');
  agRow.hidden = agKey.hidden = !ag;
  if (ag) agRow.innerHTML = `<b style="color:#2ee87a">● on</b> · ${fmt(ag.jobsDone || 0)} job${ag.jobsDone === 1 ? '' : 's'}${ag.earnedUsdc ? ` · $${ag.earnedUsdc.toFixed(4)} spent` : ''}`;
  $('card-follow').textContent = following ? 'Unfollow' : 'Follow';
  $('card-nft').hidden = b.kind !== 'blocky';
  $('card-nft').href = `/collection.html#${b.id}`;
  const img = $('card-pfp');
  if (img.dataset.id !== String(b.id)) { img.dataset.id = b.id; img.src = renderPfp(b, { size: 256, mark: false, studio: b.kind !== 'blocky' }); img.alt = `Voxel PFP of ${b.name}`; }
}

function select(v, follow = false) {
  if (selected) selected.setSelected(false);
  selected = v || null;
  following = !!(v && follow);
  $('card').hidden = !selected;
  if (selected) { selected.setSelected(true); renderCard(); }
}
$('card-close').onclick = () => select(null);
$('card-follow').onclick = () => { following = !following; renderCard(); };
$('card-pfp-dl').onclick = () => selected && downloadPfp(selected.b, selected.b.name, { studio: selected.b.kind !== 'blocky' });
$('card-film').onclick = () => selected && cine.enter(selected.b.id);

// ---------- cinematic mode: a film camera, photos and clips (src/cinematic.js) ----------

if (qs.has('film')) window.__bc = { THREE, scene, renderer, city, traffic, metro, street, sim: () => sim, views: () => views };
const cine = createCinematic({
  renderer, scene, city, controls,
  views: () => views,
  selected: () => selected?.b.id ?? null,
  sim: () => sim,
  stats: () => ({ day: Math.floor((now() - cityStart) / 86400000) + 1, minted }),
  onExit: () => { document.body.classList.remove('stream'); $('stream-hud').hidden = true; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); resize(); },
  onCaption: ([title, sub]) => { if (STREAM) { $('sh-now-title').textContent = title; $('sh-now-sub').textContent = sub; } },
  audio: () => (music.playing ? music.stream() : null), // clips carry the music when it's on
  solids: [metro.group],
});
$('cine-btn').onclick = () => cine.enter(selected?.b.id ?? null);

// ---------- compact HUD toggle + Walk-around Playable MVP (src/play.js) ----------
let hudMin = false;
try { hudMin = localStorage.getItem('basecity:hudMin') === '1'; } catch { /* ignore */ }
const syncHud = () => {
  document.body.classList.toggle('hud-min', hudMin);
  $('hud-btn').innerHTML = `<span> ${hudMin ? 'Show UI' : 'Panel'}</span>`;
  $('hud-btn').classList.toggle('on', hudMin);
};
function toggleHud() {
  hudMin = !hudMin;
  try { localStorage.setItem('basecity:hudMin', hudMin ? '1' : '0'); } catch { /* ignore */ }
  syncHud();
}
$('hud-btn').onclick = toggleHud;
syncHud();

const ranksModal = createRanksModal({ sim: () => sim, crew: () => crew });
const play = createPlayMode({
  scene, renderer, city, controls, street,
  sim: () => sim,
  crew: () => crew,
  views: () => views,
  toast,
  onOpenRanks: () => ranksModal.open(),
  onConnectWallet: () => $('city-wallet-btn')?.click(),
  onOpenAction: (action, arg = '') => {
    if (action === 'trade') { openBlocky10('trade', arg); return; }
    if (action === 'blocky') { openBlocky10('blocky'); return; }
    if (action === 'basket') { openBlocky10('basket'); return; }
    if (action === 'hq') { workHQ.open(arg || 'overview'); return; }
    if (action === 'tasks') { play.openTasks(arg || 'board'); return; }
    if (action === 'usdc' || action === 'morpho') { defiUI.open(action); return; }
    if (action === 'launch') { launchpadUI.open(); return; }
    if (action === 'ranks') { ranksModal.open(); return; }
    if (action === 'cinema') { cinemaRoom.show(); return; }
    if (action === 'live' && CONFIG.showBaseLive) { baseLivePanel.toggle(); return; }
  },
  onInteract: (p) => {
    if (p.type === 'stock-tower' && p.ticker) { openBlocky10('trade', p.ticker); return; }
    if (p.type === 'exchange') { openBlocky10('blocky'); return; }
    if (p.type === 'square') { ranksModal.open(); return; }
    if (p.type === 'stage') { cinemaRoom.show(); return; }
    if (p.type === 'agenthub' || p.id === 'x402') { workHQ.open(); return; }
    if (p.type === 'launchpad' || p.id === 'launchpad') { launchpadUI.open(); return; }
    if (p.brand?.id === 'usdc' || p.brand?.id === 'morpho') { defiUI.open(p.brand.id); return; }
    if (p.type === 'stocks-district') { openBlocky10('trade'); return; }
    if (p.brand?.url) { open(p.brand.url, '_blank', 'noopener'); return; }
    toast(p.kind === 'landmark' ? 'LANDMARK' : 'BUILDING', p.name || p.type, p.whale?.name ? `Whale: ${p.whale.name}` : 'Part of BaseCity');
  },
  onExit: () => { renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); resize(); },
});
// Game Mode opens with an X sign-in the team accepts (src/game-access.js), whichever way in is used.
// A local dev server skips it; ?gate shows it there too.
{
  const enter = play.enter;
  play.enter = async (...args) => { if (!play.active && ((import.meta.env.DEV && !qs.has('gate')) || await askGameAccess({ canClose: archive }))) enter(...args); };
}
function enterGame(blocky = null) {
  baseLive.setDash(false);
  play.enter(blocky);
}
$('play-btn').onclick = () => enterGame();
if ($('sim-enter-game')) $('sim-enter-game').onclick = () => enterGame();

// ---------- the livestream (/live) ----------

let featuredAt = -Infinity;
function featureArrival(id) { // a new Blocky: the camera cuts to it (at most every 12 s, so a big buy doesn't strobe)
  if (!cine.active || performance.now() - featuredAt < 12000) return;
  if (cine.feature(id)) featuredAt = performance.now();
}
// ?film=jesse,brian: the film camera on these builders only (Base Builders or Blockies, by name or
// number), at work among the crew. For making a clip of them: press Record.
function filmCast(list) {
  const want = list.toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  const ids = crew.filter((b) => want.includes(String(b.name).toLowerCase()) || want.includes(String(b.id))).map((b) => b.id);
  if (!ids.length) return;
  const go = () => (ids.some((id) => views.has(id)) ? cine.enter(null, { cast: ids }) : setTimeout(go, 500)); // once they're out in the city
  go();
}
function startStream() {
  document.body.classList.add('stream');
  $('stream-hud').hidden = false;
  if (CONFIG.showToken && CONFIG.tokenAddress) $('sh-ca').textContent = `CA ${CONFIG.tokenAddress}`;
  $('sh-site').textContent = (CONFIG.siteUrl || location.origin).replace(/^https?:\/\//, '');
  cine.enter(null, { stream: true });
  music.set(true).then(syncMusic); // OBS plays sound right away; a browser waits for a click (the gesture hook)
  setInterval(() => { $('sh-sound').hidden = music.playing; }, 1000); // until then, say so
  setTimeout(() => location.reload(), 6 * HOUR); // a fresh page every few hours keeps a 24/7 stream smooth
}
function renderStream() {
  if (!STREAM || !sim) return;
  const day = Math.floor((now() - cityStart) / 86400000) + 1, w = WEATHER[weather.kind];
  $('sh-price').closest('dl > div').hidden = !CONFIG.showToken;
  if (CONFIG.showToken) $('sh-ticker').textContent = CONFIG.ticker;
  $('sh-price').textContent = market?.priceUsd ? `$${+market.priceUsd.toPrecision(3)}` : '–';
  const ch = $('sh-change');
  const pct = typeof market?.change24h === 'number' ? market.change24h : null;
  ch.textContent = pct == null ? '' : `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}% 24h`;
  ch.className = pct < 0 ? 'down' : 'up';
  $('sh-blockies').textContent = fmt(minted);
  $('sh-buildings').textContent = fmt(builtCount(sim));
  $('sh-day').textContent = `Day ${day} · ${w.icon} ${w.label}`;
  $('sh-floor').textContent = nftMarket?.floor ? `${+nftMarket.floor.toPrecision(2)} ETH` : '–';
  $('sh-site-name').textContent = sim.blocked ? 'Land full: waiting for buyers' : `Building ${sim.next.name}`;
}

$('share').onclick = () => {
  const url = CONFIG.siteUrl || location.origin;
  const text = `${CONFIG.cityName}: ${fmt(builtCount(sim))} buildings built on ${size(sim.land)} land, built 24/7 by ${fmt(minted)} of ${fmt(supply)} ${plural} and ${CONFIG.legends?.length || 0} Base builders.${CONFIG.showToken ? ` Every ${money(price)} of ${CONFIG.ticker} you buy brings a ${CONFIG.citizen}, an NFT you claim.` : ''}`
    + (CONFIG.showToken && CONFIG.tokenAddress ? `\n\nCA: ${CONFIG.tokenAddress}` : '')
    + `\n\n${url}${CONFIG.xHandle ? ` · @${CONFIG.xHandle}` : ''}`; // not X's "via": it shows in the reader's language
  open(`https://x.com/intent/tweet?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
};

// ---------- picking ----------

const ray = new THREE.Raycaster();
let downAt = null;
canvas.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
canvas.addEventListener('pointerup', (e) => {
  if (play?.active) return;
  if (cine.active) return cine.poke(); // taps bring the cinematic controls back
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 6) return;
  const p = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(p, camera);
  const hits = ray.intersectObjects([...views.values()].map((v) => v.hit), false);
  if (hits[0]) return select(hits[0].object.userData.builder);
  if (ray.intersectObjects(city.launchpadHits, false)[0]) { select(null); launchpadUI.open(); return; }
  if (street.pick(ray)) return; // a Blocky Street tower: its card
  const board = ray.intersectObjects(city.billboards, false)[0]?.object.userData.sponsor;
  if (board?.cinema) { select(null); cinemaRoom.show(); return; }
  if (board?.id === 'usdc' || board?.id === 'morpho') { select(null); defiUI.open(board.id); return; }
  if (board?.url) { open(board.url, '_blank', 'noopener'); return; }
  select(null);
});

// ---------- the 24/7 build ----------

let shownLand = 0;
let announced = -Infinity; // completion time of the last project we announced
let heard = -Infinity; // time of the last departure effect we announced
function stepCity(animate) {
  // a new crew replays the whole city: only announce what finished after the last announcement
  const finished = sim.advance(now()).filter((p) => p.at > announced);
  for (const p of finished) announced = Math.max(announced, p.at);
  const effects = [];
  for (let i = sim.events.length - 1; i >= 0 && sim.events[i].at > heard; i--) effects.unshift(sim.events[i]);
  if (effects.length) heard = effects[effects.length - 1].at;
  city.sync(sim, animate);
  metro.sync(sim);
  city.waiting = !!sim.blocked;
  if (city.land !== shownLand) { shownLand = city.land; resize(); }
  if (!animate) return;
  for (const e of effects) {
    log(eventLine(e), e.at);
    if (e.kind === 'unnamed') {
      toast('WENT DARK', e.p.name, `its whale sold. FOR SALE to the next ${e.p.whale.tier || 'whale'} buyer`);
      news.unshift(`<b>FOR SALE:</b> ${e.p.name} went dark after ${whoHtml(e.p.whale.from)} sold. The next whale of its size takes it over`);
    }
    if (e.kind !== 'ruin') continue;
    toast('ABANDONED', e.p.name, `${fmt(e.n)} ${plural} left at once. The crew rebuilds it next`);
    news.unshift(`<b>GHOST TOWN?</b> ${e.p.name} stands abandoned after ${fmt(e.n)} ${plural} left ${CONFIG.cityName} at once. Crews will rebuild it first`);
  }
  for (const p of finished) {
    log(logLine(p));
    if (p.kind === 'expand') toast('LAND EXPANDED', size(p.level), `${plural} reclaimed a new ring of land`);
    if (p.kind === 'landmark') toast('LANDMARK BUILT', p.name);
    if (p.kind === 'metro') toast('METRO OPENED', p.name, 'Trains now loop the ring road');
    if (p.kind === 'wonder') { toast(p.build === 'fountain' ? 'WONDER BUILT' : 'WHALE TOWER BUILT', p.whale.tier || 'Whale Fountain', `named after ${whoHtml(p.whale.from) || 'a whale'}`); weather.celebrate(); }
  }
}

function welcomeBack() {
  const KEY = 'basecity:lastVisit';
  try {
    const prev = JSON.parse(localStorage.getItem(KEY) || 'null');
    const built = prev && prev.start === cityStart ? sim.done.filter((p) => p.lot).length - prev.done : 0;
    if (built > 0) toast('WHILE YOU WERE AWAY', `+${built} building${built > 1 ? 's' : ''}`, `built in the last ${ago(prev.at).replace(' ago', '')}`);
    const save = () => localStorage.setItem(KEY, JSON.stringify({ done: sim.done.filter((p) => p.lot).length, at: now(), start: cityStart }));
    save();
    setInterval(save, 30000);
  } catch { /* storage unavailable: skip */ }
}

// ---------- districts: names floating over the neighbourhoods ----------

let districts = [];
let districtsFor = -1;
const districtEls = new Map();
const proj = new THREE.Vector3();
function updateDistricts() {
  if (sim.done.length !== districtsFor) {
    districtsFor = sim.done.length;
    districts = computeDistricts([...sim.standing.values()], sim.land);
    for (const d of districts) {
      let el = districtEls.get(d.key);
      if (!el) { el = document.createElement('div'); el.className = 'district'; $('districts').appendChild(el); districtEls.set(d.key, el); }
      el.innerHTML = `${d.name}<small>${d.buildings ? `${d.buildings} building${d.buildings > 1 ? 's' : ''}` : 'woods'}</small>`;
    }
  }
  // near street level the names pile up on the horizon: they fade out as the view goes low
  const show = THREE.MathUtils.clamp((1.38 - controls.getPolarAngle()) / 0.13, 0, 1);
  for (const d of districts) {
    const el = districtEls.get(d.key);
    proj.set(d.x, 9, d.z);
    city.root.localToWorld(proj).project(camera);
    el.style.left = `${((proj.x + 1) / 2) * innerWidth}px`;
    el.style.top = `${((1 - proj.y) / 2) * innerHeight}px`;
    el.style.opacity = Math.abs(proj.x) > 0.95 || Math.abs(proj.y) > 0.95 ? 0 : show;
  }
}

// ---------- the chip economy: the Chip Fab, silicon, power, tech buildings waiting (src/chips.js) ----------

const TEAM = teamWallets(), CHIPS_FROM = Date.parse(CONFIG.chips.from);
let chips = null, chipLevel = -1, chipWaiting = -1;
function updateChips() {
  if (!sim) return;
  const t = now();
  const deliveries = [];
  for (const b of crew) if (b.kind === 'blocky' && b.from && !TEAM.has(String(b.from).toLowerCase()) && b.arrivedAt <= t) deliveries.push(b.arrivedAt);
  const fab = sim.done.find((p) => p.type === FAB), standing = new Set();
  for (const p of sim.standing.values()) if (!p.ruinedAt) standing.add(p.k);
  chips = chipEconomy({ done: sim.done, standing, deliveries, fabAt: fab ? fab.at : Infinity, now: t });
  city.setWaiting(new Set(chips.waiting.map((p) => p.k)));
  const level = CONFIG.chips.tiers.indexOf(chips.tier);
  setGpuTier(t >= CHIPS_FROM ? chips.tier[1] : '', level);
  if (chipLevel >= 0 && level > chipLevel) { // a GPU upgrade
    toast('GPU UPGRADE', chips.tier[1], `the Power Plant's new GPU, after ${fmt(chips.made)} chips made`);
    weather.celebrate();
    log(`The GPU District upgraded to a ${chips.tier[1]}: ${fmt(chips.made)} chips made by the Chip Fab`, t);
  }
  if (chipWaiting === 0 && chips.waiting.length) log(`⏳ Chip shortage: ${chips.waiting[0].name} is waiting for chips`, t);
  chipLevel = level; chipWaiting = chips.waiting.length;
  const row = $('chips-row');
  row.hidden = t < CHIPS_FROM;
  $('chips').innerHTML = !Number.isFinite(chips.fabAt) || chips.fabAt > t ? 'Fab coming' : `${fmt(chips.stock)}<small> · ${fmt(chips.made)} made</small>`;
}
const chipLimit = (c) => ({ full: 'full speed', power: `power-limited: ${c.plants} windmill${c.plants === 1 ? '' : 's'} and solar farm${c.plants === 1 ? '' : 's'} feed it, build more`, silicon: 'out of silicon: every Blocky bought brings a crate', nofab: 'not built yet' })[c.limit];
function chipNews() {
  const c = chips, out = [];
  if (!c || now() < CHIPS_FROM) return out;
  if (!Number.isFinite(c.fabAt) || c.fabAt > now()) out.push(`<b>CHIP FAB:</b> breaking ground on Base Avenue. From now on the city's tech buildings need its chips to switch on, and every Blocky bought brings a crate of silicon`);
  else out.push(`<b>CHIP FAB:</b> ${fmt(c.made)} chips made, ${fmt(c.stock)} in stock, ${fmt(c.silicon)} silicon waiting. Running at ${Math.round(c.rate)} chips an hour: ${chipLimit(c)}`);
  if (c.waiting.length) out.push(`<b>CHIP SHORTAGE:</b> ${c.waiting.length} tech building${c.waiting.length > 1 ? 's' : ''} waiting for chips, ${esc(c.waiting[0].name)} first in line`);
  if (Number.isFinite(c.fabAt) && c.fabAt <= now()) out.push(`<b>GPU DISTRICT:</b> the Power Plant runs a ${c.tier[1]}${c.next ? `, a ${c.next[1]} at ${fmt(c.next[0])} chips made` : ''}`);
  return out;
}

// ---------- SimCity-style news ticker ----------

const FILLER = [
  'gm Café reports record coffee sales as the night shift clocks in',
  'Blockies petition City Hall for more parks',
  'Local dev ships on a Friday. The city survives',
  'Gas stays low, Blockies celebrate with ice cream',
  'Traffic builds up on the river bridges at rush hour',
  'Gulls spotted near the Statue of Blockerty again',
  'Onchain summer never ends in BaseCity',
  'Roller coaster queue hits a new record',
  'Builders remind everyone: wear your hard hat',
];
function headlines() {
  const out = [...news.slice(0, 4)];
  const w = WEATHER[weather.kind];
  out.push(...chipNews());
  const q = GRID.quote; // the GPU District's grid runs on NVDAc (src/city.js)
  if (q) out.push(`<b>THE GRID:</b> ${CONFIG.cityName} runs on ${q.symbol} ($${q.priceUsd >= 1 ? q.priceUsd.toFixed(2) : q.priceUsd.toPrecision(3)}${typeof q.change24h === 'number' ? `, ${q.change24h >= 0 ? 'up' : 'down'} ${Math.abs(q.change24h).toFixed(1)}% today` : ''}): the GPU District runs at ${Math.round(GRID.power * 100)}% power`);
  if (gpu.here) out.push(`<b>GPU DISTRICT:</b> Jensen spotted at the Power Plant again, leather jacket on, holding up a GPU. "The more you buy, the more you build"`);
  if (CONFIG.showToken && market) out.push(`<b>WEATHER:</b> ${w.label} over ${CONFIG.cityName} as ${CONFIG.ticker} ${market.change24h >= 0 ? 'climbs' : 'slips'} ${Math.abs(market.change24h).toFixed(1)}% in 24h`);
  if (sim.blocked) out.push(`<b>CITY HALL:</b> the land is full. ${sim.blocked.need - sim.blocked.have} more ${plural} needed to expand`);
  const ruins = sim.ruinCount;
  if (ruins) out.push(`<b>CITY HALL:</b> ${ruins} abandoned building${ruins > 1 ? 's' : ''} after big exits. Crews rebuild ${ruins > 1 ? 'them' : 'it'} before anything else`);
  const next = nextGoal();
  if (next) out.push(`<b>COMING SOON:</b> ${next.label} breaks ground at ${next.at} ${plural}`);
  if (market) {
    const quotes = [...(CONFIG.showToken ? [[CONFIG.ticker, market.priceUsd, market.change24h]] : []), ...(market.stocks || []).map((st) => [st.symbol, st.priceUsd, st.change24h])];
    const fmtP = (v) => (v >= 1 ? v.toFixed(2) : v.toPrecision(4));
    if (quotes.length) out.push(`<b>MARKETS:</b> ${quotes.map(([sym, p, c]) => `${sym} $${fmtP(p)}${typeof c === 'number' ? ` <span class="${c >= 0 ? 'up' : 'down'}">${c >= 0 ? '▲' : '▼'}${Math.abs(c).toFixed(1)}%</span>` : ''}`).join(' · ')}`);
  }
  if (nftMarket) {
    const m = nftMarket, usd = (v) => (m.ethUsd ? ` (~$${Math.round(v * m.ethUsd)})` : '');
    out.push(`<b>BLOCKIES NFT:</b> ${m.floor ? `floor ${+m.floor.toPrecision(2)} ETH${usd(m.floor)} on OpenSea` : 'no floor yet on OpenSea: the first listings set the price'}${m.topOffer ? `, best offer ${+m.topOffer.toPrecision(2)} ETH${usd(m.topOffer)}` : ''}${CONFIG.showToken ? `. Earn one with ${money(price)} of ${CONFIG.ticker} held ${dayText()}` : ''}`);
  }
  if (cityVote?.round) {
    const v = cityVote, lead = v.round.choices.find((c) => c.id === v.leader);
    out.push(v.round.open
      ? `<b>CITY VOTE:</b> ${esc(v.round.question)} ${lead ? `${esc(lead.label)} leads with ${Math.round((v.tally[lead.id] / v.total) * 100)}% of ${fmt(v.total)} votes.` : 'No votes yet.'} NFT holders vote at basecity.space/vote`
      : lead ? `<b>CITY VOTE:</b> ${esc(lead.label)} won the vote: it's next on ${esc(v.round.title.replace(/^Next on /, ''))}` : `<b>CITY VOTE:</b> the round has ended`);
  }
  if (cats.count) out.push(`<b>CAT TOWN:</b> ${cats.count} cats from @cattownbase roam the streets of ${CONFIG.cityName}${city.built.some((b) => b.type === 'hq-cattown') ? ' and nap on Cat Town Plaza' : ''}`);
  if (agents.count) out.push(`<b>AGENTS:</b> ${agents.count} AI agent drones are flying deliveries over ${CONFIG.cityName}${agents.deliveries ? `, ${fmt(agents.deliveries)} parcels delivered since you arrived` : ''}`);
  if (sim.metroBuilt) out.push(`<b>TRANSIT:</b> ${CONFIG.metro.label} trains run every few minutes around the ring road`);
  const services = Object.entries({ firestation: 'fire trucks', police: 'police cars', hospital: 'ambulances', recycling: 'garbage trucks' }).filter(([t]) => city.counts[t]);
  if (services.length) out.push(`<b>CITY SERVICES:</b> ${services.map(([, v]) => v).join(', ')} on patrol in ${CONFIG.cityName}`);
  out.push(`<b>MINT:</b> ${fmt(minted)} of ${fmt(supply)} ${plural} are in ${CONFIG.cityName}. ${minted < supply ? `Only ${fmt(supply - minted)} left` : 'Sold out'}`);
  if (openedAt || !unlockUsd) out.push(`<b>CLAIMS OPEN:</b> every ${CONFIG.citizen} held ${dayText()} is a citizen for good: an NFT its wallet claims on the claim page, free to trade at once. Only ${fmt(supply)} will ever exist`);
  else out.push(`<b>OPENING DAY:</b> ${CONFIG.citizen} NFTs start trading at ${money(unlockUsd)} bought. ${usd(bought)} so far, ${Math.min(99, Math.floor((bought / unlockUsd) * 100))}% of the way. Hold: sellers' ${plural} leave`);
  const builders = crew.filter((b) => b.kind === 'legend' && b.arrivedAt <= now()).length;
  if (builders) out.push(`<b>BASE BUILDERS:</b> ${builders} real Base builders are building ${CONFIG.cityName} with the ${plural}`);
  // the City Council at work: someone holding office (CONFIG.offices) and what they're up to
  const council = crew.filter((b) => b.office?.duty && b.kind === 'legend' && b.arrivedAt <= now());
  if (council.length) {
    const m = council[Math.floor(Math.random() * council.length)];
    out.push(`<b>CITY COUNCIL:</b> ${m.office.label} ${m.name} ${m.office.duty}`);
  }
  const [top] = topBuilders(1);
  if (top && top[1] >= 2) out.push(`<b>BUILDER OF THE DAY:</b> ${top[0].name}, ${fmt(top[1])} blocks placed`);
  const big = [...districts].sort((a, b) => b.buildings - a.buildings)[0];
  if (big && districts.length > 1) out.push(`<b>DISTRICTS:</b> ${big.name} leads with ${big.buildings} buildings`);
  for (let i = 0; i < 2; i++) out.push(FILLER[Math.floor(Math.random() * FILLER.length)]);
  const hqs = GOALS.filter((l) => l.brand && sim.builtLandmarks.has(l.id)).map((l) => l.brand.name);
  if (hqs.length) out.push(`<b>BASE AVENUE:</b> ${hqs.length > 1 ? `${hqs.slice(0, -1).join(', ')} and ${hqs.at(-1)} have` : `${hqs[0]} has`} a headquarters in ${CONFIG.cityName}`);
  const sponsors = CONFIG.sponsors || [];
  if (sponsors.length) { const sp = sponsors[Math.floor(Math.random() * sponsors.length)]; out.push(`<b>${sp.sponsored ? 'SPONSORED' : 'BUILT ON BASE'}:</b> ${sp.name}${sp.tagline ? `, ${sp.tagline}` : ''}`); }
  if (Math.random() < 0.5 || !sponsors.length) out.push(`<b>ADVERTISE:</b> put your Base project on ${CONFIG.cityName} billboards${CONFIG.adContact || CONFIG.xHandle ? `. ${CONFIG.adContact || `DM @${CONFIG.xHandle}`}` : ''}`);
  if (CONFIG.showToken) out.push(`<b>${CONFIG.ticker}:</b> every ${money(price)} you buy brings a ${CONFIG.citizen}, an NFT once held ${dayText()}; at most ${fmt(supply)} in the city. One big buy builds a ${whaleTiersText()} with your name`);
  const dark = [...sim.standing.values()].filter((p) => p.whale && p.build !== 'fountain' && p.whale.lostAt <= now()).length;
  if (dark) out.push(`<b>FOR SALE:</b> ${dark} whale tower${dark > 1 ? 's' : ''} went dark when ${dark > 1 ? 'their whales' : 'its whale'} sold. The next big buy takes ${dark > 1 ? 'one' : 'it'} over`);
  return out;
}
function refreshTicker() {
  const el = $('ticker');
  el.innerHTML = headlines().join('<span class="sep">◆</span>');
  el.style.animationDuration = `${Math.max(30, el.textContent.length * 0.16)}s`;
}
$('ticker').addEventListener('animationiteration', refreshTicker);

// ---------- loop ----------

const clock = new THREE.Timer();
let simAcc = 0, slowAcc = 0;
const tmp = new THREE.Vector3();
const home = new THREE.Vector3();

// Following a Blocky: the camera keeps its angle and glides after it; whatever stands between the camera
// and the Blocky (a tower, a row of trees) fades see-through instead of the camera swinging around.
const sight = new THREE.Raycaster(), head = new THREE.Vector3(), toCam = new THREE.Vector3();
const faded = new Map(); // a lot's group -> { meshes: [[mesh, material]], o: opacity now, want }
let fadeAcc = 0;
const lotOf = (o) => { while (o.parent && o.parent !== city.solids) o = o.parent; return o.parent ? o : null; };
function fadeBlockers(dt) {
  fadeAcc += dt;
  if (fadeAcc > 0.15) {
    fadeAcc = 0;
    const blocking = new Set();
    if (selected && following) {
      selected.group.getWorldPosition(head);
      head.y += 1;
      sight.set(head, toCam.copy(camera.position).sub(controls.target).normalize());
      sight.far = 150;
      for (const h of sight.intersectObject(city.solids, true)) { const g = lotOf(h.object); if (g) blocking.add(g); }
    }
    for (const g of blocking) {
      if (faded.has(g)) { faded.get(g).want = 0.18; continue; }
      const meshes = [];
      g.traverse((o) => {
        if (!o.isMesh) return;
        const orig = o.material;
        o.material = Array.isArray(orig) ? orig.map((x) => Object.assign(x.clone(), { transparent: true, depthWrite: false })) : Object.assign(orig.clone(), { transparent: true, depthWrite: false });
        meshes.push([o, orig]);
      });
      faded.set(g, { meshes, o: 1, want: 0.18 });
    }
    for (const [g, f] of faded) if (!blocking.has(g)) f.want = 1;
  }
  const k = 1 - Math.exp(-dt * 10);
  for (const [g, f] of faded) {
    f.o += (f.want - f.o) * k;
    if (f.want === 1 && f.o > 0.98) { // clear again: its own materials back
      for (const [o, orig] of f.meshes) { for (const x of [].concat(o.material)) x.dispose(); o.material = orig; }
      faded.delete(g);
      continue;
    }
    for (const [o, orig] of f.meshes) {
      [].concat(o.material).forEach((x, i) => { x.opacity = [].concat(orig)[i].opacity * f.o; });
    }
  }
}

function frame() {
  clock.update();
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.getElapsed();

  city.update(t, dt);
  traffic.setClear(play.active ? play.fightZones : null);
  traffic.update(t, dt);
  baseLive.update(t, dt);
  street.update(t, dt);
  workHQ.update(t, dt);
  metro.update(t, dt);
  if (archive) agents.update(t, dt);
  cats.update(t, dt);
  gpu.update(t, dt);
  fabDecor.update(t, dt, chips);
  sky.update(t, dt);
  weather.update(t, dt);
  for (const v of views.values()) v.update(t, dt);
  updateAirship(dt);

  if (archive) {
    simAcc += dt;
    if (simAcc > 0.5) { simAcc = 0; stepCity(true); }
    slowAcc += dt;
    if (slowAcc > 1) { slowAcc = 0; renderLeaders(); updateChips(); renderCard(); renderHud(); renderStream(); nextUnlockText(); traffic.setBusy(baseLive.busy); music.setMood(city.env.daylight, city.env.gloom || 0); }

  }

  if (window.__film) { requestAnimationFrame(frame); window.__film(t, dt); return; } // ?film: a scripted short film drives the camera
  if (play.active) {
    requestAnimationFrame(frame);
    play.update(t, dt);
    return;
  }
  if (cine.active) { // the film camera takes over
    requestAnimationFrame(frame); // first: a shot that throws must never stop the loop (a black screen)
    try { cine.frame(t, dt); } catch (e) { console.error('[cinematic]', e); cine.skip?.(); }
    return;
  }
  fadeBlockers(dt);
  if (beacon.visible) { beaconT += dt; BEACON_MAT.opacity = Math.max(0, 0.32 * Math.sin(Math.min(1, beaconT / 0.4) * Math.PI / 2) * (beaconT < 5 ? 0.75 + 0.25 * Math.sin(beaconT * 6) : Math.max(0, 1 - (beaconT - 5)))); if (beaconT > 6) beacon.visible = false; }
  if (focus) { // flying to a building picked in the directory
    focus.t += dt;
    const k = 1 - Math.exp(-dt * 2.2), tg = controls.target, want = city.root.localToWorld(tmp.set(focus.x, focus.y, focus.z));
    const step = want.sub(tg).multiplyScalar(k);
    tg.add(step); camera.position.add(step);
    camera.zoom += (focus.zoom - camera.zoom) * k; camera.updateProjectionMatrix();
    if ((step.length() < 0.01 && Math.abs(focus.zoom - camera.zoom) < 0.01) || focus.t > 8) focus = null; // there
  } else if (selected && following) {
    selected.group.getWorldPosition(tmp);
    const step = tmp.sub(controls.target).multiplyScalar(1 - Math.exp(-dt * 2.5)); // eased, so a sharp turn doesn't jolt it
    controls.target.add(step);
    camera.position.add(step); // the camera travels with the Blocky, its angle stays
  } else if (controls.autoRotate) {
    tourStep(dt);
  } else if (goHome) {
    controls.target.lerp(home, Math.min(1, dt * 2));
  }
  const lim = city.land * PITCH + 4; // panning stays over the city
  const tg = controls.target, before = tg.clone();
  tg.set(THREE.MathUtils.clamp(tg.x, -lim, lim), THREE.MathUtils.clamp(tg.y, 0, 12), THREE.MathUtils.clamp(tg.z, -lim, lim));
  camera.position.add(tg.clone().sub(before));
  controls.update();
  renderer.render(scene, camera);
  updateDistricts();
  requestAnimationFrame(frame);
}
if (import.meta.env?.DEV) window.__frame = frame; // local filming and tests: step the game frame by frame while the tab is hidden

// the side panels start right under the stats panel, however tall it grows (the live row, wrapping)
const stats = document.querySelector('.stats');
new ResizeObserver(() => document.documentElement.style.setProperty('--side-top', `${Math.ceil(stats.getBoundingClientRect().bottom) + 10}px`)).observe(stats);

(async () => {
  if (!archive) {
    sim = createPlayableCity();
    city.sync(sim, false);
    metro.sync(sim);
    resize();
    enterGame();
    requestAnimationFrame(frame);
    return;
  }
  const s = await fetchColony();
  applyState(s, true);
  stepCity(false);
  syncViews();
  setInterval(syncViews, 60000); // shifts change, the town grows
  resize();
  const past = [...sim.done.slice(-5).map((p) => [p.at, logLine(p)]), ...sim.events.slice(-3).map((e) => [e.at, eventLine(e)])];
  for (const [at, line] of past.sort((x, y) => x[0] - y[0]).slice(-6)) log(line, at);
  renderLeaders();
  updateDistricts();
  renderHud();
  refreshTicker();
  welcomeBack();
  requestAnimationFrame(frame);
  if (shouldResumePlayAfterPrivy() || qs.has('play')) enterGame();
  else if (STREAM) startStream();
  else if (import.meta.env.DEV && qs.get('film') === 'base-minute') {
    const devClip = '/clips/base-minute.js';
    try { await (await import(/* @vite-ignore */ devClip)).start(); }
    catch (error) { toast('ONE MINUTE ON BASE', 'Replay unavailable', error.message); }
  }
  else if (import.meta.env.DEV && qs.get('film') === 'first-block') {
    const devClip = '/clips/first-block.js';
    await import(/* @vite-ignore */ devClip);
  }
  else if (qs.get('film') === 'trailer') {
    try {
      const mod = await import('../clips/trailer.js');
      mod.start({ autoplay: true });
    } catch (err) {
      console.error('[trailer]', err);
      toast('TRAILER ERROR', err?.message || 'Failed to load trailer', 'Check browser console');
    }
  }
  else if (qs.get('film') === 'tasks') {
    try {
      const mod = await import('../clips/tasks-trailer.js');
      mod.start({ autoplay: true });
    } catch (err) {
      console.error('[tasks-trailer]', err);
      toast('TASKS TRAILER ERROR', err?.message || 'Failed to load tasks trailer', 'Check browser console');
    }
  }
  else if (qs.get('film')) filmCast(qs.get('film'));
  else if (qs.get('shot')) { // ?shot=jetcam: straight into the film camera on that shot (for recording)
    const id = qs.get('shot');
    cine.enter();
    const go = (n = 0) => { if (!cine.play(id) && n < 20) setTimeout(() => go(n + 1), 500); };
    setTimeout(go, 800);
  }
  setInterval(async () => applyState(await fetchColony(known, knownGone), false), s.source === 'demo' ? 2000 : CONFIG.pollMs);
  if (s.source !== 'demo') watchLive(({ now: watching, total }) => {
    $('live').textContent = fmt(watching);
    $('visits').textContent = ` watching${total > watching ? ` · ${fmt(total)} visited` : ''}`;
    $('live-row').title = `${fmt(watching)} watching in the last few minutes · ${fmt(total)} people have visited BaseCity`;
    $('live-row').hidden = false;
  });
})();

window.blocky = { city, crew, baseLive, views, agents, cats, gpu, cine, music, get chips() { return chips; }, camera, controls, renderer, get sim() { return sim; }, get minted() { return minted; } };
