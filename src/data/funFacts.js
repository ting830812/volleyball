// Dynamically computes per-player Fun Facts & pairwise chemistry across all loaded sets:
// 1) Left vs Right court win rate & avg score per set (aligned 100% with seasonStats bySet)
// 2) Pairwise Teammate sets & win rate (plus chemistry avg score)
// 3) Pairwise Adjacent-in-rotation ("站隔壁", ±1 in 1->6 wheel = physically adjacent 100% of set) sets & win rate
// 4) Pairwise Opponent ("當對手 / 宿敵") sets & win rate

import { matchCatalog } from './matches.js';
import { PLAYERS } from './players.js';

function calcWinRate(w, l) {
  return w + l > 0 ? (w / (w + l)) * 100 : null;
}

function clockToSec(lbl) {
  if (!lbl) return 0;
  const parts = String(lbl).trim().split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return 0;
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

/**
 * Dynamically computes league-wide "🏆 趣味統計" across ALL loaded sets & players.
 * Automatically updates whenever new match dates are imported!
 */
export function computeLeagueFunFacts(seasonData) {
  const playerById = new Map(seasonData.players.map((p) => [p.id, p]));

  // ===== 1. COURT STATS (Left vs Right) =====
  let leftWins = 0;
  let rightWins = 0;
  let setDraws = 0;
  let leftPts = 0;
  let rightPts = 0;

  // Pairwise accumulators (unordered key `minId|maxId`)
  const pairTm = new Map();
  const pairAdj = new Map();
  const pairOpp = new Map();
  const playerDates = new Map();

  const ensurePair = (map, key) => {
    let v = map.get(key);
    if (!v) {
      v = { w: 0, l: 0, d: 0, n: 0 };
      map.set(key, v);
    }
    return v;
  };

  // Serve streaks & longest rally
  const serveStreaks = [];
  let longestRally = null;

  for (const dateGroup of matchCatalog.getDates()) {
    for (const entry of dateGroup.sets) {
      const rawRallies = entry._rawRallies || entry.rallies || [];
      if (!rawRallies.length) continue;

      const dt = entry.date;
      const dtLabel = entry.dateLabel;
      const sn = entry.setNumber;
      const fl = entry.finalScore?.left ?? 0;
      const fr = entry.finalScore?.right ?? 0;
      leftPts += fl;
      rightPts += fr;
      const resL = fl > fr ? 'w' : fl < fr ? 'l' : 'd';
      const resR = fl < fr ? 'w' : fl > fr ? 'l' : 'd';
      if (resL === 'w') leftWins += 1;
      else if (resR === 'w') rightWins += 1;
      else setDraws += 1;

      // Pairwise teammate / adjacent / opponent from starting 6v6 rotations
      const rot0 = rawRallies[0]?.rotations;
      if (rot0?.left?.length === 6 && rot0?.right?.length === 6) {
        const L = rot0.left;
        const R = rot0.right;
        for (const pid of [...L, ...R]) {
          if (!playerDates.has(pid)) playerDates.set(pid, new Set());
          playerDates.get(pid).add(dt);
        }
        for (const [side, res] of [[L, resL], [R, resR]]) {
          for (let i = 0; i < 6; i++) {
            for (let j = i + 1; j < 6; j++) {
              const [a, b] = side[i] < side[j] ? [side[i], side[j]] : [side[j], side[i]];
              const key = `${a}|${b}`;
              const tm = ensurePair(pairTm, key);
              tm.n += 1;
              tm[res] += 1;

              const diff = (j - i + 6) % 6;
              if (diff === 1 || diff === 5) {
                const ad = ensurePair(pairAdj, key);
                ad.n += 1;
                ad[res] += 1;
              }
            }
          }
        }
        for (const pL of L) {
          for (const pR of R) {
            const [a, b] = pL < pR ? [pL, pR] : [pR, pL];
            const key = `${a}|${b}`;
            const op = ensurePair(pairOpp, key);
            op.n += 1;
            const resA = pL === a ? resL : resR;
            op[resA] += 1;
          }
        }
      }

      // Per-rally scan: longest rally & serving runs
      let curSrv = null;
      let curCnt = 0;
      let curStartId = 0;
      let curEndId = 0;

      const flushStreak = () => {
        if (curSrv && curCnt > 0) {
          const pl = playerById.get(curSrv);
          serveStreaks.push({
            playerId: curSrv,
            playerName: pl?.name || curSrv,
            count: curCnt,
            date: dt,
            dateLabel: dtLabel,
            setNum: sn,
            setKey: entry.key,
            startRally: curStartId,
            endRally: curEndId,
          });
        }
      };

      for (const r of rawRallies) {
        const durSec = Math.max(0, clockToSec(r.deadTimeLabel) - clockToSec(r.serveTimeLabel));
        const touchesCount = r.touches?.length || 0;
        if (!longestRally || durSec > longestRally.durationSec || (durSec === longestRally.durationSec && touchesCount > longestRally.touchesCount)) {
          longestRally = {
            durationSec: durSec,
            touchesCount,
            date: dt,
            dateLabel: dtLabel,
            setNum: sn,
            setKey: entry.key,
            rallyNum: r.id,
            serveTime: r.serveTimeLabel,
            scoreAfter: `${r.scoreAfter?.left ?? 0}:${r.scoreAfter?.right ?? 0}`,
            winner: r.winnerTeam === 'left' ? '左隊' : '右隊',
            clipUrl: r.clipUrl || '',
            note: r.playByPlayRaw || r.summary || '',
          };
        }

        const wonServe = r.serverTeam === r.winnerTeam;
        if (wonServe) {
          if (r.serverId === curSrv) {
            curCnt += 1;
            curEndId = r.id;
          } else {
            flushStreak();
            curSrv = r.serverId;
            curCnt = 1;
            curStartId = r.id;
            curEndId = r.id;
          }
        } else {
          flushStreak();
          curSrv = null;
          curCnt = 0;
        }
      }
      flushStreak();
    }
  }

  // Per-player Left/Right records from seasonStats bySet
  const lrPlayers = seasonData.players.map((p) => {
    let lw = 0, ll = 0, ld = 0, rw = 0, rl = 0, rd = 0;
    for (const s of p.bySet) {
      if (s.team === '左隊') {
        if (s.result === '勝') lw++;
        else if (s.result === '敗') ll++;
        else ld++;
      } else {
        if (s.result === '勝') rw++;
        else if (s.result === '敗') rl++;
        else rd++;
      }
    }
    const lDec = lw + ll;
    const rDec = rw + rl;
    const lWr = calcWinRate(lw, ll);
    const rWr = calcWinRate(rw, rl);
    return {
      id: p.id,
      name: p.name,
      lw, ll, ld, lDec, lWr,
      rw, rl, rd, rDec, rWr,
      gap: lWr != null && rWr != null ? lWr - rWr : null,
      absGap: lWr != null && rWr != null ? Math.abs(lWr - rWr) : null,
    };
  });

  const pickTiedTop = (arr, scoreFn, desc = true) => {
    if (!arr.length) return [];
    const sorted = [...arr].sort((a, b) => (desc ? scoreFn(b) - scoreFn(a) : scoreFn(a) - scoreFn(b)));
    const best = scoreFn(sorted[0]);
    return sorted.filter((x) => Math.abs(scoreFn(x) - best) < 1e-6);
  };

  const leftEligible = lrPlayers.filter((x) => x.lDec >= 6);
  const rightEligible = lrPlayers.filter((x) => x.rDec >= 6);
  const gapEligible = lrPlayers.filter((x) => x.lDec >= 5 && x.rDec >= 5 && x.absGap != null);

  const court = {
    totalSets: leftWins + rightWins + setDraws,
    leftWins,
    rightWins,
    draws: setDraws,
    leftWr: calcWinRate(leftWins, rightWins),
    rightWr: calcWinRate(rightWins, leftWins),
    leftPts,
    rightPts,
    bestLeft: pickTiedTop(leftEligible, (x) => x.lWr, true),
    bestRight: pickTiedTop(rightEligible, (x) => x.rWr, true),
    biggestGap: pickTiedTop(gapEligible, (x) => x.absGap, true),
  };

  // ===== 2. 5 COMPOSITE SKILL KINGS (min >= 10 effective sets, net score) =====
  const MIN_SKILL_SETS = 10;
  const skillPool = seasonData.players.filter((p) => p.effectiveSets >= MIN_SKILL_SETS);
  const effectiveSkillPool = skillPool.length > 0 ? skillPool : seasonData.players;

  const SKILL_DEFS = [
    {
      key: 'attack',
      icon: '💥',
      title: '攻擊王',
      formula: '攻擊得分 (+1.0) ＋ 攻擊失誤 (-1.0) ＋ 攻擊被攔 (-1.0)',
      calc: (b) => (b.attack_kill || 0) * 1.0 - (b.attack_err || 0) * 1.0 - (b.attack_blocked || 0) * 1.0,
      detail: (b) => `攻得×${b.attack_kill || 0} · 攻失×${b.attack_err || 0} · 被攔×${b.attack_blocked || 0}`,
      tone: 'pos',
    },
    {
      key: 'block',
      icon: '🧱',
      title: '攔網王',
      formula: '攔網封殺 (+1.0) ＋ 有效攔撐 (+0.5)',
      calc: (b) => (b.block_kill || 0) * 1.0 + (b.block_touch_good || 0) * 0.5,
      detail: (b) => `攔死×${b.block_kill || 0} · 攔撐×${b.block_touch_good || 0}`,
      tone: 'sky',
    },
    {
      key: 'serve',
      icon: '🎯',
      title: '發球王',
      formula: '發球 ACE (+1.0) ＋ 發球破傳 (+0.5) ＋ 發球失誤 (-1.0)',
      calc: (b) => (b.serve_ace || 0) * 1.0 + (b.serve_disrupt || 0) * 0.5 - (b.serve_err || 0) * 1.0,
      detail: (b) => `ACE×${b.serve_ace || 0} · 破發×${b.serve_disrupt || 0} · 發失×${b.serve_err || 0}`,
      tone: 'gold',
    },
    {
      key: 'set',
      icon: '🙌',
      title: '助攻舉球王',
      formula: '助攻舉球 (+0.5) ＋ 舉球失誤 (-1.0) ＋ 舉球不佳 (-0.5)',
      calc: (b) => (b.assist || 0) * 0.5 - (b.set_err || 0) * 1.0 - (b.set_poor || 0) * 0.5,
      detail: (b) => `助攻×${b.assist || 0} · 舉失×${b.set_err || 0} · 舉差×${b.set_poor || 0}`,
      tone: 'cyan',
    },
    {
      key: 'receive',
      icon: '🛡️',
      title: '接球王',
      formula: '神救球 (+0.5) ＋ 傳球不佳 (-0.5) ＋ 接發失誤 (-1.0)',
      calc: (b) => (b.great_dig || 0) * 0.5 - (b.pass_poor || 0) * 0.5 - (b.receive_err || 0) * 1.0,
      detail: (b) => `神救×${b.great_dig || 0} · 傳差×${b.pass_poor || 0} · 接失×${b.receive_err || 0}`,
      tone: 'purple',
    },
  ];

  const skillKings = SKILL_DEFS.map((def) => {
    const ranked = effectiveSkillPool
      .map((p) => ({
        id: p.id,
        name: p.name,
        sets: p.effectiveSets,
        score: Math.round(def.calc(p.breakdown) * 10) / 10,
        detail: def.detail(p.breakdown),
      }))
      .sort((a, b) => b.score - a.score || b.sets - a.sets);
    const bestScore = ranked[0]?.score ?? 0;
    const winners = ranked.filter((x) => Math.abs(x.score - bestScore) < 1e-6);
    const runnerUps = ranked.filter((x) => !winners.includes(x)).slice(0, 2);
    return {
      ...def,
      minSets: MIN_SKILL_SETS,
      winners,
      runnerUps,
    };
  });

  // ===== 3. PAIRWISE STATS (10 items) =====
  const toPairRecord = (key, rec) => {
    const [a, b] = key.split('|');
    const pa = playerById.get(a);
    const pb = playerById.get(b);
    return {
      aId: a,
      bId: b,
      aName: pa?.name || a,
      bName: pb?.name || b,
      w: rec.w,
      l: rec.l,
      d: rec.d,
      n: rec.n,
      wr: calcWinRate(rec.w, rec.l),
    };
  };

  const allTm = Array.from(pairTm.entries()).map(([k, v]) => toPairRecord(k, v));
  const allAdj = Array.from(pairAdj.entries()).map(([k, v]) => toPairRecord(k, v));

  const mostTeammate = pickTiedTop(allTm, (x) => x.n, true);
  const mostAdjacent = pickTiedTop(allAdj, (x) => x.n, true);

  const tmWrEligible = allTm.filter((x) => x.n >= 6 && x.wr != null);
  const bestTeammateWr = pickTiedTop(tmWrEligible, (x) => x.wr, true);
  const worstTeammateWr = pickTiedTop(tmWrEligible, (x) => x.wr, false);

  const adjWrEligible = allAdj.filter((x) => x.n >= 4 && x.wr != null);
  const bestAdjacentWr = pickTiedTop(adjWrEligible, (x) => x.wr, true);
  const worstAdjacentWr = pickTiedTop(adjWrEligible, (x) => x.wr, false);

  // Least teammate among pairs sharing >= 3 match dates (and >= 5 sets as opponents so it's meaningful)
  const leastTmCandidates = [];
  const allPids = seasonData.players.map((p) => p.id);
  for (let i = 0; i < allPids.length; i++) {
    for (let j = i + 1; j < allPids.length; j++) {
      const a = allPids[i] < allPids[j] ? allPids[i] : allPids[j];
      const b = allPids[i] < allPids[j] ? allPids[j] : allPids[i];
      const dA = playerDates.get(a);
      const dB = playerDates.get(b);
      if (!dA || !dB) continue;
      let sharedDays = 0;
      for (const dt of dA) if (dB.has(dt)) sharedDays++;
      if (sharedDays < 3) continue;
      const key = `${a}|${b}`;
      const tmN = pairTm.get(key)?.n || 0;
      const opN = pairOpp.get(key)?.n || 0;
      if (opN < 5) continue;
      leastTmCandidates.push({
        aId: a,
        bId: b,
        aName: playerById.get(a)?.name || a,
        bName: playerById.get(b)?.name || b,
        sharedDays,
        tmN,
        opN,
      });
    }
  }
  leastTmCandidates.sort((a, b) => a.tmN - b.tmN || b.opN - a.opN || b.sharedDays - a.sharedDays);
  const leastTeammate = leastTmCandidates.length
    ? leastTmCandidates.filter((x) => x.tmN === leastTmCandidates[0].tmN && x.opN === leastTmCandidates[0].opN)
    : [];

  // Least adjacent among pairs who were teammates >= 6 sets, EXCLUDING Female+Female pairs (mixed-volleyball rule)
  const leastAdjCandidates = allTm
    .filter((x) => {
      if (x.n < 6) return false;
      const gA = PLAYERS[x.aId]?.gender;
      const gB = PLAYERS[x.bId]?.gender;
      if (gA === 'F' && gB === 'F') return false;
      return true;
    })
    .map((x) => {
      const key = `${x.aId}|${x.bId}`;
      const adN = pairAdj.get(key)?.n || 0;
      return {
        aId: x.aId,
        bId: x.bId,
        aName: x.aName,
        bName: x.bName,
        adN,
        tmN: x.n,
        ratio: adN / x.n,
      };
    })
    .sort((a, b) => a.adN - b.adN || b.tmN - a.tmN);
  const leastAdjacent = leastAdjCandidates.length
    ? leastAdjCandidates.filter((x) => x.adN === leastAdjCandidates[0].adN && x.tmN === leastAdjCandidates[0].tmN)
    : [];

  // Direct on-court connections from same-rally scoring events (Assist -> Kill & Block -> Blocked)
  const rallyEvents = new Map();
  for (const p of seasonData.players) {
    for (const ev of p.events) {
      const rk = `${ev.setKey}|${ev.rallyNum}`;
      if (!rallyEvents.has(rk)) rallyEvents.set(rk, []);
      rallyEvents.get(rk).push({ id: p.id, name: p.name, code: ev.code });
    }
  }
  const assistKillMap = new Map();
  const blockVictimMap = new Map();
  for (const evs of rallyEvents.values()) {
    const assists = evs.filter((e) => e.code === 'assist');
    const kills = evs.filter((e) => e.code === 'attack_kill');
    if (assists.length === 1 && kills.length === 1 && assists[0].id !== kills[0].id) {
      const k = `${assists[0].id}|${kills[0].id}`;
      assistKillMap.set(k, (assistKillMap.get(k) || 0) + 1);
    }
    const blocks = evs.filter((e) => e.code === 'block_kill');
    const blocked = evs.filter((e) => e.code === 'attack_blocked');
    if (blocks.length === 1 && blocked.length === 1) {
      const k = `${blocks[0].id}|${blocked[0].id}`;
      blockVictimMap.set(k, (blockVictimMap.get(k) || 0) + 1);
    }
  }
  const mapToDirectedList = (m) =>
    Array.from(m.entries()).map(([k, count]) => {
      const [fromId, toId] = k.split('|');
      return {
        fromId,
        toId,
        fromName: playerById.get(fromId)?.name || fromId,
        toName: playerById.get(toId)?.name || toId,
        count,
      };
    });
  const bestAssistKill = pickTiedTop(mapToDirectedList(assistKillMap), (x) => x.count, true);
  const mostBlockedPair = pickTiedTop(mapToDirectedList(blockVictimMap), (x) => x.count, true);

  // ===== 4. OTHERS (4 items) =====
  const longestServeRun = pickTiedTop(serveStreaks, (x) => x.count, true);

  const overallWrPool = seasonData.players
    .filter((p) => p.effectiveSets >= 10 && p.wins + p.losses > 0)
    .map((p) => ({
      id: p.id,
      name: p.name,
      w: p.wins,
      l: p.losses,
      d: p.draws || 0,
      sets: p.effectiveSets,
      wr: calcWinRate(p.wins, p.losses),
      advPerSet: p.advPerSet,
    }));
  const bestOverallWr = pickTiedTop(overallWrPool, (x) => x.wr, true);
  const worstOverallWr = pickTiedTop(overallWrPool, (x) => x.wr, false);

  return {
    court,
    skillKings,
    pairs: {
      mostTeammate,
      leastTeammate,
      mostAdjacent,
      leastAdjacent,
      bestTeammateWr,
      worstTeammateWr,
      bestAdjacentWr,
      worstAdjacentWr,
      bestAssistKill,
      mostBlockedPair,
    },
    others: {
      longestServeRun,
      longestRally,
      bestOverallWr,
      worstOverallWr,
    },
  };
}
