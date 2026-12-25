import * as THREE from 'three';

// Other players in the city: where they are, their name and crew over their head, their gm, and a sword
// icon while they fight. Someone in the Rift is off the map, so they aren't drawn.
function nameTag(name, crew) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  const text = `${crew ? `[${crew}] ` : ''}${name || 'Builder'}`;
  g.font = '700 28px Inter, sans-serif';
  const w = Math.min(248, g.measureText(text).width + 24);
  g.fillStyle = 'rgba(13,14,17,0.78)';
  g.beginPath(); g.roundRect((256 - w) / 2, 10, w, 44, 10); g.fill();
  g.fillStyle = crew ? '#7db1ff' : '#ffffff';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 33, 236);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(2.4, 0.6, 1);
  s.position.set(0, 2.75, 0);
  s.renderOrder = 5;
  return s;
}

function bubble(text, color) {
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = color; g.beginPath(); g.roundRect(8, 6, 112, 46, 14); g.fill();
  g.fillStyle = '#fff'; g.font = '900 28px Inter, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 30);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(1.1, 0.55, 1);
  s.position.set(0, 3.35, 0);
  s.visible = false;
  return s;
}

export function createPlayerPresence({ makeAvatar, root, label, getPass = () => '' }) {
  const id = crypto.randomUUID();
  const peers = new Map();
  let next = 0;
  let pending = false;
  let count = 0;

  function remove(peerId) {
    const avatar = peers.get(peerId).avatar;
    root.remove(avatar.group);
    // Avatar meshes can reuse materials and geometries with the local builder.
    peers.delete(peerId);
  }

  async function refresh(player) {
    pending = true;
    try {
      const response = await fetch('/api/city-presence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(getPass() ? { 'x-game-pass': getPass() } : {}) },
        body: JSON.stringify({ id, ...player }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Presence unavailable');
      const { players } = await response.json();
      const present = new Set(players.map((peer) => peer.id));
      for (const peerId of peers.keys()) if (!present.has(peerId)) remove(peerId);
      for (const peer of players) {
        let view = peers.get(peer.id);
        if (!view || view.target.shirt !== peer.shirt || view.target.name !== peer.name || view.target.crew !== peer.crew) {
          if (view) remove(peer.id);
          const avatar = makeAvatar(peer.shirt);
          avatar.group.position.set(peer.x, 0, peer.z);
          const tag = nameTag(peer.name, peer.crew);
          const gm = bubble('gm', '#0052ff');
          const fight = bubble('⚔', '#e11d48');
          avatar.group.add(tag, gm, fight);
          root.add(avatar.group);
          view = { avatar, target: peer, gm, fight, gmUntil: 0, seenAct: peer.actAt };
          peers.set(peer.id, view);
        }
        if (peer.act === 1 && peer.actAt !== view.seenAct) view.gmUntil = performance.now() + 2600;
        view.seenAct = peer.actAt;
        view.target = peer;
      }
      count = players.length;
      if (label) label.textContent = count ? `${count} nearby` : 'Just you';
    } catch {
      for (const peerId of peers.keys()) remove(peerId);
      if (label) label.textContent = 'Offline';
    } finally {
      pending = false;
    }
  }

  return {
    id,
    get count() { return count; },
    update(t, dt, player) {
      if (!pending && !document.hidden && t >= next) {
        next = t + 1.5;
        refresh(player);
      }
      const blend = Math.min(1, dt * 8);
      const now = performance.now();
      for (const view of peers.values()) {
        const { avatar, target } = view;
        const { position, rotation } = avatar.group;
        avatar.group.visible = target.act !== 3;
        position.x += (target.x - position.x) * blend;
        position.z += (target.z - position.z) * blend;
        rotation.y += Math.atan2(Math.sin(target.yaw - rotation.y), Math.cos(target.yaw - rotation.y)) * blend;
        view.gm.visible = now < view.gmUntil;
        view.fight.visible = !view.gm.visible && target.act === 2;
      }
    },
  };
}
