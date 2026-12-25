// Vercel serverless function: the share card of one finished run (a Rift or a Night Shift).
//   GET /run/<id>  (= /api/run?id=<id>)     a page whose share card is that run's image; people go on to the game
//   GET /api/run?id=<id>&format=png         the card, 1200×630
// The numbers are the ones the season board counted when the run finished (api/season.js keeps them for 60 days
// under an id only the player's share link carries), so a card can't be typed in with a made-up score.
// An unknown or expired id gets the game's own card.
import { readFileSync } from 'node:fs';
import { sharedRun } from './season.js';
import { MODES } from '../src/season-rules.js';

const HOME = 'https://www.basecity.space';
const W = 1200, H = 630, INK = '#0b1426', BLUE = '#0052ff', PAPER = '#fdfdfd';
let assets = null;
function load() {
  if (assets) return assets;
  const file = (f) => readFileSync(new URL(f, import.meta.url));
  return (assets = {
    fonts: [
      { name: 'Lilita', data: file('./_fonts/lilita-one.woff'), weight: 400 },
      { name: 'Inter', data: file('./_fonts/inter-700.woff'), weight: 700 },
      { name: 'Inter', data: file('./_fonts/inter-800.woff'), weight: 800 },
    ],
    city: `data:image/jpeg;base64,${file('./_og/city.jpg').toString('base64')}`, // the city from the site's own share images
  });
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmt = (n) => Math.floor(Number(n) || 0).toLocaleString('en-US');
const plain = (s, n) => String(s || '').replace(/[^\x20-\x7e]/g, '').trim().slice(0, n); // the card's fonts are Latin only
const h = (type, style, ...children) => ({ type, props: { style: { display: 'flex', ...style }, children: children.flat().filter((c) => c != null && c !== false) } });

// what happened, in a few words
export function runWords(r) {
  const rift = r.mode === 'rift', all = MODES[r.mode]?.waves || 6;
  const where = rift ? `THE RIFT${r.tier > 1 ? ` · TIER ${r.tier}` : ''}` : 'NIGHT SHIFT';
  const did = r.boss ? 'Took down The Rugger' : r.waves >= all ? (rift ? 'Cleared the Rift' : 'Held the plot all night') : `Cleared ${r.waves} of ${all} waves`;
  return { where, did, stats: `${fmt(r.kills)} Glitches${rift && r.tier > 1 ? ` · Tier ${r.tier}` : ''}` };
}

function card(r, city) {
  const t = runWords(r), name = plain(r.name, 18) || 'A builder', crew = plain(r.crew, 5);
  const pts = fmt(r.points);
  return h('div', { width: W, height: H, background: PAPER, fontFamily: 'Inter', position: 'relative' },
    { type: 'img', props: { src: city, style: { position: 'absolute', left: 480, top: 0, width: 720, height: 630 } } },
    h('div', { position: 'absolute', left: 45, top: 44, bottom: 40, width: 520, flexDirection: 'column', justifyContent: 'space-between' },
      h('div', { alignItems: 'center', gap: 16 }, h('div', { width: 37, height: 37, background: BLUE, borderRadius: 8 }), h('div', { fontWeight: 800, fontSize: 43, color: INK, letterSpacing: -0.5 }, 'BaseCity')),
      h('div', { flexDirection: 'column' },
        h('div', {}, h('div', { background: r.boss ? '#e11d48' : BLUE, color: '#fff', fontWeight: 800, fontSize: 20, letterSpacing: 1.5, padding: '7px 16px', borderRadius: 999 }, `${t.where} · SEASON 1`)),
        h('div', { fontWeight: 800, fontSize: 33, color: INK, marginTop: 16 }, `${name}${crew ? ` [${crew}]` : ''}`),
        h('div', { alignItems: 'flex-end', marginTop: 2 },
          h('div', { fontFamily: 'Lilita', fontSize: pts.length > 5 ? 128 : 150, lineHeight: 1, color: INK, background: PAPER }, pts),
          h('div', { fontFamily: 'Lilita', fontSize: 50, color: BLUE, marginLeft: 12, marginBottom: 16, background: PAPER }, 'pts')),
        h('div', { fontWeight: 800, fontSize: 30, color: INK, marginTop: 6 }, t.did),
        h('div', { fontWeight: 700, fontSize: 25, color: '#4a5570', marginTop: 4 }, t.stats),
        h('div', { marginTop: 20 }, h('div', { background: BLUE, color: '#fff', fontWeight: 800, fontSize: 25, padding: '12px 26px', borderRadius: 13 }, 'BEAT MY RUN'))),
      h('div', { alignItems: 'center', gap: 12 }, h('div', { width: 25, height: 25, background: BLUE, borderRadius: 6 }), h('div', { fontWeight: 800, fontSize: 27, color: INK }, 'basecity.space'))));
}

// the drawing libraries load only when a card is drawn, so the share page itself never depends on them
export async function runPng(r) {
  const [{ default: satori }, { Resvg }] = await Promise.all([import('satori'), import('@resvg/resvg-js')]);
  const { fonts, city } = load();
  return new Resvg(await satori(card(r, city), { width: W, height: H, fonts })).render().asPng();
}

export default async function handler(req, res) {
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const id = String(q.id || '').toLowerCase();
  try {
    const r = await sharedRun(id);
    if (q.format === 'png') {
      if (!r) { res.setHeader('location', `${HOME}/og-white/play.jpg`); return res.status(302).end(); }
      let png;
      try { png = await runPng(r); } catch (e) {
        console.warn('[run] card failed:', String(e?.message || e).slice(0, 300));
        res.setHeader('cache-control', 'no-store');
        res.setHeader('location', `${HOME}/og-white/play.jpg`); return res.status(302).end();
      }
      res.setHeader('content-type', 'image/png');
      res.setHeader('cache-control', 'public, s-maxage=604800, stale-while-revalidate=604800'); // a finished run never changes
      return res.status(200).send(png);
    }
    const t = r ? runWords(r) : null;
    const who = r ? plain(r.name, 18) || 'A builder' : '';
    const title = r ? `${who}: ${fmt(r.points)} pts in ${r.mode === 'rift' ? 'the BaseCity Rift' : 'a BaseCity Night Shift'}` : 'BaseCity · Fight Glitches. Mine. Build.';
    const desc = r ? `${t.did}, ${t.stats.replace(' · ', ', ')}. Come beat this run in BaseCity, a voxel city on Base.` : 'A voxel city on Base. Fight Glitches in the Rift, mine, craft and build your plot.';
    const image = r ? `${HOME}/api/run?id=${id}&format=png` : `${HOME}/og-white/play.jpg?v=2`;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', `public, s-maxage=${r ? 3600 : 60}`);
    return res.status(200).send(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="BaseCity">
<meta property="og:url" content="${esc(r ? `${HOME}/run/${id}` : HOME)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="${W}"><meta property="og:image:height" content="${H}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(image)}">
<meta http-equiv="refresh" content="0;url=${HOME}/"></head><body><a href="${HOME}/">${esc(title)}</a></body></html>`);
  } catch (e) {
    console.warn('[run]', e.message);
    res.setHeader('location', `${HOME}/`);
    return res.status(302).end();
  }
}
