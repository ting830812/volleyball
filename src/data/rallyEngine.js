// Universal 3D Volleyball Rally Compiler & Evaluator
// Converts compact semantic rally definitions (events + touches + rotations)
// into full physically accurate ballistic ball trajectories and 12-player
// articulated 3D locomotion + action choreography.

export const ZONE_BASE_POS = {
  // Left team faces +X (net at x=0); far side = -Z, near/foreground = +Z
  left: {
    1: [-6.4, 2.9],   // Back-Right (near/foreground)
    2: [-1.4, 3.0],   // Front-Right (near/foreground)
    3: [-1.2, 0.0],   // Front-Center
    4: [-1.4, -3.0],  // Front-Left (far)
    5: [-6.4, -2.9],  // Back-Left (far)
    6: [-6.6, 0.0],   // Back-Center
  },
  // Right team faces -X (net at x=0); far side = -Z, near/foreground = +Z
  right: {
    1: [6.4, -2.9],   // Back-Right (far)
    2: [1.4, -3.0],   // Front-Right (far)
    3: [1.2, 0.0],    // Front-Center
    4: [1.4, 3.0],    // Front-Left (near/foreground)
    5: [6.4, 2.9],    // Back-Left (near/foreground)
    6: [6.6, 0.0],    // Back-Center
  },
};

