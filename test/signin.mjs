// The sign-in window of a framed BaseCity (src/signin.js): only a BaseCity page may have opened it.
import assert from 'node:assert/strict';
const { claimOf } = await import('../src/signin.js');
const CLAIM = 'a'.repeat(64);
const store = () => { const m = new Map(); return { m, setItem: (k, v) => m.set(k, v), getItem: (k) => m.get(k) ?? null, removeItem: (k) => m.delete(k) }; };
const here = (hash = '') => ({ origin: 'https://www.basecity.space', hash });
const ours = { location: { origin: 'https://www.basecity.space' } };
const theirs = { get location() { return { get origin() { throw new Error('SecurityError'); } }; } }; // another site's page

const s1 = store();
assert.equal(claimOf({ location: here(`#claim=${CLAIM}`), opener: ours, storage: s1 }), CLAIM, 'opened by a BaseCity page');
assert.equal(claimOf({ location: here(''), opener: null, storage: s1 }), CLAIM, 'kept while it is away at x.com');
assert.equal(claimOf({ location: here(`#claim=${CLAIM}`), opener: theirs, storage: store() }), '', 'opened by another site: no claim');
assert.equal(claimOf({ location: here(`#claim=${CLAIM}`), opener: null, storage: store() }), '', 'opened from a link: no claim');
assert.equal(claimOf({ location: here(`#claim=${CLAIM}`), opener: { location: { origin: 'https://evil.example' } }, storage: store() }), '');
assert.equal(claimOf({ location: here('#claim=xyz'), opener: ours, storage: store() }), '', 'not a claim this page makes');
const s2 = store(); s2.m.set('basecity:signin:claim', 'nope');
assert.equal(claimOf({ location: here(''), opener: null, storage: s2 }), '');
const blocked = { setItem() { throw new Error('blocked'); }, getItem() { throw new Error('blocked'); } };
assert.equal(claimOf({ location: here(`#claim=${CLAIM}`), opener: ours, storage: blocked }), CLAIM, 'storage blocked: this load only');
assert.equal(claimOf({ location: here(''), opener: null, storage: blocked }), '');
console.log('signin: ok');
