// Interactive Season Stats Report & Player Attribution Query View
// Lets users inspect all 20 anonymized players' totals, per-date/per-set splits,
// 15-category breakdowns, and EVERY exact rally that produced each +1/+0.5/-0.5/-1 point,
// with 1-click jump straight into that rally's 3D Replay!

import seasonStats from '../data/seasonStats.json';

export const EVENT_META = {
  serve_ace: { label: '發球 Ace', short: 'Ace', delta: 1.0, group: 'dead_pos' },
  attack_kill: { label: '攻擊得分', short: '攻得', delta: 1.0, group: 'dead_pos' },
  block_kill: { label: '攔網封殺', short: '攔死', delta: 1.0, group: 'dead_pos' },
  serve_err: { label: '發球失誤', short: '發失', delta: -1.0, group: 'dead_neg' },
  attack_err: { label: '攻擊失誤', short: '攻失', delta: -1.0, group: 'dead_neg' },
  attack_blocked: { label: '攻擊被攔', short: '被攔', delta: -1.0, group: 'dead_neg' },
  receive_err: { label: '接發失誤', short: '接失', delta: -1.0, group: 'dead_neg' },
  set_err: { label: '舉球失誤', short: '舉失', delta: -1.0, group: 'dead_neg' },
  fault: { label: '犯規失分', short: '犯規', delta: -1.0, group: 'dead_neg' },
  assist: { label: '助攻舉球', short: '助攻', delta: 0.5, group: 'proc_pos' },
  serve_disrupt: { label: '發球破傳', short: '破發', delta: 0.5, group: 'proc_pos' },
  block_touch_good: { label: '有效攔撐', short: '攔撐', delta: 0.5, group: 'proc_pos' },
  great_dig: { label: '神救球', short: '神救', delta: 0.5, group: 'proc_pos' },
  pass_poor: { label: '傳球不佳', short: '傳差', delta: -0.5, group: 'proc_neg' },
  set_poor: { label: '舉球不佳', short: '舉差', delta: -0.5, group: 'proc_neg' },
};

const BREAKDOWN_ORDER = [
  'attack_kill', 'block_kill', 'serve_ace',
  'assist', 'serve_disrupt', 'block_touch_good', 'great_dig',
  'attack_err', 'attack_blocked', 'serve_err', 'receive_err', 'set_err', 'fault',
  'pass_poor', 'set_poor',
];

function fmtSigned(val, decimals = 1) {
  if (val === null || val === undefined) return '—';
  const num = Number(val);
  const abs = Math.abs(num).toFixed(decimals);
  if (num > 0) return `+${abs}`;
  if (num < 0) return `-${abs}`;
  return abs;
}

function signClass(val) {
  if (val > 0) return 'pos';
  if (val < 0) return 'neg';
  return 'zero';
}

export class StatsView {
  constructor(rootEl, { onJumpToReplay, onBackToReplay }) {
    this.root = rootEl;
    this.onJumpToReplay = onJumpToReplay;
    this.onBackToReplay = onBackToReplay;
    this.data = seasonStats;

    this.selectedPlayerId = this.data.players[0]?.id || 'player_a';
    this.sortKey = 'advancedScore';
    this.sortDir = 'desc';

    // Per-player event log filters
    this.filterDate = 'all';
    this.filterSet = 'all';
    this.filterSign = 'all'; // 'all' | 'pos' | 'neg'
    this.filterCode = 'all';

    this.rendered = false;
  }

  mount() {
    if (this.rendered) return;
    this.rendered = true;
    this.renderShell();
    this.renderLeaderboard();
    this.renderHallOfFame();
    this.renderPlayerDetail();
  }