const TYPE_COLORS = {
  toss: 0xfbbf24,
  serve: 0xf97316,
  jump_serve: 0xf97316,
  pass: 0x38bdf8,
  receive: 0x38bdf8,
  set: 0x22d3ee,
  jump_set: 0x22d3ee,
  spike: 0xef4444,
  kill: 0xf43f5e,
  tip: 0xa855f7,
  freeball: 0x60a5fa,
  dig: 0xf59e0b,
  dive_dig: 0xf59e0b,
  block: 0x10b981,
  block_kill: 0x10b981,
  block_touch: 0x34d399,
  net: 0x94a3b8,
  ceiling: 0xfbbf24,
  dead: 0x64748b,
  score: 0x10b981,
  error: 0xf43f5e,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(u) {
  return u * u * (3 - 2 * u);
}

/**
 * Compile a compact rally spec into a full playable rally object with:
 * - zonesByPlayer: { [playerId]: 1..6 }
 * - ballSegments: exact projectile arcs
 * - playerTracks: keyframed (t, x, z, y, pose) for all 12 players
 * - events: UI play-by-play timeline markers
 */
export function compileRally(spec, rosterMap) {
  const {
    id,
    setLabel,
    matchStartSec,
    scoreBefore,
    scoreAfter,
    serverTeam,
    serverId,
    winnerTeam,
    clipUrl,
    youtubeUrl,
    summary,
    playByPlayRaw,
    rotations, // { left: [z1..z6], right: [z1..z6] }
    touches,   // ordered array of touch / ball waypoint nodes
  } = spec;

  // Map playerId -> { team, zone, basePos }
  const zonesByPlayer = {};
  const playerMeta = {};
  for (const team of ['left', 'right']) {
    rotations[team].forEach((pid, idx) => {
      const zone = idx + 1;
      zonesByPlayer[pid] = zone;
      const [bx, bz] = ZONE_BASE_POS[team][zone];
      playerMeta[pid] = { team, zone, bx, bz };
    });
  }

  const allPlayerIds = [...rotations.left, ...rotations.right];

  // ===== 1. BUILD BALL SEGMENTS =====
  const ballSegments = [];
  const firstTouch = touches[0];
  const serveSign = serverTeam === 'left' ? -1 : 1; // left serves from -X, right from +X

  // Pre-serve toss (0.00 -> firstTouch.t)
  const serveT = firstTouch.t;
  const [sx, sy, sz] = firstTouch.pos;
  ballSegments.push({
    name: 'serve_toss',
    type: 'toss',
    color: TYPE_COLORS.toss,
    t0: 0.0,
    t1: serveT,
    startPos: [sx + serveSign * 0.06, Math.max(1.25, sy - 0.9), sz],
    endPos: [sx, sy, sz],
    g: 7.5,
    spin: [0, 0, 2],
  });

  // Connect consecutive touches with projectile arcs
  for (let i = 0; i < touches.length - 1; i++) {
    const a = touches[i];
    const b = touches[i + 1];
    const type = a.segType || a.action || 'pass';
    const dt = Math.max(0.08, b.t - a.t);
    const dx = b.pos[0] - a.pos[0];

    let g = a.g;
    if (g == null) {
      if (type === 'serve') g = 6.2;
      else if (type === 'jump_serve') g = 8.5;
      else if (type === 'spike' || type === 'kill') g = 9.81;
      else if (type === 'block_kill') g = 11.5;
      else if (type === 'dead' && dt > 0.35 && a.pos[1] < 0.25 && b.pos[1] < 0.25) g = 6.0;
      else g = 9.81;
    }

    // Spin vector
    let spin = [0, 0, -4];
    if (type === 'spike' || type === 'kill') spin = [dx > 0 ? 8 : -8, 0, dx > 0 ? -20 : 20];
    else if (type === 'serve') spin = [0, 1.2, dx > 0 ? -3 : 3];
    else if (type === 'jump_serve') spin = [0, 0, dx > 0 ? -16 : 16];
    else if (type === 'set' || type === 'jump_set') spin = [1.5, 0, -2];
    else if (type === 'dead') spin = [-4, 2, -6];

    ballSegments.push({
      name: `seg_${i}_${type}`,
      type,
      color: TYPE_COLORS[type] ?? 0x38bdf8,
      t0: a.t,
      t1: b.t,
      startPos: [...a.pos],
      endPos: [...b.pos],
      g,
      spin,
      floatWobble: type === 'serve' ? 0.055 : 0,
    });
  }

  // Final bounce / roll tail after last touch so dead ball finishes naturally
  const lastTouch = touches[touches.length - 1];
  const prevTouch = touches[Math.max(0, touches.length - 2)];
  const endDirX = lastTouch.pos[0] - prevTouch.pos[0];
  const endDirZ = lastTouch.pos[2] - prevTouch.pos[2];
  const endLen = Math.hypot(endDirX, endDirZ) || 1;
  const ux = endDirX / endLen;
  const uz = endDirZ / endLen;

  const b1Start = [...lastTouch.pos];
  const bounce1Dur = lastTouch.pos[1] > 0.35 ? 0.55 : 0.48;
  const bounce1Dist = lastTouch.pos[1] > 0.35 ? 2.2 : 1.35;
  const b1End = [
    clamp(b1Start[0] + ux * bounce1Dist, -11.6, 11.6),
    0.11,
    clamp(b1Start[2] + uz * bounce1Dist, -7.2, 7.2),
  ];
  const tBounce1 = +(lastTouch.t + bounce1Dur).toFixed(2);

  ballSegments.push({
    name: 'dead_bounce_1',
    type: 'dead',
    color: TYPE_COLORS.dead,
    t0: lastTouch.t,
    t1: tBounce1,
    startPos: b1Start,
    endPos: b1End,
    g: 9.81,
    spin: [-5, 2, -8],
  });

  const tBounce2 = +(tBounce1 + 0.58).toFixed(2);
  const b2End = [
    clamp(b1End[0] + ux * 0.95, -12.0, 12.0),
    0.11,
    clamp(b1End[2] + uz * 0.95, -7.6, 7.6),
  ];
  ballSegments.push({
    name: 'dead_bounce_2',
    type: 'dead',
    color: TYPE_COLORS.dead,
    t0: tBounce1,
    t1: tBounce2,
    startPos: b1End,
    endPos: b2End,
    g: 5.5,
    spin: [-2, 0, -4],
  });

  const duration = +(tBounce2 + 0.45).toFixed(2);
  ballSegments.push({
    name: 'dead_roll',
    type: 'dead',
    color: TYPE_COLORS.dead,
    t0: tBounce2,
    t1: duration,
    startPos: b2End,
    endPos: [
      clamp(b2End[0] + ux * 0.35, -12.2, 12.2),
      0.11,
      clamp(b2End[2] + uz * 0.35, -7.8, 7.8),
    ],
    g: 1.0,
    spin: [-1, 0, -1],
  });

  const scoreChangeTime = lastTouch.pos[1] <= 0.25 ? lastTouch.t : tBounce1;

  // ===== 2. BUILD UI EVENTS =====
  const events = [];
  const featuredSet = new Set();

  touches.forEach((tc, idx) => {
    if (tc.playerId) featuredSet.add(tc.playerId);
    if (tc.blockers) tc.blockers.forEach((b) => featuredSet.add(b));
    if (tc.defenderId) featuredSet.add(tc.defenderId);
    if (tc.hideEvent) return;

    const absSec = matchStartSec + tc.t;
    const m = Math.floor(absSec / 60);
    const s = Math.floor(absSec % 60);
    const matchLabel = tc.matchLabel || `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

    events.push({
      id: `ev_${idx}`,
      t: tc.t,
      matchLabel,
      playerId: tc.playerId || tc.defenderId || serverId,
      team: tc.team || (tc.playerId && playerMeta[tc.playerId]?.team) || winnerTeam,
      tag: tc.tag || actionToTag(tc.action),
      tagType: tc.tagType || actionToTagType(tc.action),
      headline: tc.headline || buildDefaultHeadline(tc, rosterMap),
      detail: tc.detail || tc.headline || '',
      impactPos: [...tc.pos],
    });
  });

  // ===== 3. COMPILE 12-PLAYER 3D CHOREOGRAPHY =====
  const rawKeys = {};
  for (const pid of allPlayerIds) {
    rawKeys[pid] = [];
  }

  function addKey(pid, key) {
    if (!rawKeys[pid]) return;
    rawKeys[pid].push({
      t: clamp(key.t, 0, duration),
      x: key.x,
      z: key.z,
      y: key.y ?? 0,
      pose: key.pose || 'ready',
      priority: key.priority ?? 1,
    });
  }

  // 3A. Initial standing positions at t = 0
  for (const pid of allPlayerIds) {
    const meta = playerMeta[pid];
    if (pid === serverId) {
      // Server starts behind baseline aligned with serve contact!
      const [fx, , fz] = firstTouch.pos;
      const isLeft = meta.team === 'left';
      // Offset right-hand server slightly behind contact point
      const sx0 = isLeft ? fx - 0.35 : fx + 0.35;
      const sz0 = isLeft ? fz - 0.14 : fz + 0.14;
      addKey(pid, { t: 0.0, x: sx0, z: sz0, y: 0, pose: 'serve_toss', priority: 10 });
    } else {
      // Serve-receive team drops slightly deeper into receive formation
      let x = meta.bx;
      let z = meta.bz;
      if (meta.team !== serverTeam && meta.zone !== 3) {
        x = meta.team === 'left' ? Math.min(x, -3.2) : Math.max(x, 3.2);
      }
      addKey(pid, { t: 0.0, x, z, y: 0, pose: 'ready', priority: 1 });
    }
  }

  // 3B. Generate exact biomechanical keyframes for every touch, blocker, & defender!
  for (let i = 0; i < touches.length; i++) {
    const tc = touches[i];
    const prev = i > 0 ? touches[i - 1] : null;
    const next = i < touches.length - 1 ? touches[i + 1] : null;
    const pid = tc.playerId;

    if (pid && playerMeta[pid]) {
      const meta = playerMeta[pid];
      const isLeft = meta.team === 'left';
      const [bx, by, bz] = tc.pos;
      const act = tc.action;

      if (act === 'serve' || act === 'jump_serve') {
        const isJump = act === 'jump_serve';
        const px = isLeft ? bx - 0.22 : bx + 0.22;
        const pz = isLeft ? bz - 0.15 : bz + 0.15;
        addKey(pid, { t: Math.max(0.05, tc.t - 0.18), x: isLeft ? px - 0.45 : px + 0.45, z: pz, y: 0, pose: 'serve_toss', priority: 10 });
        addKey(pid, { t: tc.t, x: px, z: pz, y: isJump ? 0.52 : 0.10, pose: 'serve_hit', priority: 10 });
        addKey(pid, { t: tc.t + 0.42, x: isLeft ? px + 0.65 : px - 0.65, z: pz, y: 0, pose: 'approach', priority: 6 });
        addKey(pid, { t: tc.t + 1.85, x: meta.bx, z: meta.bz, y: 0, pose: 'ready', priority: 3 });
      } else if (act === 'receive' || act === 'pass' || act === 'dig' || act === 'dive_dig' || act === 'freeball') {
        // Compute incoming direction from previous touch -> place player 0.58-0.65m BEHIND contact
        // so the ball hits cleanly on their extended forearms/wrists (NEVER chest or head)!
        const srcX = prev ? prev.pos[0] : (isLeft ? 6 : -6);
        const srcZ = prev ? prev.pos[2] : 0;
        const vx = srcX - bx;
        const vz = srcZ - bz;
        const len = Math.hypot(vx, vz) || 1;
        const fx = vx / len;
        const fz = vz / len;

        const isLow = act === 'dive_dig' || by < 0.72;
        const isDig = act === 'dig' || by < 0.96;
        const offset = isLow ? 0.66 : isDig ? 0.60 : 0.58;
        const pose = isLow ? 'dig_low' : isDig ? 'dig_step' : 'receive';

        const px = bx - fx * offset;
        const pz = bz - fz * offset;

        addKey(pid, { t: tc.t - 0.30, x: px, z: pz, y: 0, pose, priority: 9 });
        addKey(pid, { t: tc.t, x: px, z: pz, y: 0, pose, priority: 10 });
        addKey(pid, { t: tc.t + 0.22, x: px, z: pz, y: 0, pose, priority: 8 });
      } else if (act === 'set' || act === 'jump_set') {
        const isJump = act === 'jump_set' || by > 2.38;
        const jumpY = isJump ? clamp(by - 2.12, 0.22, 0.55) : 0.08;
        const px = isLeft ? bx - 0.14 : bx + 0.14;
        const pz = bz;
        if (isJump) {
          addKey(pid, { t: tc.t - 0.24, x: px, z: pz, y: 0.02, pose: 'jump_set', priority: 9 });
        } else {
          addKey(pid, { t: tc.t - 0.28, x: px, z: pz, y: 0, pose: 'set', priority: 9 });
        }
        addKey(pid, { t: tc.t, x: px, z: pz, y: jumpY, pose: isJump ? 'jump_set' : 'set', priority: 10 });
        addKey(pid, { t: tc.t + 0.34, x: px, z: pz, y: 0, pose: 'ready', priority: 7 });
      } else if (act === 'spike' || act === 'kill' || act === 'tip') {
        // Right-hand attacker: approach -> load -> jump & smash right palm onto ball!
        const jumpY = clamp(by - 2.15, 0.35, 0.85);
        // Compute exact body offset so anatomical RIGHT hand contacts (bx, by, bz)
        const yaw = isLeft ? (bz < 0 ? 0.96 : 1.96) : (bz < 0 ? -0.96 : -1.96);
        const handWx = (-0.20) * Math.cos(yaw) + (0.16) * Math.sin(yaw);
        const handWz = -(-0.20) * Math.sin(yaw) + (0.16) * Math.cos(yaw);
        const px = bx - handWx;
        const pz = bz - handWz;

        const appX = isLeft ? Math.min(px - 2.2, -3.2) : Math.max(px + 2.2, 3.2);
        const appZ = clamp(pz + (bz < 0 ? -0.55 : 0.55), -4.3, 4.3);

        addKey(pid, { t: tc.t - 1.15, x: appX, z: appZ, y: 0, pose: 'approach', priority: 6 });
        addKey(pid, { t: tc.t - 0.30, x: px + (isLeft ? -0.35 : 0.35), z: pz, y: 0.04, pose: 'spike_load', priority: 9 });
        addKey(pid, { t: tc.t, x: px, z: pz, y: jumpY, pose: 'spike_hit', priority: 10 });
        addKey(pid, { t: tc.t + 0.40, x: px + (isLeft ? 0.14 : -0.14), z: pz, y: 0, pose: 'ready', priority: 8 });
      } else if (act === 'block_kill' || act === 'block_touch' || act === 'block') {
        const px = isLeft ? -0.55 : 0.55;
        const pz = clamp(bz, -4.1, 4.1);
        const jumpY = clamp(by - 2.12, 0.35, 0.72);
        addKey(pid, { t: tc.t - 0.30, x: px, z: pz, y: 0.02, pose: 'block', priority: 9 });
        addKey(pid, { t: tc.t, x: px, z: pz, y: jumpY, pose: 'block', priority: 10 });
        addKey(pid, { t: tc.t + 0.38, x: px, z: pz, y: 0, pose: 'ready', priority: 8 });
      }
    }

    // Synchronized Opponent Blockers jumping at the net during a spike/tip!
    if (tc.blockers && tc.blockers.length > 0) {
      const [bx, by, bz] = tc.pos;
      tc.blockers.forEach((bId, bIdx) => {
        const bMeta = playerMeta[bId];
        if (!bMeta) return;
        const bX = bMeta.team === 'left' ? -0.55 : 0.55;
        const zSpread = tc.blockers.length === 2 ? (bIdx === 0 ? -0.38 : 0.38) : 0;
        const bZ = clamp(bz + zSpread, -4.1, 4.1);
        const jumpY = clamp(by - 2.30, 0.40, 0.65);

        addKey(bId, { t: tc.t - 0.90, x: bX + (bMeta.team === 'left' ? -0.35 : 0.35), z: clamp(bZ * 0.85, -3.8, 3.8), y: 0, pose: 'ready', priority: 6 });
        addKey(bId, { t: tc.t - 0.25, x: bX, z: bZ, y: 0.02, pose: 'block', priority: 9 });
        addKey(bId, { t: tc.t + 0.06, x: bX, z: bZ, y: jumpY, pose: 'block', priority: 10 });
        addKey(bId, { t: tc.t + 0.44, x: bX + (bMeta.team === 'left' ? -0.1 : 0.1), z: bZ, y: 0, pose: 'ready', priority: 8 });
      });
    }

    // Optional defender who dives/crouches trying (and failing) to save a kill/ace!
    if (tc.defenderId && playerMeta[tc.defenderId]) {
      const dId = tc.defenderId;
      const [bx, , bz] = tc.pos;
      const srcX = prev ? prev.pos[0] : 0;
      const srcZ = prev ? prev.pos[2] : 0;
      const vx = srcX - bx;
      const vz = srcZ - bz;
      const len = Math.hypot(vx, vz) || 1;
      const offset = 0.68;
      const px = bx - (vx / len) * offset;
      const pz = bz - (vz / len) * offset;

      addKey(dId, { t: tc.t - 0.28, x: px, z: pz, y: 0, pose: 'dig_low', priority: 9 });
      addKey(dId, { t: tc.t, x: px, z: pz, y: 0, pose: 'dig_low', priority: 10 });
      addKey(dId, { t: tc.t + 0.35, x: px, z: pz, y: 0, pose: 'dig_low', priority: 8 });
      addKey(dId, { t: tc.t + 0.85, x: px, z: pz, y: 0, pose: 'dejected', priority: 7 });
    }

    // Subtle off-ball court shift for teammates not directly touching at this moment
    const busyNow = new Set([pid, ...(tc.blockers || []), tc.defenderId].filter(Boolean));
    for (const otherId of allPlayerIds) {
      if (busyNow.has(otherId)) continue;
      const m = playerMeta[otherId];
      // Shift gently toward ball X/Z while staying near home zone
      const shiftX = m.bx + clamp((tc.pos[0] - m.bx) * 0.08, -0.8, 0.8);
      const shiftZ = m.bz + clamp((tc.pos[2] - m.bz) * 0.14, -0.85, 0.85);
      addKey(otherId, { t: tc.t, x: shiftX, z: shiftZ, y: 0, pose: 'ready', priority: 1 });
    }
  }

  // 3C. Post-point celebration for winner team & idle/dejected for losing team
  const celebStart = Math.min(duration - 0.45, scoreChangeTime + 0.12);
  for (const pid of allPlayerIds) {
    const m = playerMeta[pid];
    const isWin = m.team === winnerTeam;
    const huddleX = m.team === 'left' ? -3.2 : 3.2;
    const tx = m.bx * 0.55 + huddleX * 0.45;
    const tz = m.bz * 0.55;
    if (isWin) {
      addKey(pid, { t: celebStart, x: tx, z: tz, y: 0.20, pose: 'celebrate', priority: 5 });
      addKey(pid, { t: duration, x: tx, z: tz, y: 0.0, pose: 'celebrate', priority: 5 });
    } else {
      addKey(pid, { t: duration, x: m.bx * 0.85, z: m.bz * 0.85, y: 0.0, pose: 'idle', priority: 2 });
    }
  }

  // 3D. Clean, sort, and deduplicate overlapping keyframes (higher priority wins within 0.35s)
  const playerTracks = {};
  for (const pid of allPlayerIds) {
    const sorted = rawKeys[pid].sort((a, b) => a.t - b.t || b.priority - a.priority);
    const cleaned = [];
    for (const k of sorted) {
      if (cleaned.length === 0) {
        cleaned.push(k);
        continue;
      }
      const last = cleaned[cleaned.length - 1];
      if (k.t - last.t < 0.22) {
        // Keep higher-priority keyframe when two keys sit close together
        if (k.priority > last.priority) {
          cleaned[cleaned.length - 1] = k;
        }
      } else {
        cleaned.push(k);
      }
    }
    playerTracks[pid] = cleaned;
  }

  return {
    id,
    setLabel,
    title: `${setLabel} · 第 ${id} 球`,
    matchStartSec,
    duration,
    scoreBefore,
    scoreAfter,
    scoreChangeTime,
    serverTeam,
    serverId,
    winnerTeam,
    clipUrl,
    youtubeUrl,
    summary,
    playByPlayRaw,
    rotations,
    zonesByPlayer,
    featuredPlayers: Array.from(featuredSet),
    events,
    ballSegments,
    playerTracks,
  };
}

/**
 * Evaluate exact 3D position, velocity, and metadata of the volleyball at time t.
 */
export function evaluateBallAtTime(rally, t) {
  const clampedT = Math.max(0, Math.min(rally.duration, t));
  const segs = rally.ballSegments;
  let seg = segs[segs.length - 1];
  for (let i = 0; i < segs.length; i++) {
    if (clampedT <= segs[i].t1 || i === segs.length - 1) {
      seg = segs[i];
      break;
    }
  }

  const dt = Math.max(0, clampedT - seg.t0);
  const T = Math.max(0.0001, seg.t1 - seg.t0);
  const u = Math.min(1, dt / T);

  const [x0, y0, z0] = seg.startPos;
  const [x1, y1, z1] = seg.endPos;
  const g = seg.g ?? 9.81;

  const vx = (x1 - x0) / T;
  const vz = (z1 - z0) / T;
  const vy0 = (y1 - y0 + 0.5 * g * T * T) / T;

  let x = x0 + vx * dt;
  let y = y0 + vy0 * dt - 0.5 * g * dt * dt;
  let z = z0 + vz * dt;

  if (seg.floatWobble) {
    const env = Math.sin(u * Math.PI);
    z += Math.sin(u * Math.PI * 3.5) * seg.floatWobble * env;
    y += Math.cos(u * Math.PI * 2.5) * (seg.floatWobble * 0.5) * env;
  }

  y = Math.max(0.105, y);

  const vy = vy0 - g * dt;
  const speedMs = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const speedKmh = speedMs * 3.6;

  return { x, y, z, vx, vy, vz, speedMs, speedKmh, segment: seg, u };
}

/**
 * Evaluate a player's 3D position, jump height, and current action pose at time t.
 */
export function evaluatePlayerAtTime(rally, playerId, t) {
  const track = rally.playerTracks[playerId];
  if (!track || track.length === 0) {
    return { x: 0, y: 0, z: 0, pose: 'idle', posePhase: 0 };
  }

  const clampedT = Math.max(0, Math.min(rally.duration, t));
  if (clampedT <= track[0].t) {
    return { x: track[0].x, y: track[0].y, z: track[0].z, pose: track[0].pose, posePhase: 0 };
  }

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (clampedT >= a.t && clampedT <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const u = (clampedT - a.t) / span;
      const s = smoothstep(u);

      const x = a.x + (b.x - a.x) * s;
      const z = a.z + (b.z - a.z) * s;

      let y;
      if (b.y > a.y && a.y <= 0.08) {
        const jumpEase = 1 - Math.pow(1 - u, 2);
        y = a.y + (b.y - a.y) * jumpEase;
      } else if (a.y > b.y && b.y <= 0.08) {
        const fallEase = u * u;
        y = a.y + (b.y - a.y) * fallEase;
      } else {
        y = a.y + (b.y - a.y) * s;
      }

      const pose = u > 0.45 ? b.pose : a.pose;
      return { x, y, z, pose, posePhase: u };
    }
  }

  const last = track[track.length - 1];
  return { x: last.x, y: last.y, z: last.z, pose: last.pose, posePhase: 1 };
}

export function formatMatchTime(rally, t) {
  const total = rally.matchStartSec + t;
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const secStr = secs.toFixed(1).padStart(4, '0');
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${secStr}`;
}

function actionToTag(action) {
  const map = {
    serve: '發球',
    jump_serve: '跳發',
    receive: '接發',
    pass: '起球',
    set: '舉球',
    jump_set: '跳舉',
    spike: '扣球',
    kill: '扣殺得分',
    tip: '吊球/處理',
    freeball: '送嗆司',
    dig: '防起',
    dive_dig: '飛撲神救',
    block_kill: '攔網得分',
    block_touch: '有效攔起',
    net: '觸網失誤',
    ceiling: '擊中天花板',
    error: '失誤死球',
    score: '落地得分',
  };
  return map[action] || '觸球';
}

function actionToTagType(action) {
  if (action === 'serve' || action === 'jump_serve') return 'serve';
  if (action === 'receive' || action === 'pass' || action === 'freeball') return 'pass';
  if (action === 'set' || action === 'jump_set') return 'set';
  if (action === 'spike' || action === 'tip') return 'spike';
  if (action === 'kill' || action === 'error' || action === 'net') return 'kill';
  if (action === 'dig' || action === 'dive_dig' || action === 'ceiling') return 'dig';
  if (action === 'block_kill' || action === 'block_touch' || action === 'score') return 'score';
  return 'pass';
}

function buildDefaultHeadline(tc, rosterMap) {
  const name = tc.playerId && rosterMap?.[tc.playerId]?.name ? rosterMap[tc.playerId].name : '';
  return `${name} ${actionToTag(tc.action)}`.trim();
}
