// Dynamically computes per-player Fun Facts & pairwise chemistry across all loaded sets:
// 1) Left vs Right court win rate & avg score per set (aligned 100% with seasonStats bySet)
// 2) Pairwise Teammate sets & win rate (plus chemistry avg score)
// 3) Pairwise Adjacent-in-rotation ("站隔壁", ±1 in 1->6 wheel = physically adjacent 100% of set) sets & win rate
// 4) Pairwise Opponent ("當對手 / 宿敵") sets & win rate

import { matchCatalog } from './matches.js';

function calcWinRate(w, l) {
  return w + l > 0 ? (w / (w + l)) * 100 : null;
}

export function computeAllFunFacts(seasonData) {
  const playerById = new Map();
  const setScoreMap = new Map();

  for (const p of seasonData.players) {
    playerById.set(p.id, p);
    for (const s of p.bySet) {
      setScoreMap.set(`${p.id}|${s.date}|${s.setNum}`, s.advancedScore);
    }
  }

  // Pairwise accumulators keyed by `${p1}|${p2}`
  const pairMap = new Map();
  const sameDaySets = new Map(); // pid -> Set(date)

  function getPair(p1, p2) {
    const key = `${p1}|${p2}`;
    let rec = pairMap.get(key);
    if (!rec) {
      rec = {
        tmW: 0, tmL: 0, tmD: 0, tmN: 0, scoreSum: 0,
        adW: 0, adL: 0, adD: 0, adN: 0,
        opW: 0, opL: 0, opD: 0, opN: 0,
      };
      pairMap.set(key, rec);
    }
    return rec;
  }

  // Walk every loaded set from matchCatalog
  for (const dateGroup of matchCatalog.getDates()) {
    for (const entry of dateGroup.sets) {
      const rawRallies = entry._rawRallies || entry.rallies || [];
      if (!rawRallies.length) continue;
      const rot0 = rawRallies[0]?.rotations;
      if (!rot0 || !Array.isArray(rot0.left) || !Array.isArray(rot0.right)) continue;
      if (rot0.left.length !== 6 || rot0.right.length !== 6) continue;

      const dt = entry.date;
      const sn = entry.setNumber;
      const fl = entry.finalScore?.left ?? 0;
      const fr = entry.finalScore?.right ?? 0;
      const resL = fl > fr ? 'w' : fl < fr ? 'l' : 'd';
      const resR = fl < fr ? 'w' : fl > fr ? 'l' : 'd';

      const L = rot0.left;
      const R = rot0.right;

      for (const pid of [...L, ...R]) {
        if (!sameDaySets.has(pid)) sameDaySets.set(pid, new Set());
        sameDaySets.get(pid).add(dt);
      }

      // Teammates & wheel-adjacent neighbors
      for (const [side, res] of [[L, resL], [R, resR]]) {
        for (let i = 0; i < 6; i++) {
          const p1 = side[i];
          const p1Score = setScoreMap.get(`${p1}|${dt}|${sn}`) ?? 0;
          for (let j = 0; j < 6; j++) {
            if (i === j) continue;
            const p2 = side[j];
            const rec = getPair(p1, p2);
            rec.tmN += 1;
            if (res === 'w') rec.tmW += 1;
            else if (res === 'l') rec.tmL += 1;
            else rec.tmD += 1;
            rec.scoreSum += p1Score;

            const diff = (j - i + 6) % 6;
            if (diff === 1 || diff === 5) {
              rec.adN += 1;
              if (res === 'w') rec.adW += 1;
              else if (res === 'l') rec.adL += 1;
              else rec.adD += 1;
            }
          }
        }
      }

      // Opponents
      for (const p1 of L) {
        for (const p2 of R) {
          const rec1 = getPair(p1, p2);
          rec1.opN += 1;
          if (resL === 'w') rec1.opW += 1;
          else if (resL === 'l') rec1.opL += 1;
          else rec1.opD += 1;

          const rec2 = getPair(p2, p1);
          rec2.opN += 1;
          if (resR === 'w') rec2.opW += 1;
          else if (resR === 'l') rec2.opL += 1;
          else rec2.opD += 1;
        }
      }
    }
  }

  // Assemble per-player summary map
  const result = new Map();

  for (const p of seasonData.players) {
    // 1) Left vs Right splits straight from p.bySet (100% consistent with header W-L-D)
    const left = { w: 0, l: 0, d: 0, n: 0, scoreSum: 0 };
    const right = { w: 0, l: 0, d: 0, n: 0, scoreSum: 0 };
    for (const s of p.bySet) {
      const target = s.team === '左隊' ? left : right;
      target.n += 1;
      target.scoreSum += s.advancedScore;
      if (s.result === '勝') target.w += 1;
      else if (s.result === '敗') target.l += 1;
      else target.d += 1;
    }
    left.wr = calcWinRate(left.w, left.l);
    left.avg = left.n > 0 ? Math.round((left.scoreSum / left.n) * 100) / 100 : null;
    right.wr = calcWinRate(right.w, right.l);
    right.avg = right.n > 0 ? Math.round((right.scoreSum / right.n) * 100) / 100 : null;

    // 2) Pairwise relations with all peers who appeared in at least 1 shared set (teammate or opponent)
    const relations = [];
    const pDays = sameDaySets.get(p.id) || new Set();
    for (const other of seasonData.players) {
      if (other.id === p.id) continue;
      const rec = pairMap.get(`${p.id}|${other.id}`);
      if (!rec || (rec.tmN === 0 && rec.opN === 0)) continue;
      const oDays = sameDaySets.get(other.id) || new Set();
      let sharedDays = 0;
      for (const dt of pDays) {
        if (oDays.has(dt)) sharedDays += 1;
      }
      relations.push({
        id: other.id,
        name: other.name,
        rank: other.rank,
        sameDays: sharedDays,
        tmW: rec.tmW,
        tmL: rec.tmL,
        tmD: rec.tmD,
        tmN: rec.tmN,
        tmWr: calcWinRate(rec.tmW, rec.tmL),
        avgWith: rec.tmN > 0 ? Math.round((rec.scoreSum / rec.tmN) * 100) / 100 : null,
        adW: rec.adW,
        adL: rec.adL,
        adD: rec.adD,
        adN: rec.adN,
        adWr: calcWinRate(rec.adW, rec.adL),
        opW: rec.opW,
        opL: rec.opL,
        opD: rec.opD,
        opN: rec.opN,
        opWr: calcWinRate(rec.opW, rec.opL),
      });
    }

    result.set(p.id, { left, right, relations });
  }

  return result;
}