  selectPlayer(playerId, opts = {}) {
    if (!this.data.players.find((p) => p.id === playerId)) return;
    this.selectedPlayerId = playerId;
    this.filterDate = opts.date || 'all';
    this.filterSet = opts.setNum ? String(opts.setNum) : 'all';
    this.filterSign = opts.sign || 'all';
    this.filterCode = opts.code || 'all';

    if (this.elPlayerSelect) this.elPlayerSelect.value = playerId;
    this.renderLeaderboard();
    this.renderPlayerDetail();

    if (opts.scrollToDetail && this.elDetailSection) {
      this.elDetailSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  renderShell() {
    const d = this.data;
    this.root.innerHTML = `
      <div class="stats-topbar glass">
        <div class="stats-topbar-left">
          <button class="stats-back-btn" id="stats-back-btn">← 返回 3D 軌跡重播</button>
          <div class="stats-title-group">
            <h1 class="stats-main-title">📊 系列賽戰績統計與得分明細查詢</h1>
            <span class="stats-subtitle">11/26 · 12/03 · 12/10｜共 ${d.totalSets} 局 · ${d.totalRallies} 回合 · ${d.totalPlayers} 位球員（匿名代號 球員A–球員T）</span>
          </div>
        </div>
        <div class="stats-topbar-right">
          <label class="stats-quick-pick">
            <span>快速查詢球員</span>
            <select id="stats-player-select" class="hud-select">
              ${d.players
                .map(
                  (p) =>
                    `<option value="${p.id}">#${p.rank} ${p.name}（進階 ${fmtSigned(p.advancedScore)}｜${p.effectiveSets}局）</option>`
                )
                .join('')}
            </select>
          </label>
        </div>
      </div>

      <div class="stats-scroll-body">
        <div class="stats-container">
          <!-- Season KPI Overview -->
          <section class="stats-kpi-grid">
            <div class="kpi-card glass">
              <div class="kpi-label">涵蓋賽事</div>
              <div class="kpi-val">${d.totalMatches} 場 / ${d.totalSets} 局</div>
              <div class="kpi-sub">11/26 (6) · 12/03 (6) · 12/10 (5)</div>
            </div>
            <div class="kpi-card glass">
              <div class="kpi-label">總紀錄回合</div>
              <div class="kpi-val">${d.totalRallies} 球</div>
              <div class="kpi-sub">總比數 左 ${d.totalScoreLeft} : ${d.totalScoreRight} 右</div>
            </div>
            <div class="kpi-card glass">
              <div class="kpi-label">全系列累計 MVP</div>
              <div class="kpi-val pos">${d.players[0].name} ${fmtSigned(d.players[0].advancedScore)}</div>
              <div class="kpi-sub">${d.players[0].effectiveSets} 局 · 局均 ${fmtSigned(d.players[0].advPerSet, 2)}</div>
            </div>
            <div class="kpi-card glass">
              <div class="kpi-label">計分規則說明</div>
              <div class="kpi-val small">死球 ±1.0 ＋ 過程 ±0.5</div>
              <div class="kpi-sub">省心版 = 死球 ±1.0 ＋ 助攻 +0.5</div>
            </div>
          </section>

          <!-- Selected Player Deep-Dive & Rally-by-Rally Attribution -->
          <section class="stats-card glass" id="stats-detail-section">
            <div id="stats-player-detail"></div>
          </section>

          <!-- Full 20-Player Sortable Leaderboard -->
          <section class="stats-card glass">
            <div class="stats-card-head">
              <div>
                <h2>全系列 20 人跨場總排行表</h2>
                <p class="stats-hint">點擊欄位標題可排序；點擊任一位球員即可查看其所有得分／失分出自哪一場哪一球</p>
              </div>
            </div>
            <div class="stats-table-wrap">
              <table class="stats-table" id="stats-leaderboard-table">
                <thead>
                  <tr>
                    <th data-sort="rank">排名</th>
                    <th>球員</th>
                    <th data-sort="datesPlayed">出席</th>
                    <th data-sort="effectiveSets">局數</th>
                    <th data-sort="deadNet">死球淨分</th>
                    <th data-sort="procNet">過程淨分</th>
                    <th data-sort="advancedScore" class="sort-active">進階累計 ▼</th>
                    <th data-sort="advPerSet">進階局均</th>
                    <th data-sort="advPer40r">每40球</th>
                    <th data-sort="simpleScore">省心累計</th>
                    <th data-sort="attack_kill">攻得</th>
                    <th data-sort="block_kill">攔死</th>
                    <th data-sort="serve_ace">Ace</th>
                    <th data-sort="assist">助攻</th>
                    <th data-sort="great_dig">神救</th>
                    <th>11/26</th>
                    <th>12/03</th>
                    <th>12/10</th>
                  </tr>
                </thead>
                <tbody id="stats-leaderboard-body"></tbody>
              </table>
            </div>
          </section>

          <!-- Single-Set Top 8 Hall of Fame -->
          <section class="stats-card glass">
            <div class="stats-card-head">
              <div>
                <h2>單局最高分名人堂（全系列 17 局 Top 8）</h2>
                <p class="stats-hint">點擊任一卡片直接檢視該球員在該局的逐球得分明細</p>
              </div>
            </div>
            <div class="hof-grid" id="stats-hof-grid"></div>
          </section>
        </div>
      </div>

      <!-- Inline Embedded Video Clip Lightbox Modal -->
      <div class="clip-modal-backdrop hidden" id="clip-modal-backdrop">
        <div class="clip-modal glass" id="clip-modal">
          <div class="clip-modal-head">
            <div class="clip-modal-title-wrap">
              <span class="clip-modal-title" id="clip-modal-title">🎬 實戰原片</span>
              <span class="clip-modal-sub" id="clip-modal-sub"></span>
            </div>
            <button class="icon-btn" id="clip-modal-close" title="關閉影片">✕</button>
          </div>
          <div class="clip-modal-video-wrap">
            <video id="stats-modal-video" controls playsinline preload="metadata"></video>
          </div>
          <div class="clip-modal-foot">
            <span class="clip-modal-note" id="clip-modal-note"></span>
            <button class="replay-jump-btn" id="clip-modal-jump-3d">▶ 切換觀看 3D 軌跡</button>
          </div>
        </div>
      </div>
    `;

    this.elPlayerSelect = this.root.querySelector('#stats-player-select');
    this.elDetailSection = this.root.querySelector('#stats-detail-section');
    this.elDetailContainer = this.root.querySelector('#stats-player-detail');
    this.elLeaderboardBody = this.root.querySelector('#stats-leaderboard-body');
    this.elHofGrid = this.root.querySelector('#stats-hof-grid');

    this.elClipBackdrop = this.root.querySelector('#clip-modal-backdrop');
    this.elClipTitle = this.root.querySelector('#clip-modal-title');
    this.elClipSub = this.root.querySelector('#clip-modal-sub');
    this.elClipNote = this.root.querySelector('#clip-modal-note');
    this.elClipVideo = this.root.querySelector('#stats-modal-video');
    this.elClipJump3d = this.root.querySelector('#clip-modal-jump-3d');
    this.activeModalTarget = null;

    this.root.querySelector('#clip-modal-close').addEventListener('click', () => this.closeVideoModal());
    this.elClipBackdrop.addEventListener('click', (e) => {
      if (e.target === this.elClipBackdrop) this.closeVideoModal();
    });
    this.elClipJump3d.addEventListener('click', () => {
      if (!this.activeModalTarget) return;
      const { setKey, rallyNum } = this.activeModalTarget;
      this.closeVideoModal();
      if (this.onJumpToReplay) this.onJumpToReplay(setKey, rallyNum);
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.elClipBackdrop && !this.elClipBackdrop.classList.contains('hidden')) {
        this.closeVideoModal();
      }
    });

    this.root.querySelector('#stats-back-btn').addEventListener('click', () => {
      if (this.onBackToReplay) this.onBackToReplay();
    });

    this.elPlayerSelect.addEventListener('change', (e) => {
      this.selectPlayer(e.target.value, { scrollToDetail: true });
    });

    // Sortable table headers
    this.root.querySelectorAll('#stats-leaderboard-table th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (this.sortKey === key) {
          this.sortDir = this.sortDir === 'desc' ? 'asc' : 'desc';
        } else {
          this.sortKey = key;
          this.sortDir = key === 'rank' ? 'asc' : 'desc';
        }
        this.updateSortHeaders();
        this.renderLeaderboard();
      });
    });
  }

  openVideoModal(ev) {
    if (!this.elClipBackdrop || !ev?.clipUrl) return;
    const meta = EVENT_META[ev.code] || { label: ev.code };
    this.activeModalTarget = { setKey: ev.setKey, rallyNum: ev.rallyNum };
    this.elClipTitle.textContent = `🎬 ${ev.dateLabel} · Set ${ev.setNum} · 第 ${ev.rallyNum} 球`;
    this.elClipSub.textContent = `${meta.label} (${fmtSigned(ev.delta)}) · 比分 ${ev.scoreAfter}`;
    this.elClipNote.textContent = ev.note || ev.pbp || '';
    this.elClipVideo.src = ev.clipUrl;
    this.elClipVideo.load();
    this.elClipBackdrop.classList.remove('hidden');
    this.elClipVideo.play().catch(() => {});
  }

  closeVideoModal() {
    if (!this.elClipBackdrop) return;
    this.elClipVideo.pause();
    this.elClipBackdrop.classList.add('hidden');
  }

  updateSortHeaders() {
    this.root.querySelectorAll('#stats-leaderboard-table th[data-sort]').forEach((th) => {
      const baseText = th.textContent.replace(/[ ▲▼]+$/, '');
      if (th.dataset.sort === this.sortKey) {
        th.classList.add('sort-active');
        th.textContent = `${baseText} ${this.sortDir === 'desc' ? '▼' : '▲'}`;
      } else {
        th.classList.remove('sort-active');
        th.textContent = baseText;
      }
    });
  }

  _getMetric(p, key) {
    if (key in p) return p[key];
    if (p.breakdown && key in p.breakdown) return p.breakdown[key];
    return 0;
  }

  renderLeaderboard() {
    const sorted = [...this.data.players].sort((a, b) => {
      const va = this._getMetric(a, this.sortKey);
      const vb = this._getMetric(b, this.sortKey);
      return this.sortDir === 'desc' ? vb - va : va - vb;
    });

    this.elLeaderboardBody.innerHTML = sorted
      .map((p) => {
        const isSel = p.id === this.selectedPlayerId;
        const d1 = p.byDate['2026-11-26'];
        const d2 = p.byDate['2026-12-03'];
        const d3 = p.byDate['2026-12-10'];
        return `
          <tr class="${isSel ? 'selected-row' : ''}" data-player-id="${p.id}">
            <td class="num">#${p.rank}</td>
            <td class="player-name-cell">
              <span class="player-avatar-pill">${p.name}</span>
            </td>
            <td class="num">${p.datesPlayed}場</td>
            <td class="num">${p.effectiveSets}</td>
            <td class="num ${signClass(p.deadNet)}">${fmtSigned(p.deadNet)}</td>
            <td class="num ${signClass(p.procNet)}">${fmtSigned(p.procNet)}</td>
            <td class="num bold ${signClass(p.advancedScore)}">${fmtSigned(p.advancedScore)}</td>
            <td class="num ${signClass(p.advPerSet)}">${fmtSigned(p.advPerSet, 2)}</td>
            <td class="num ${signClass(p.advPer40r)}">${fmtSigned(p.advPer40r, 2)}</td>
            <td class="num ${signClass(p.simpleScore)}">${fmtSigned(p.simpleScore)}</td>
            <td class="num">${p.breakdown.attack_kill || '·'}</td>
            <td class="num">${p.breakdown.block_kill || '·'}</td>
            <td class="num">${p.breakdown.serve_ace || '·'}</td>
            <td class="num">${p.breakdown.assist || '·'}</td>
            <td class="num">${p.breakdown.great_dig || '·'}</td>
            <td class="num ${d1 != null ? signClass(d1) : 'muted'}">${fmtSigned(d1)}</td>
            <td class="num ${d2 != null ? signClass(d2) : 'muted'}">${fmtSigned(d2)}</td>
            <td class="num ${d3 != null ? signClass(d3) : 'muted'}">${fmtSigned(d3)}</td>
          </tr>
        `;
      })
      .join('');

    this.elLeaderboardBody.querySelectorAll('tr').forEach((tr) => {
      tr.addEventListener('click', () => {
        this.selectPlayer(tr.dataset.playerId, { scrollToDetail: true });
      });
    });
  }

  renderHallOfFame() {
    this.elHofGrid.innerHTML = this.data.hallOfFame
      .map(
        (item, idx) => `
          <button class="hof-card" data-pid="${item.playerId}" data-date="${item.date}" data-set="${item.setNum}">
            <div class="hof-rank">#${idx + 1}</div>
            <div class="hof-main">
              <div class="hof-player">${item.playerName}</div>
              <div class="hof-meta">${item.dateLabel} Set ${item.setNum} · ${item.team} (${item.result})</div>
            </div>
            <div class="hof-score pos">${fmtSigned(item.advancedScore)}</div>
          </button>
        `
      )
      .join('');

    this.elHofGrid.querySelectorAll('.hof-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.selectPlayer(btn.dataset.pid, {
          date: btn.dataset.date,
          setNum: btn.dataset.set,
          scrollToDetail: true,
        });
      });
    });
  }

  renderPlayerDetail() {
    const p = this.data.players.find((x) => x.id === this.selectedPlayerId);
    if (!p) return;

    // Filter events according to active filters
    const filteredEvents = p.events.filter((ev) => {
      if (this.filterDate !== 'all' && ev.date !== this.filterDate) return false;
      if (this.filterSet !== 'all' && String(ev.setNum) !== this.filterSet) return false;
      if (this.filterSign === 'pos' && ev.delta <= 0) return false;
      if (this.filterSign === 'neg' && ev.delta >= 0) return false;
      if (this.filterCode !== 'all' && ev.code !== this.filterCode) return false;
      return true;
    });

    const sumAll = filteredEvents.reduce((acc, e) => acc + e.delta, 0);
    const sumPos = filteredEvents.filter((e) => e.delta > 0).reduce((acc, e) => acc + e.delta, 0);
    const sumNeg = filteredEvents.filter((e) => e.delta < 0).reduce((acc, e) => acc + e.delta, 0);

    // Distinct dates and sets played by this player
    const datesPlayed = Array.from(new Set(p.bySet.map((s) => s.date)));
    const setsAvailable = Array.from(
      new Set(
        p.bySet
          .filter((s) => this.filterDate === 'all' || s.date === this.filterDate)
          .map((s) => s.setNum)
      )
    ).sort((a, b) => a - b);

    this.elDetailContainer.innerHTML = `
      <!-- Player Header -->
      <div class="detail-header">
        <div class="detail-identity">
          <span class="detail-rank-badge">總排名 #${p.rank}</span>
          <h2 class="detail-player-name">${p.name}</h2>
          <span class="detail-meta-pill">出席 ${p.datesPlayed} 場 · 實戰 ${p.effectiveSets} 局（${p.ralliesPlayed} 球）· 勝-敗 ${p.wins}-${p.losses}</span>
          ${
            p.bestSetLabels?.length
              ? `<span class="detail-meta-pill gold">最佳單局：${p.bestSetLabels.join('、')} (${fmtSigned(p.bestSetScore)})</span>`
              : ''
          }
        </div>
      </div>

      <!-- 6 Key Score Summary Cards -->
      <div class="detail-score-grid">
        <div class="dscore-box primary">
          <span class="dscore-lbl">進階累計總分</span>
          <span class="dscore-val ${signClass(p.advancedScore)}">${fmtSigned(p.advancedScore)}</span>
          <span class="dscore-sub">全 ${p.events.length} 筆計分事件總和</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">進階局均</span>
          <span class="dscore-val ${signClass(p.advPerSet)}">${fmtSigned(p.advPerSet, 2)}</span>
          <span class="dscore-sub">每 40 球效率 ${fmtSigned(p.advPer40r, 2)}</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">省心累計</span>
          <span class="dscore-val ${signClass(p.simpleScore)}">${fmtSigned(p.simpleScore)}</span>
          <span class="dscore-sub">省心局均 ${fmtSigned(p.simPerSet, 2)}</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">死球淨分 (±1.0)</span>
          <span class="dscore-val ${signClass(p.deadNet)}">${fmtSigned(p.deadNet)}</span>
          <span class="dscore-sub">Ace / 攻得 / 攔死 vs 失誤</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">過程淨分 (±0.5)</span>
          <span class="dscore-val ${signClass(p.procNet)}">${fmtSigned(p.procNet)}</span>
          <span class="dscore-sub">助攻 / 破發 / 攔撐 / 神救</span>
        </div>
      </div>

      <!-- Per-Set Breakdown Pills (Click any set to filter!) -->
      <div class="detail-subblock">
        <div class="subblock-title">
          <span>各場次逐局得分表現</span>
          <span class="subblock-hint">點擊任一局可篩選該局所有得失分球號</span>
        </div>
        <div class="set-pills-row">
          <button class="set-pill-btn ${this.filterDate === 'all' && this.filterSet === 'all' ? 'active' : ''}" data-date="all" data-set="all">
            全部 ${p.bySet.length} 局 (${fmtSigned(p.advancedScore)})
          </button>
          ${p.bySet
            .map((s) => {
              const act = this.filterDate === s.date && this.filterSet === String(s.setNum);
              return `
                <button class="set-pill-btn ${signClass(s.advancedScore)} ${act ? 'active' : ''}" data-date="${s.date}" data-set="${s.setNum}">
                  <span>${s.dateLabel} S${s.setNum}</span>
                  <strong>${fmtSigned(s.advancedScore)}</strong>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- 15-Category Breakdown Chips (Click any category to filter!) -->
      <div class="detail-subblock">
        <div class="subblock-title">
          <span>15 項技術細項拆解</span>
          <span class="subblock-hint">點擊任一細項可直接列出該動作對應的每一球</span>
        </div>
        <div class="breakdown-chips">
          <button class="bd-chip ${this.filterCode === 'all' ? 'active' : ''}" data-code="all">
            全部細項 <strong>${p.events.length}</strong>
          </button>
          ${BREAKDOWN_ORDER.map((code) => {
            const cnt = p.breakdown[code] || 0;
            if (cnt === 0) return '';
            const meta = EVENT_META[code];
            const totalPts = cnt * meta.delta;
            const act = this.filterCode === code;
            return `
              <button class="bd-chip ${meta.delta > 0 ? 'pos' : 'neg'} ${act ? 'active' : ''}" data-code="${code}">
                <span>${meta.label} ×${cnt}</span>
                <strong>(${fmtSigned(totalPts)})</strong>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Rally-by-Rally Event Ledger -->
      <div class="detail-subblock">
        <div class="ledger-toolbar">
          <div class="ledger-filters">
            <select id="f-date" class="hud-select">
              <option value="all">全部日期</option>
              ${datesPlayed
                .map((dt) => {
                  const lbl = `${Number(dt.split('-')[1])}/${Number(dt.split('-')[2])}`;
                  return `<option value="${dt}" ${this.filterDate === dt ? 'selected' : ''}>${lbl} (${dt})</option>`;
                })
                .join('')}
            </select>
            <select id="f-set" class="hud-select">
              <option value="all">全部局數</option>
              ${setsAvailable
                .map((sn) => `<option value="${sn}" ${this.filterSet === String(sn) ? 'selected' : ''}>Set ${sn}</option>`)
                .join('')}
            </select>
            <select id="f-sign" class="hud-select">
              <option value="all" ${this.filterSign === 'all' ? 'selected' : ''}>全部得失分</option>
              <option value="pos" ${this.filterSign === 'pos' ? 'selected' : ''}>僅看正分 (+)</option>
              <option value="neg" ${this.filterSign === 'neg' ? 'selected' : ''}>僅看扣分 (-)</option>
            </select>
            <select id="f-code" class="hud-select">
              <option value="all">全部事件類型</option>
              ${BREAKDOWN_ORDER.filter((c) => (p.breakdown[c] || 0) > 0)
                .map(
                  (c) =>
                    `<option value="${c}" ${this.filterCode === c ? 'selected' : ''}>${EVENT_META[c].label} (${fmtSigned(EVENT_META[c].delta)})</option>`
                )
                .join('')}
            </select>
            <button class="chip-btn" id="f-reset">重置篩選</button>
          </div>
          <div class="ledger-sum-pill">
            顯示 <strong>${filteredEvents.length}</strong> 筆事件 · 合計
            <strong class="${signClass(sumAll)}">${fmtSigned(sumAll)}</strong>
            <span class="sum-split">（正分 <span class="pos">${fmtSigned(sumPos)}</span> ／ 扣分 <span class="neg">${fmtSigned(sumNeg)}</span>）</span>
          </div>
        </div>

        <div class="event-ledger-list" id="event-ledger-list">
          ${
            filteredEvents.length === 0
              ? '<div class="ledger-empty">目前篩選條件下沒有符合的得失分紀錄。</div>'
              : filteredEvents
                  .map((ev, idx) => {
                    const meta = EVENT_META[ev.code] || { label: ev.code };
                    const isPos = ev.delta > 0;
                    return `
                      <div class="ledger-row ${isPos ? 'pos' : 'neg'}">
                        <div class="ledger-row-top">
                          <div class="ledger-left-meta">
                            <span class="ledger-match-badge">${ev.dateLabel} · Set ${ev.setNum} · 第 ${ev.rallyNum} 球</span>
                            <span class="ledger-time">${ev.serveTime} · 比分 ${ev.scoreAfter} (${ev.winner}勝)</span>
                            <span class="ledger-code-badge ${isPos ? 'pos' : 'neg'}">${meta.label}</span>
                            <span class="ledger-delta ${isPos ? 'pos' : 'neg'}">${fmtSigned(ev.delta)}</span>
                          </div>
                          <div class="ledger-actions">
                            <button
                              class="replay-jump-btn"
                              data-set-key="${ev.setKey}"
                              data-rally-num="${ev.rallyNum}"
                              title="跳轉到 3D 動畫重播這一球"
                            >▶ 3D 重播</button>
                            ${
                              ev.clipUrl
                                ? `<button
                                     class="video-jump-btn"
                                     data-ev-idx="${idx}"
                                     title="直接在網頁播放本球實戰原片片段"
                                   >🎬 看原片</button>`
                                : ''
                            }
                          </div>
                        </div>
                        <div class="ledger-note">${ev.note || ev.pbp}</div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
    `;

    // Bind per-set quick pills
    this.elDetailContainer.querySelectorAll('.set-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterDate = btn.dataset.date;
        this.filterSet = btn.dataset.set;
        this.renderPlayerDetail();
      });
    });

    // Bind breakdown chips
    this.elDetailContainer.querySelectorAll('.bd-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterCode = this.filterCode === btn.dataset.code ? 'all' : btn.dataset.code;
        this.renderPlayerDetail();
      });
    });

    // Bind filter dropdowns
    this.elDetailContainer.querySelector('#f-date').addEventListener('change', (e) => {
      this.filterDate = e.target.value;
      this.filterSet = 'all';
      this.renderPlayerDetail();
    });
    this.elDetailContainer.querySelector('#f-set').addEventListener('change', (e) => {
      this.filterSet = e.target.value;
      this.renderPlayerDetail();
    });
    this.elDetailContainer.querySelector('#f-sign').addEventListener('change', (e) => {
      this.filterSign = e.target.value;
      this.renderPlayerDetail();
    });
    this.elDetailContainer.querySelector('#f-code').addEventListener('change', (e) => {
      this.filterCode = e.target.value;
      this.renderPlayerDetail();
    });
    this.elDetailContainer.querySelector('#f-reset').addEventListener('click', () => {
      this.filterDate = 'all';
      this.filterSet = 'all';
      this.filterSign = 'all';
      this.filterCode = 'all';
      this.renderPlayerDetail();
    });

    // Bind "▶ 3D 重播" jump buttons
    this.elDetailContainer.querySelectorAll('.replay-jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const setKey = btn.dataset.setKey;
        const rallyNum = Number(btn.dataset.rallyNum);
        if (this.onJumpToReplay) {
          this.onJumpToReplay(setKey, rallyNum);
        }
      });
    });

    // Bind "🎬 看原片" inline clip lightbox buttons
    this.elDetailContainer.querySelectorAll('.video-jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ev = filteredEvents[Number(btn.dataset.evIdx)];
        if (ev) this.openVideoModal(ev);
      });
    });
  }
}
