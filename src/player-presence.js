export function createPlayerPresence({ makeAvatar, root, label }) {
  const id = crypto.randomUUID();
  const peers = new Map();
  let next = 0;
  let pending = false;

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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, ...player }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Presence unavailable');
      const { players } = await response.json();
      const present = new Set(players.map((peer) => peer.id));
      for (const peerId of peers.keys()) if (!present.has(peerId)) remove(peerId);
      for (const peer of players) {
        let view = peers.get(peer.id);
        if (!view || view.target.shirt !== peer.shirt) {
          if (view) remove(peer.id);
          const avatar = makeAvatar(peer.shirt);
          avatar.group.position.set(peer.x, 0, peer.z);
          root.add(avatar.group);
          view = { avatar, target: peer };
          peers.set(peer.id, view);
        }
        view.target = peer;
      }
      if (label) label.textContent = `${players.length} nearby`;
    } catch {
      for (const peerId of peers.keys()) remove(peerId);
      if (label) label.textContent = 'Presence unavailable';
    } finally {
      pending = false;
    }
  }

  return {
    update(t, dt, player) {
      if (!pending && !document.hidden && t >= next) {
        next = t + 1.5;
        refresh(player);
      }
      const blend = Math.min(1, dt * 8);
      for (const { avatar, target } of peers.values()) {
        const { position, rotation } = avatar.group;
        position.x += (target.x - position.x) * blend;
        position.z += (target.z - position.z) * blend;
        rotation.y += Math.atan2(Math.sin(target.yaw - rotation.y), Math.cos(target.yaw - rotation.y)) * blend;
      }
    },
  };
}
