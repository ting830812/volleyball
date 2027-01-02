// Interactive Season Stats Report & Player Attribution Query View
// Lets users inspect all 20 anonymized players' totals, per-date/per-set splits,
// 15-category breakdowns, scoring rules modal, and EVERY exact rally that produced
// each +1/+0.5/-0.5/-1 point, with inline clip preview, MP4 download, and 3D Replay jump!

import seasonStats from '../data/seasonStats.json';
import { computeAllFunFacts, computeLeagueFunFacts } from '../data/funFacts.js';
import { getPlayerColor, highlightNamesHtml, renderNamePill, renderNameSpan } from './nameHighlighter.js';

export const EVENT_META = {
  serve_ace: { label: '發球 ACE', short: 'Ace', delta: 1.0, group: 'dead_pos' },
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

function fmtWr(w, l) {
  return w + l > 0 ? `${((w / (w + l)) * 100).toFixed(1)}%` : '—';
}

function fmtWld(w, l, d) {
  return d > 0 ? `${w}勝${l}敗${d}和` : `${w}勝${l}敗`;
}

function wrClass(wr) {
  if (wr == null) return 'muted';
  if (wr >= 60) return 'pos';
  if (wr < 40) return 'neg';
  return 'warn';
}

function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function supportsIosFileShare() {
  if (!isIOSDevice() || !navigator.share || !navigator.canShare) return false;
  try {
    const dummy = new File([new Uint8Array(1)], 'clip.mp4', { type: 'video/mp4' });
    return navigator.canShare({ files: [dummy] });
  } catch {
    return false;
  }
}

export class StatsView {
  constructor(rootEl, { onJumpToReplay, onBackToReplay }) {
    this.root = rootEl;
    this.onJumpToReplay = onJumpToReplay;
    this.onBackToReplay = onBackToReplay;
    this.data = seasonStats;

    this.selectedPlayerId = this.data.players[0]?.id || 'player_a';
    this.sortKey = 'advPerSet';
    this.sortDir = 'desc';

    this.filterDate = this._getDefaultDateForPlayer(this.data.players[0]);
    this.filterSet = 'all';
    this.filterSign = 'all';
    this.filterCode = 'all';

    // Assign a stable unique ID to every scoring event so we can track watched / last-viewed rows
    this.data.players.forEach((p) => {
      p.events.forEach((ev, idx) => {
        ev._uid = `${p.id}#${idx}`;
      });
    });
    this.lastViewedEventUid = null;
    this.watchedEventUids = new Set();

    // Detail sub-tab ('ledger' | 'funfacts') & Plan A Fun Facts state
    this.detailTab = 'ledger';
    this.ffMinSets = 3;
    this.ffSortKey = 'tmN';
    this.ffSortDir = 'desc';
    this.funFactsMap = null;

    // Top-level League Fun Facts tab ('court' | 'skills' | 'pairs' | 'others' | 'all')
    this.leagueFfTab = 'court';
    this.leagueFunFacts = null;

    this.rendered = false;
  }

  mount() {
    if (this.rendered) return;
    this.rendered = true;
    this.funFactsMap = computeAllFunFacts(this.data);
    this.leagueFunFacts = computeLeagueFunFacts(this.data);
    this.renderShell();
    this.renderLeagueFunFacts();
    this.renderLeaderboard();
    this.renderHallOfFame();
    this.renderPlayerDetail();
  }

  _getDefaultDateForPlayer(p) {
    if (!p?.bySet?.length) return 'all';
    const dates = Array.from(new Set(p.bySet.map((s) => s.date))).sort();
    return dates[dates.length - 1] || 'all';
  }

  selectPlayer(playerId, opts = {}) {
    const p = this.data.players.find((x) => x.id === playerId);
    if (!p) return;
    this.selectedPlayerId = playerId;
    this.filterDate = opts.date || this._getDefaultDateForPlayer(p);
    this.filterSet = opts.setNum ? String(opts.setNum) : 'all';
    this.filterSign = opts.sign || 'all';
    this.filterCode = opts.code || 'all';
    if (opts.tab) {
      this.detailTab = opts.tab;
    } else if (opts.date || opts.setNum || opts.code) {
      this.detailTab = 'ledger';
    }

    if (this.elPlayerSelect) this.elPlayerSelect.value = playerId;
    this.renderLeaderboard();
    this.renderPlayerDetail();

    if (opts.scrollToDetail && this.elDetailSection) {
      this.elDetailSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  renderShell() {
    const d = this.data;
    const dateLabelsJoined = d.matches.map((m) => m.dateLabel).join(' · ');
    const dateSetsJoined = d.matches.map((m) => `${m.dateLabel} (${m.totalSets})`).join(' · ');
    const matchDateCols = d.matches.map((m) => `<th>${m.dateLabel}</th>`).join('');
    const eventCols = BREAKDOWN_ORDER.map((c) => {
      const meta = EVENT_META[c];
      return `<th data-sort="${c}" title="${meta.label} (${fmtSigned(meta.delta)})">${meta.short}</th>`;
    }).join('');
    this.root.innerHTML = `
      <div class="stats-topbar glass">
        <div class="stats-topbar-left">
          <button class="stats-back-btn" id="stats-back-btn">← 返回 3D 軌跡重播</button>
          <div class="stats-title-group">
            <h1 class="stats-main-title">📊 全員統計結果與得分明細查詢</h1>
            <span class="stats-subtitle">${dateLabelsJoined}｜共 ${d.totalSets} 局 · ${d.totalRallies} 回合 · ${d.totalPlayers} 位球員</span>
          </div>
        </div>
        <div class="stats-topbar-right">
          <label class="stats-quick-pick">
            <span class="quick-pick-label">🔍 查詢球員</span>
            <select id="stats-player-select" class="quick-pick-select">
              ${d.players
                .map((p) => `<option value="${p.id}">#${p.rank} ${p.name}</option>`)
                .join('')}
            </select>
          </label>
        </div>
      </div>

      <div class="stats-scroll-body">
        <div class="stats-container">
          <!-- Top Unified Fun Facts & Overview Hub -->
          <section class="stats-card glass league-ff-hub" id="league-funfacts-section">
            <div class="lff-hub-head">
              <div>
                <h2>🏆 趣味統計</h2>
                <p class="stats-hint">全系列 ${d.totalMatches} 場 ${d.totalSets} 局即時動態統計（新增場次時自動更新）</p>
              </div>
              <div class="lff-tabs" id="lff-tabs" role="tablist">
                <button class="lff-tab-btn active" data-lff-tab="court" role="tab">🏟️ 場地統計</button>
                <button class="lff-tab-btn" data-lff-tab="skills" role="tab">👑 單項技術王</button>
                <button class="lff-tab-btn" data-lff-tab="pairs" role="tab">🤝 雙人統計</button>
                <button class="lff-tab-btn" data-lff-tab="others" role="tab">🔥 其他紀錄</button>
                <button class="lff-tab-btn all-btn" data-lff-tab="all" role="tab">📋 展開全部</button>
              </div>
            </div>

            <!-- Season KPI Overview + Scoring Rules -->
            <div class="stats-kpi-grid">
              <div class="kpi-card glass">
                <div class="kpi-label">涵蓋賽事</div>
                <div class="kpi-val">${d.totalMatches} 場 / ${d.totalSets} 局</div>
                <div class="kpi-sub">${dateSetsJoined}</div>
              </div>
              <div class="kpi-card glass">
                <div class="kpi-label">總紀錄回合</div>
                <div class="kpi-val">${d.totalRallies} 球</div>
                <div class="kpi-sub">總比數 左 ${d.totalScoreLeft} : ${d.totalScoreRight} 右</div>
              </div>
              <button type="button" class="kpi-card glass kpi-clickable" id="open-rules-btn" title="點擊查看完整統一計分標準">
                <div class="kpi-label-row">
                  <span class="kpi-label">計分規則說明</span>
                  <span class="kpi-link-pill">查看詳細標準 ↗</span>
                </div>
                <div class="kpi-val small">死球事件 ±1.0 ＋ 過程事件 ±0.5</div>
                <div class="kpi-sub">點擊檢視 15 項事件定義與判定一致性約定</div>
              </button>
            </div>

            <!-- Dynamic League Fun Facts Content -->
            <div id="league-funfacts-body" class="lff-body"></div>
          </section>

          <!-- Selected Player Deep-Dive & Rally-by-Rally Attribution -->
          <section class="stats-card glass" id="stats-detail-section">
            <div id="stats-player-detail"></div>
          </section>

          <!-- Full Sortable Leaderboard -->
          <section class="stats-card glass">
            <div class="stats-card-head">
              <div>
                <h2>全系列 ${d.totalPlayers} 人跨場總排行表</h2>
                <p class="stats-hint">點擊欄位標題可排序；點擊任一位球員即可查看其所有得分／失分出自哪一場哪一球</p>
              </div>
            </div>
            <div class="stats-table-wrap">
              <table class="stats-table" id="stats-leaderboard-table">
                <thead>
                  <tr>
                    <th>排名</th>
                    <th class="sticky-player">球員</th>
                    <th data-sort="datesPlayed">出席</th>
                    <th data-sort="effectiveSets">局數</th>
                    <th data-sort="advPerSet" class="sort-active">局均 ▼</th>
                    <th data-sort="advancedScore">累計總分</th>
                    ${eventCols}
                    ${matchDateCols}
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
                <h2>單局最高分名人堂（全系列 ${d.totalSets} 局 Top 8）</h2>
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
            <button class="download-clip-btn" id="clip-modal-download" title="下載這一球的 MP4 影片">⬇ 下載影片</button>
          </div>
        </div>
      </div>

      <!-- Scoring Rules Detail Popup Modal -->
      <div class="clip-modal-backdrop hidden" id="rules-modal-backdrop">
        <div class="rules-modal glass" id="rules-modal">
          <div class="clip-modal-head">
            <div class="clip-modal-title-wrap">
              <span class="clip-modal-title">📘 統一計分標準說明</span>
              <span class="clip-modal-sub">死球事件 ±1.0 ＋ 過程事件 ±0.5</span>
            </div>
            <button class="icon-btn" id="rules-modal-close" title="關閉視窗">✕</button>
          </div>
          <div class="rules-modal-body">
            <div class="rules-section">
              <h3 class="rules-section-title">1. 死球事件（±1.0，直接決定該分歸屬）</h3>
              <div class="rules-table-wrap">
                <table class="rules-table">
                  <thead>
                    <tr>
                      <th>事件名稱</th>
                      <th>分數</th>
                      <th>定義與注意事項</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td class="rule-name">發球 ACE</td>
                      <td><span class="rule-badge pos">+1.0</span></td>
                      <td>發球直接得分（直接落地或對面接發噴掉）。<strong>正面對決兩邊都記</strong>：同時記對方接發者「接發失誤 (-1.0)」。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">發球失誤</td>
                      <td><span class="rule-badge neg">-1.0</span></td>
                      <td>發球掛網、出界或踩線犯規。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">攻擊得分</td>
                      <td><span class="rule-badge pos">+1.0</span></td>
                      <td>扣球／吊球／打手出界（touch out）／二次攻擊直接得分。<strong>重要</strong>：對方防守沒救到扣球／吊球一律記 0（不可記接發失誤）；攔網被借手出界亦記 0。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">攻擊失誤</td>
                      <td><span class="rule-badge neg">-1.0</span></td>
                      <td>攻擊掛網或直接出界（未觸對方攔網手）。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">攔網封殺</td>
                      <td><span class="rule-badge pos">+1.0</span></td>
                      <td>攔網直接攔死落地（含攔回極快令對方反射碰觸卻完全無法控制即失分）。<strong>正面對決兩邊都記</strong>：同時記對方攻擊手「攻擊被攔 (-1.0)」。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">攻擊被攔</td>
                      <td><span class="rule-badge neg">-1.0</span></td>
                      <td>攻擊遭對方攔網直接攔死落地（與「攔網封殺」成對）。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">接發失誤</td>
                      <td><span class="rule-badge neg">-1.0</span></td>
                      <td>接發球或接對方「嗆司球（free ball）」直接噴掉落地（含被發球 ACE）。<strong>絕對不可</strong>用在防對方扣球／吊球沒救到。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">舉球失誤</td>
                      <td><span class="rule-badge neg">-1.0</span></td>
                      <td>舉球直接舉過網被探頭打死、舉出界沒人碰得到、明顯連擊／持球，或網前第二觸處理失誤直接墜地。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">犯規失分</td>
                      <td><span class="rule-badge neg">-1.0</span></td>
                      <td>觸網、越中線、四擊、後排踩線等個人違例犯規。</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="rules-section">
              <h3 class="rules-section-title">2. 過程事件（±0.5，影響回合品質未死球，或助攻）</h3>
              <div class="rules-table-wrap">
                <table class="rules-table">
                  <thead>
                    <tr>
                      <th>事件名稱</th>
                      <th>分數</th>
                      <th>定義與注意事項</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td class="rule-name">助攻舉球</td>
                      <td><span class="rule-badge pos">+0.5</span></td>
                      <td>只要有「攻擊得分 (+1.0)」，自動給最後傳球／舉球給攻擊手的隊友 +0.5（直接打對方過網探頭球或無隊友傳球則無助攻）。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">發球破傳</td>
                      <td><span class="rule-badge pos">+0.5</span></td>
                      <td>發球破壞對方一傳（對方無法正常舉球，只能修正或直接送嗆司過網，未死球）。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">有效攔撐</td>
                      <td><span class="rule-badge pos">+0.5</span></td>
                      <td>有效攔網撐起（重扣／攻擊明顯減速彈高，讓己方後排輕鬆反擊或自救組織）。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">神救球</td>
                      <td><span class="rule-badge pos">+0.5</span></td>
                      <td>全速飛撲或貼地險救起對方重扣／險吊球，並成功延續回合。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">傳球不佳</td>
                      <td><span class="rule-badge neg">-0.5</span></td>
                      <td>① 接對方「嗆司球」沒到位（如只到三米線／過貼網／太偏）；或 ② 接「一般發球／一般球」噴歪或過貼網，害舉球員無法正常舉球只能修正送過網（未死球）。<strong>例外</strong>：接對方強力跳發／平快強發或重扣到三米線記 0。</td>
                    </tr>
                    <tr>
                      <td class="rule-name">舉球不佳</td>
                      <td><span class="rule-badge neg">-0.5</span></td>
                      <td>球在三米線內、舉球員<strong>站穩出手</strong>，卻舉太短／太貼網／飄過網害攻擊手無法揮臂只能送嗆司過網。（若一傳已噴到三米線外、舉球是衝去救球才沒舉出去 → 接球者「傳球不佳 -0.5」、舉球 0；若接嗆司只到三米線且舉球站穩沒舉好 → 兩人各 -0.5）。</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div class="rules-section">
              <h3 class="rules-section-title">3. 全場判定一致性約定</h3>
              <div class="rules-callout-grid">
                <div class="rules-callout">
                  <div class="rules-callout-title">一般發球致一傳破壞（成對記分）</div>
                  <p>若接發者把一般發球接歪／接過貼網，害己方無法正常舉球被迫送嗆司，統一成對記發球者 <strong>發球破傳 (+0.5)</strong> ＋ 接發者 <strong>傳球不佳 (-0.5)</strong>。</p>
                </div>
                <div class="rules-callout">
                  <div class="rules-callout-title">強力發球致一傳退至三米線外（強發豁免）</div>
                  <p>僅記發球者 <strong>發球破傳 (+0.5)</strong>，接發者依強發豁免<strong>記 0 分</strong>。</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.elPlayerSelect = this.root.querySelector('#stats-player-select');
    this.elDetailSection = this.root.querySelector('#stats-detail-section');
    this.elDetailContainer = this.root.querySelector('#stats-player-detail');
    this.elLeagueFfBody = this.root.querySelector('#league-funfacts-body');
    this.elLeaderboardBody = this.root.querySelector('#stats-leaderboard-body');
    this.elHofGrid = this.root.querySelector('#stats-hof-grid');

    this.elClipBackdrop = this.root.querySelector('#clip-modal-backdrop');
    this.elClipTitle = this.root.querySelector('#clip-modal-title');
    this.elClipSub = this.root.querySelector('#clip-modal-sub');
    this.elClipNote = this.root.querySelector('#clip-modal-note');
    this.elClipVideo = this.root.querySelector('#stats-modal-video');
    this.elClipDownload = this.root.querySelector('#clip-modal-download');
    this.activeModalEvent = null;
    this.useIosShare = supportsIosFileShare();
    this.prefetchedClip = null;
    this.prefetchPromise = null;

    if (this.useIosShare) {
      this.elClipDownload.textContent = '📤 存到相簿 / 分享';
      this.elClipDownload.title = '開啟 iPhone 系統分享選單，點選「儲存影片」即可存入相簿或直接傳 LINE';
    }

    this.elRulesBackdrop = this.root.querySelector('#rules-modal-backdrop');

    this.root.querySelector('#stats-back-btn').addEventListener('click', () => {
      if (this.onBackToReplay) this.onBackToReplay();
    });

    this.root.querySelectorAll('.lff-tab-btn[data-lff-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.leagueFfTab = btn.dataset.lffTab;
        this.root.querySelectorAll('.lff-tab-btn').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
        this.renderLeagueFunFacts();
      });
    });

    this.root.querySelector('#open-rules-btn').addEventListener('click', () => this.openRulesModal());
    this.root.querySelector('#rules-modal-close').addEventListener('click', () => this.closeRulesModal());
    this.elRulesBackdrop.addEventListener('click', (e) => {
      if (e.target === this.elRulesBackdrop) this.closeRulesModal();
    });

    this.root.querySelector('#clip-modal-close').addEventListener('click', () => this.closeVideoModal());
    this.elClipBackdrop.addEventListener('click', (e) => {
      if (e.target === this.elClipBackdrop) this.closeVideoModal();
    });

    this.elClipDownload.addEventListener('click', () => this.downloadActiveClip());

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (this.elClipBackdrop && !this.elClipBackdrop.classList.contains('hidden')) {
          this.closeVideoModal();
        }
        if (this.elRulesBackdrop && !this.elRulesBackdrop.classList.contains('hidden')) {
          this.closeRulesModal();
        }
      }
    });

    this.elPlayerSelect.addEventListener('change', (e) => {
      this.selectPlayer(e.target.value, { scrollToDetail: true });
    });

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

  openRulesModal() {
    if (!this.elRulesBackdrop) return;
    this.elRulesBackdrop.classList.remove('hidden');
  }

  closeRulesModal() {
    if (!this.elRulesBackdrop) return;
    this.elRulesBackdrop.classList.add('hidden');
  }

  _clipFilename(ev) {
    return `${ev.date}_S${String(ev.setNum).padStart(2, '0')}_R${String(ev.rallyNum).padStart(2, '0')}.mp4`;
  }

  _prefetchClipFile(ev) {
    if (!ev?.clipUrl) return null;
    if (this.prefetchedClip?.clipUrl === ev.clipUrl && this.prefetchedClip.file) {
      return Promise.resolve(this.prefetchedClip.file);
    }
    const clipUrl = ev.clipUrl;
    const filename = this._clipFilename(ev);
    const p = fetch(clipUrl)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.blob();
      })
      .then((blob) => {
        const file = new File([blob], filename, { type: 'video/mp4' });
        this.prefetchedClip = { clipUrl, file };
        return file;
      })
      .catch(() => null);
    this.prefetchPromise = p;
    return p;
  }

  _markEventViewed(ev, { watchedClip = false } = {}) {
    if (!ev?._uid) return;
    this.lastViewedEventUid = ev._uid;
    if (watchedClip) {
      this.watchedEventUids.add(ev._uid);
    }

    if (!this.elDetailContainer) return;
    this.elDetailContainer.querySelectorAll('.ledger-row').forEach((row) => {
      const uid = row.dataset.evUid;
      const isLast = uid === this.lastViewedEventUid;
      const isWatched = this.watchedEventUids.has(uid);

      row.classList.toggle('is-last-viewed', isLast);
      row.classList.toggle('is-watched', isWatched && !isLast);
      row.classList.remove('just-returned');

      const meta = row.querySelector('.ledger-left-meta');
      if (meta) {
        let badge = meta.querySelector('.ledger-viewed-badge');
        if (isLast) {
          if (!badge) {
            badge = document.createElement('span');
            meta.appendChild(badge);
          }
          badge.className = 'ledger-viewed-badge last';
          badge.textContent = '👁 剛看過';
        } else if (isWatched) {
          if (!badge) {
            badge = document.createElement('span');
            meta.appendChild(badge);
          }
          badge.className = 'ledger-viewed-badge done';
          badge.textContent = '✓ 已看';
        } else if (badge) {
          badge.remove();
        }
      }

      const clipBtn = row.querySelector('.video-jump-btn');
      if (clipBtn) {
        clipBtn.classList.toggle('watched', isWatched);
      }
    });
  }

  openVideoModal(ev) {
    if (!this.elClipBackdrop || !ev?.clipUrl) return;
    this._markEventViewed(ev, { watchedClip: true });
    const meta = EVENT_META[ev.code] || { label: ev.code };
    this.activeModalEvent = ev;
    this.elClipTitle.textContent = `🎬 ${ev.dateLabel} · Set ${ev.setNum} · 第 ${ev.rallyNum} 球`;
    this.elClipSub.textContent = ev.customSub || `${meta.label} (${fmtSigned(ev.delta)}) · 比分 ${ev.scoreAfter}`;
    this.elClipNote.innerHTML = highlightNamesHtml(ev.note || ev.pbp || '');
    this.elClipVideo.src = ev.clipUrl;
    this.elClipVideo.load();
    this.elClipBackdrop.classList.remove('hidden');
    this.elClipVideo.play().catch(() => {});

    // Pre-fetch the small MP4 blob immediately on iOS so navigator.share fires synchronously inside user gesture!
    if (this.useIosShare) {
      this._prefetchClipFile(ev);
    }
  }

  closeVideoModal() {
    if (!this.elClipBackdrop) return;
    this.elClipVideo.pause();
    this.elClipBackdrop.classList.add('hidden');

    // Pulse the row the user just came back from so they never lose their place
    if (this.elDetailContainer && this.lastViewedEventUid) {
      const row = this.elDetailContainer.querySelector('.ledger-row.is-last-viewed');
      if (row) {
        row.classList.remove('just-returned');
        void row.offsetWidth;
        row.classList.add('just-returned');
        const rect = row.getBoundingClientRect();
        if (rect.top < 80 || rect.bottom > window.innerHeight - 20) {
          row.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }
    }
  }

  async downloadActiveClip() {
    const ev = this.activeModalEvent;
    if (!ev?.clipUrl) return;
    const filename = this._clipFilename(ev);
    const btn = this.elClipDownload;
    const origText = this.useIosShare ? '📤 存到相簿 / 分享' : '⬇ 下載影片';

    // On iPhone / iPad with Web Share File API: open native iOS Share Sheet ("儲存影片" saves straight to Photos!)
    if (this.useIosShare) {
      // Fast synchronous path if clip was already prefetched while watching
      if (this.prefetchedClip?.clipUrl === ev.clipUrl && this.prefetchedClip.file) {
        try {
          await navigator.share({ files: [this.prefetchedClip.file], title: filename });
          return;
        } catch (err) {
          if (err?.name === 'AbortError') return; // user closed Share Sheet
        }
      } else {
        btn.disabled = true;
        btn.textContent = '⏳ 準備影片中...';
        const file = await (this.prefetchPromise || this._prefetchClipFile(ev));
        btn.disabled = false;
        btn.textContent = origText;
        if (file) {
          try {
            await navigator.share({ files: [file], title: filename });
            return;
          } catch (err) {
            if (err?.name === 'AbortError') return;
          }
        }
      }
    }

    // Standard direct file download (Desktop, Android, or fallback if iOS WebView blocks share)
    btn.disabled = true;
    btn.textContent = '⏳ 下載中...';
    try {
      const resp = await fetch(ev.clipUrl);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 4000);
    } catch {
      const a = document.createElement('a');
      a.href = ev.clipUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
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

  renderLeagueFunFacts() {
    if (!this.elLeagueFfBody) return;
    if (!this.leagueFunFacts) {
      this.leagueFunFacts = computeLeagueFunFacts(this.data);
    }
    const lf = this.leagueFunFacts;
    const tab = this.leagueFfTab;
    const showAll = tab === 'all';

    const joinNames = (list, sep = '、') =>
      list.length ? list.map((x) => renderNameSpan(x.name || x.playerName)).join(sep) : '—';

    const joinPairNames = (list, sep = ' ＋ ') =>
      list.length
        ? list
            .map((x) => `${renderNameSpan(x.aName)}${sep}${renderNameSpan(x.bName)}`)
            .join('<span class="ff-slash"> ／ </span>')
        : '—';

    const joinDirectedPairs = (list, arrow = ' → ') =>
      list.length
        ? list
            .map((x) => `${renderNameSpan(x.fromName)}<span class="ff-slash">${arrow}</span>${renderNameSpan(x.toName)}`)
            .join('<span class="ff-slash"> ／ </span>')
        : '—';

    const renderCourt = () => {
      const c = lf.court;
      const lPct = c.leftWr != null ? c.leftWr : 50;
      const rPct = c.rightWr != null ? c.rightWr : 50;
      const bl = c.bestLeft;
      const br = c.bestRight;
      const bg = c.biggestGap;
      const bg0 = bg[0];
      return `
        <div class="lff-group">
          ${showAll ? '<div class="lff-group-title">🏟️ 場地統計</div>' : ''}
          <div class="lff-court-banner">
            <div class="lff-court-row">
              <div class="lff-court-side left">
                <span class="lff-side-lbl">◀ 左半場</span>
                <strong class="lff-side-pct pos">${c.leftWr != null ? `${c.leftWr.toFixed(1)}%` : '—'}</strong>
                <span class="lff-side-sub">${c.leftWins} 勝 · ${c.leftPts} 分</span>
              </div>
              <div class="lff-court-mid">
                <span>全 ${c.totalSets} 局${c.draws ? `（含 ${c.draws} 和）` : ''}</span>
              </div>
              <div class="lff-court-side right">
                <span class="lff-side-sub">${c.rightWins} 勝 · ${c.rightPts} 分</span>
                <strong class="lff-side-pct ${c.rightWr != null && c.rightWr >= 50 ? 'pos' : 'neg'}">${c.rightWr != null ? `${c.rightWr.toFixed(1)}%` : '—'}</strong>
                <span class="lff-side-lbl">右半場 ▶</span>
              </div>
            </div>
            <div class="lff-split-bar">
              <div class="lff-split-left" style="width:${lPct.toFixed(1)}%"></div>
              <div class="lff-split-right" style="width:${rPct.toFixed(1)}%"></div>
            </div>
          </div>

          <div class="lff-cards-grid cols-3">
            <div class="ff-card tone-pos">
              <div class="ff-card-title">◀ 左半場勝率王（左場 ≥6 局）</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${joinNames(bl)}</span>
                <span class="ff-card-stat">${bl[0] ? `${bl[0].lWr.toFixed(1)}%` : '—'}</span>
              </div>
              <div class="ff-card-sub">${bl.map((x) => `${renderNameSpan(x.name)} 左場 ${fmtWld(x.lw, x.ll, x.ld)}`).join(' ｜ ') || '樣本不足'}</div>
            </div>
            <div class="ff-card tone-sky">
              <div class="ff-card-title">▶ 右半場勝率王（右場 ≥6 局）</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${joinNames(br)}</span>
                <span class="ff-card-stat">${br[0] ? `${br[0].rWr.toFixed(1)}%` : '—'}</span>
              </div>
              <div class="ff-card-sub">${br.map((x) => `${renderNameSpan(x.name)} 右場 ${fmtWld(x.rw, x.rl, x.rd)}`).join(' ｜ ') || '樣本不足'}</div>
            </div>
            <div class="ff-card tone-gold">
              <div class="ff-card-title">⚖️ 左右半場反差王（雙側 ≥5 局）</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${joinNames(bg)}</span>
                <span class="ff-card-stat">${bg0 ? `差 ${bg0.absGap.toFixed(1)}%` : '—'}</span>
              </div>
              <div class="ff-card-sub">${bg0 ? `左場 ${bg0.lWr.toFixed(1)}% (${fmtWld(bg0.lw, bg0.ll, bg0.ld)}) vs 右場 ${bg0.rWr.toFixed(1)}% (${fmtWld(bg0.rw, bg0.rl, bg0.rd)})` : '樣本不足'}</div>
            </div>
          </div>
        </div>
      `;
    };

    const renderSkills = () => `
      <div class="lff-group">
        ${showAll ? '<div class="lff-group-title">👑 單項技術王（點擊卡片查看計算方式，再點一下收起）</div>' : '<div class="lff-tip-note">💡 點擊任一卡片即可展開計算公式與前 3 名排行，再點一下即可關閉；最低出賽門檻 ≥10 局</div>'}
        <div class="lff-cards-grid cols-5">
          ${lf.skillKings
            .map((sk) => {
              const w0 = sk.winners[0];
              const runnerText = sk.runnerUps
                .map((r, i) => `#${i + 2} ${renderNameSpan(r.name)} (${fmtSigned(r.score)})`)
                .join(' · ');
              return `
                <div class="ff-card lff-skill-card tone-${sk.tone}">
                  <div class="lff-skill-head">
                    <span class="ff-card-title">${sk.icon} ${sk.title}</span>
                    <span class="lff-info-badge">ⓘ 公式</span>
                  </div>
                  <div class="ff-card-main">
                    <span class="ff-card-who">${joinNames(sk.winners)}</span>
                    <span class="ff-card-stat">${w0 ? fmtSigned(w0.score) : '—'}</span>
                  </div>
                  <div class="ff-card-sub">${w0 ? w0.detail : '樣本不足'}</div>
                  <div class="lff-tooltip">
                    <div class="lff-tt-formula"><strong>計算方式：</strong>${sk.formula}</div>
                    <div class="lff-tt-meta">最低門檻：出賽 ≥${sk.minSets} 局</div>
                    ${runnerText ? `<div class="lff-tt-runners">緊追在後：${runnerText}</div>` : ''}
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      </div>
    `;

    const renderPairs = () => {
      const pr = lf.pairs;
      const pCards = [
        {
          icon: '👯',
          title: '最常同隊',
          whoHtml: joinPairNames(pr.mostTeammate),
          stat: pr.mostTeammate[0] ? `${pr.mostTeammate[0].n} 局` : '—',
          sub: pr.mostTeammate[0] ? `${fmtWld(pr.mostTeammate[0].w, pr.mostTeammate[0].l, pr.mostTeammate[0].d)} · 勝率 ${fmtWr(pr.mostTeammate[0].w, pr.mostTeammate[0].l)}` : '—',
          tone: 'sky',
        },
        {
          icon: '🧲',
          title: '最少同隊（同場 ≥3 天）',
          whoHtml: joinPairNames(pr.leastTeammate),
          stat: pr.leastTeammate[0] ? `僅 ${pr.leastTeammate[0].tmN} 局` : '—',
          sub: pr.leastTeammate[0] ? `同場 ${pr.leastTeammate[0].sharedDays} 天卻當對手高達 ${pr.leastTeammate[0].opN} 局` : '—',
          tone: 'gold',
        },
        {
          icon: '🔗',
          title: '最常站隔壁',
          whoHtml: joinPairNames(pr.mostAdjacent, ' ↔ '),
          stat: pr.mostAdjacent[0] ? `${pr.mostAdjacent[0].n} 局` : '—',
          sub: pr.mostAdjacent[0] ? `${fmtWld(pr.mostAdjacent[0].w, pr.mostAdjacent[0].l, pr.mostAdjacent[0].d)} · 勝率 ${fmtWr(pr.mostAdjacent[0].w, pr.mostAdjacent[0].l)}` : '—',
          tone: 'cyan',
        },
        {
          icon: '📐',
          title: '最少站隔壁（同隊 ≥6 局 · 排除女-女）',
          whoHtml: joinPairNames(pr.leastAdjacent, ' ↔ '),
          stat: pr.leastAdjacent[0] ? `僅 ${pr.leastAdjacent[0].adN} 次` : '—',
          sub: pr.leastAdjacent[0] ? `共同隊 ${pr.leastAdjacent[0].tmN} 局幾乎都站對角線` : '—',
          tone: 'purple',
        },
        {
          icon: '🔥',
          title: '同隊勝率最高（≥6 局）',
          whoHtml: joinPairNames(pr.bestTeammateWr),
          stat: pr.bestTeammateWr[0] ? `${pr.bestTeammateWr[0].wr.toFixed(1)}%` : '—',
          sub: pr.bestTeammateWr.map((x) => `${fmtWld(x.w, x.l, x.d)} (${x.n}局)`).join(' ｜ ') || '—',
          tone: 'pos',
        },
        {
          icon: '🚧',
          title: '同隊勝率最低（≥6 局）',
          whoHtml: joinPairNames(pr.worstTeammateWr),
          stat: pr.worstTeammateWr[0] ? `${pr.worstTeammateWr[0].wr.toFixed(1)}%` : '—',
          sub: pr.worstTeammateWr.map((x) => `${fmtWld(x.w, x.l, x.d)} (${x.n}局)`).join(' ｜ ') || '—',
          tone: 'neg',
        },
        {
          icon: '⭐',
          title: '站隔壁勝率最高（≥4 局）',
          whoHtml: joinPairNames(pr.bestAdjacentWr, ' ↔ '),
          stat: pr.bestAdjacentWr[0] ? `${pr.bestAdjacentWr[0].wr.toFixed(1)}%` : '—',
          sub: pr.bestAdjacentWr.map((x) => `${fmtWld(x.w, x.l, x.d)} (${x.n}局)`).join(' ｜ ') || '—',
          tone: 'pos',
        },
        {
          icon: '🌧️',
          title: '站隔壁勝率最低（≥4 局）',
          whoHtml: joinPairNames(pr.worstAdjacentWr, ' ↔ '),
          stat: pr.worstAdjacentWr[0] ? `${pr.worstAdjacentWr[0].wr.toFixed(1)}%` : '—',
          sub: pr.worstAdjacentWr.map((x) => `${fmtWld(x.w, x.l, x.d)} (${x.n}局)`).join(' ｜ ') || '—',
          tone: 'neg',
        },
        {
          icon: '🎯',
          title: '最佳舉攻連線（舉球 → 攻擊得分）',
          whoHtml: joinDirectedPairs(pr.bestAssistKill, ' → '),
          stat: pr.bestAssistKill[0] ? `${pr.bestAssistKill[0].count} 次` : '—',
          sub: '同一回合直接助攻得分次數全場最多',
          tone: 'gold',
        },
        {
          icon: '🧱',
          title: '攻擊最常被誰攔網（頭號天敵）',
          whoHtml: joinDirectedPairs(pr.mostBlockedPair, ' 攔死 '),
          stat: pr.mostBlockedPair[0] ? `${pr.mostBlockedPair[0].count} 次` : '—',
          sub: '單一攔網手正面封殺同一攻擊手最多次',
          tone: 'neg',
        },
      ];

      return `
        <div class="lff-group">
          ${showAll ? '<div class="lff-group-title">🤝 雙人統計</div>' : ''}
          <div class="lff-cards-grid cols-2">
            ${pCards
              .map(
                (c) => `
                  <div class="ff-card tone-${c.tone}">
                    <div class="ff-card-title">${c.icon} ${c.title}</div>
                    <div class="ff-card-main">
                      <span class="ff-card-who">${c.whoHtml}</span>
                      <span class="ff-card-stat">${c.stat}</span>
                    </div>
                    <div class="ff-card-sub">${c.sub}</div>
                  </div>
                `
              )
              .join('')}
          </div>
        </div>
      `;
    };

    const renderOthers = () => {
      const ot = lf.others;
      const sr = ot.longestServeRun;
      const lr = ot.longestRally;
      const bw = ot.bestOverallWr;
      const ww = ot.worstOverallWr;
      return `
        <div class="lff-group">
          ${showAll ? '<div class="lff-group-title">🔥 其他紀錄</div>' : ''}
          <div class="lff-cards-grid cols-2">
            <div class="ff-card tone-gold">
              <div class="ff-card-title">🔥 最長連續發球得分</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${joinNames(sr)}</span>
                <span class="ff-card-stat">${sr[0] ? `連得 ${sr[0].count} 分` : '—'}</span>
              </div>
              <div class="ff-card-sub">${sr.map((x) => `${renderNameSpan(x.playerName)}：${x.dateLabel} Set ${x.setNum} (R${x.startRally}–R${x.endRally})`).join(' ｜ ') || '—'}</div>
            </div>

            <div class="ff-card tone-cyan">
              <div class="ff-card-title">⏱️ 史上最長回合</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${lr ? `${lr.dateLabel} · Set ${lr.setNum} · 第 ${lr.rallyNum} 球` : '—'}</span>
                <span class="ff-card-stat">${lr ? `${lr.durationSec} 秒` : '—'}</span>
              </div>
              <div class="lff-rally-foot">
                <span class="ff-card-sub">${lr ? `激戰 ${lr.touchesCount} 觸球 · 比分 ${lr.scoreAfter} (${lr.winner}勝)` : '—'}</span>
                ${
                  lr
                    ? `<div class="lff-rally-btns">
                         <button class="replay-jump-btn" id="lff-longest-3d">▶ 3D 重播</button>
                         ${lr.clipUrl ? '<button class="video-jump-btn" id="lff-longest-clip">🎬 看原片</button>' : ''}
                       </div>`
                    : ''
                }
              </div>
            </div>

            <div class="ff-card tone-pos">
              <div class="ff-card-title">🍀 綜合勝率最高（≥10 局）</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${joinNames(bw)}</span>
                <span class="ff-card-stat">${bw[0] ? `${bw[0].wr.toFixed(1)}%` : '—'}</span>
              </div>
              <div class="ff-card-sub">${bw.map((x) => `${fmtWld(x.w, x.l, x.d)} · 實戰 ${x.sets} 局 · 局均 ${fmtSigned(x.advPerSet, 2)}`).join(' ｜ ') || '—'}</div>
            </div>

            <div class="ff-card tone-neg">
              <div class="ff-card-title">💔 綜合勝率最低（≥10 局）</div>
              <div class="ff-card-main">
                <span class="ff-card-who">${joinNames(ww)}</span>
                <span class="ff-card-stat">${ww[0] ? `${ww[0].wr.toFixed(1)}%` : '—'}</span>
              </div>
              <div class="ff-card-sub">${ww.map((x) => `${fmtWld(x.w, x.l, x.d)} · 實戰 ${x.sets} 局 · 局均 ${fmtSigned(x.advPerSet, 2)}`).join(' ｜ ') || '—'}</div>
            </div>
          </div>
        </div>
      `;
    };

    if (showAll) {
      this.elLeagueFfBody.innerHTML = renderCourt() + renderSkills() + renderPairs() + renderOthers();
    } else if (tab === 'court') {
      this.elLeagueFfBody.innerHTML = renderCourt();
    } else if (tab === 'skills') {
      this.elLeagueFfBody.innerHTML = renderSkills();
    } else if (tab === 'pairs') {
      this.elLeagueFfBody.innerHTML = renderPairs();
    } else {
      this.elLeagueFfBody.innerHTML = renderOthers();
    }

    // Click-to-toggle formula tooltip on skill cards (click again to close)
    this.elLeagueFfBody.querySelectorAll('.lff-skill-card').forEach((card) => {
      card.addEventListener('click', () => {
        const wasOpen = card.classList.contains('tip-open');
        this.elLeagueFfBody.querySelectorAll('.lff-skill-card.tip-open').forEach((c) => {
          c.classList.remove('tip-open');
          const b = c.querySelector('.lff-info-badge');
          if (b) b.textContent = 'ⓘ 公式';
        });
        if (!wasOpen) {
          card.classList.add('tip-open');
          const b = card.querySelector('.lff-info-badge');
          if (b) b.textContent = '✕ 收起';
        }
      });
    });

    const lr = lf.others.longestRally;
    const btn3d = this.elLeagueFfBody.querySelector('#lff-longest-3d');
    if (btn3d && lr) {
      btn3d.addEventListener('click', () => {
        if (this.onJumpToReplay) this.onJumpToReplay(lr.setKey, lr.rallyNum);
      });
    }
    const btnClip = this.elLeagueFfBody.querySelector('#lff-longest-clip');
    if (btnClip && lr?.clipUrl) {
      btnClip.addEventListener('click', () => {
        this.openVideoModal({
          date: lr.date,
          dateLabel: lr.dateLabel,
          setNum: lr.setNum,
          rallyNum: lr.rallyNum,
          scoreAfter: lr.scoreAfter,
          customSub: `史上最長回合 · 激戰 ${lr.durationSec} 秒 (${lr.touchesCount} 觸球) · 比分 ${lr.scoreAfter}`,
          note: lr.note,
          clipUrl: lr.clipUrl,
        });
      });
    }
  }

  renderLeaderboard() {
    const sorted = [...this.data.players].sort((a, b) => {
      const va = this._getMetric(a, this.sortKey);
      const vb = this._getMetric(b, this.sortKey);
      if (vb !== va) return this.sortDir === 'desc' ? vb - va : va - vb;
      return b.advancedScore - a.advancedScore;
    });

    this.elLeaderboardBody.innerHTML = sorted
      .map((p, idx) => {
        const isSel = p.id === this.selectedPlayerId;
        const eventCells = BREAKDOWN_ORDER.map((c) => {
          const val = p.breakdown[c] || 0;
          return `<td class="num ${val === 0 ? 'muted' : ''}">${val || '·'}</td>`;
        }).join('');
        const dateCells = this.data.matches
          .map((m) => {
            const val = p.byDate[m.date];
            return `<td class="num ${val != null ? signClass(val) : 'muted'}">${fmtSigned(val)}</td>`;
          })
          .join('');
        return `
          <tr class="${isSel ? 'selected-row' : ''}" data-player-id="${p.id}">
            <td class="num">#${idx + 1}</td>
            <td class="player-name-cell sticky-player">
              ${renderNamePill(p.name, p.id)}
            </td>
            <td class="num">${p.datesPlayed}場</td>
            <td class="num">${p.effectiveSets}</td>
            <td class="num bold ${signClass(p.advPerSet)}">${fmtSigned(p.advPerSet, 2)}</td>
            <td class="num ${signClass(p.advancedScore)}">${fmtSigned(p.advancedScore)}</td>
            ${eventCells}
            ${dateCells}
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
              <div class="hof-player">${renderNameSpan(item.playerName, item.playerId)}</div>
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

    // Group per-set stats by match date (chronological)
    const dateMap = new Map();
    for (const s of p.bySet) {
      if (!dateMap.has(s.date)) {
        dateMap.set(s.date, {
          date: s.date,
          dateLabel: s.dateLabel,
          setsCount: 0,
          score: 0,
        });
      }
      const g = dateMap.get(s.date);
      g.setsCount += 1;
      g.score = Math.round((g.score + s.advancedScore) * 10) / 10;
    }
    const dateGroups = Array.from(dateMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    const dateScopedEvents = p.events.filter((ev) => {
      if (this.filterDate !== 'all' && ev.date !== this.filterDate) return false;
      if (this.filterSet !== 'all' && String(ev.setNum) !== this.filterSet) return false;
      return true;
    });

    const scopedCounts = {};
    for (const ev of dateScopedEvents) {
      scopedCounts[ev.code] = (scopedCounts[ev.code] || 0) + 1;
    }

    const hasFilter = this.filterDate !== 'all' || this.filterSet !== 'all' || this.filterCode !== 'all';
    const filteredEvents = dateScopedEvents.filter((ev) => {
      if (this.filterCode !== 'all' && ev.code !== this.filterCode) return false;
      return true;
    });

    const sumAll = filteredEvents.reduce((acc, e) => acc + e.delta, 0);
    const sumPos = filteredEvents.filter((e) => e.delta > 0).reduce((acc, e) => acc + e.delta, 0);
    const sumNeg = filteredEvents.filter((e) => e.delta < 0).reduce((acc, e) => acc + e.delta, 0);

    const attackKills = p.breakdown.attack_kill || 0;
    const greatDigs = p.breakdown.great_dig || 0;
    const activeDateObj = dateGroups.find((g) => g.date === this.filterDate);
    const scopeHint =
      this.filterSet !== 'all' && activeDateObj
        ? `（${activeDateObj.dateLabel} Set ${this.filterSet}）`
        : activeDateObj
          ? `（${activeDateObj.dateLabel}）`
          : '（全系列）';

    this.elDetailContainer.innerHTML = `
      <!-- Player Header -->
      <div class="detail-header">
        <div class="detail-identity">
          <span class="detail-rank-badge">總排名 #${p.rank}</span>
          <h2 class="detail-player-name pname-hl">${p.name}</h2>
          <span class="detail-meta-pill">出席 ${p.datesPlayed} 場 · 實戰 ${p.effectiveSets} 局（${p.ralliesPlayed} 球）· ${(p.draws || 0) > 0 ? `勝-敗-和 ${p.wins}-${p.losses}-${p.draws}` : `勝-敗 ${p.wins}-${p.losses}`}</span>
          ${
            p.bestSetLabels?.length
              ? `<span class="detail-meta-pill gold">最佳單局：${p.bestSetLabels.join('、')} (${fmtSigned(p.bestSetScore)})</span>`
              : ''
          }
        </div>
      </div>

      <!-- 4 Key Score Summary Cards -->
      <div class="detail-score-grid">
        <div class="dscore-box primary">
          <span class="dscore-lbl">局均</span>
          <span class="dscore-val ${signClass(p.advPerSet)}">${fmtSigned(p.advPerSet, 2)}</span>
          <span class="dscore-sub">實戰 ${p.effectiveSets} 局（${p.ralliesPlayed} 球）</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">累計總分</span>
          <span class="dscore-val ${signClass(p.advancedScore)}">${fmtSigned(p.advancedScore)}</span>
          <span class="dscore-sub">全 ${p.events.length} 筆計分事件總和</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">攻擊得分</span>
          <span class="dscore-val ${attackKills > 0 ? 'pos' : 'zero'}">${attackKills} 次</span>
          <span class="dscore-sub">累計貢獻 ${fmtSigned(attackKills)}</span>
        </div>
        <div class="dscore-box">
          <span class="dscore-lbl">神救球</span>
          <span class="dscore-val ${greatDigs > 0 ? 'pos' : 'zero'}">${greatDigs} 次</span>
          <span class="dscore-sub">累計貢獻 ${fmtSigned(greatDigs * 0.5)}</span>
        </div>
      </div>

      <!-- Detail View Sub-Tabs -->
      <div class="detail-tabs-bar" role="tablist">
        <button class="detail-tab-btn ${this.detailTab === 'ledger' ? 'active' : ''}" data-dtab="ledger" role="tab">
          📋 逐場得分與原片明細
        </button>
        <button class="detail-tab-btn ${this.detailTab === 'funfacts' ? 'active' : ''}" data-dtab="funfacts" role="tab">
          🎲 趣味數據 ＆ 球友默契
        </button>
      </div>

      ${this.detailTab === 'funfacts' ? this._renderFunFactsHtml(p) : `
      <!-- Per-Date Breakdown Pills -->
      <div class="detail-subblock">
        <div class="subblock-title">
          <span>各場次得分表現</span>
          <span class="subblock-hint">點擊任一日期可篩選該場所有得失分球號</span>
        </div>
        <div class="set-pills-row">
          <button class="set-pill-btn ${this.filterDate === 'all' && this.filterSet === 'all' ? 'active' : ''}" data-date="all">
            全部 ${dateGroups.length} 場 (${fmtSigned(p.advancedScore)})
          </button>
          ${dateGroups
            .map((g) => {
              const act = this.filterDate === g.date;
              return `
                <button class="set-pill-btn ${signClass(g.score)} ${act ? 'active' : ''}" data-date="${g.date}">
                  <span>${g.dateLabel} (${g.setsCount}局)</span>
                  <strong>${fmtSigned(g.score)}</strong>
                </button>
              `;
            })
            .join('')}
        </div>
      </div>

      <!-- 15-Category Breakdown Chips -->
      <div class="detail-subblock">
        <div class="subblock-title">
          <span>15 項技術細項拆解 ${scopeHint}</span>
          <span class="subblock-hint">點擊任一細項可直接列出該動作對應的每一球</span>
        </div>
        <div class="breakdown-chips">
          <button class="bd-chip ${this.filterCode === 'all' ? 'active' : ''}" data-code="all">
            全部細項 <strong>${dateScopedEvents.length}</strong>
          </button>
          ${BREAKDOWN_ORDER.map((code) => {
            const cnt = scopedCounts[code] || 0;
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

      <!-- Rally-by-Rally Event Ledger (single unified page scroll, no redundant dropdown filter bar) -->
      <div class="detail-subblock">
        <div class="ledger-toolbar">
          <div class="ledger-sum-pill">
            顯示 <strong>${filteredEvents.length}</strong> 筆事件 · 合計
            <strong class="${signClass(sumAll)}">${fmtSigned(sumAll)}</strong>
            <span class="sum-split">（正分 <span class="pos">${fmtSigned(sumPos)}</span> ／ 扣分 <span class="neg">${fmtSigned(sumNeg)}</span>）</span>
          </div>
          ${hasFilter ? '<button class="chip-btn" id="f-reset">✕ 清除篩選</button>' : ''}
        </div>

        <div class="event-ledger-list" id="event-ledger-list">
          ${
            filteredEvents.length === 0
              ? '<div class="ledger-empty">目前篩選條件下沒有符合的得失分紀錄。</div>'
              : filteredEvents
                  .map((ev, idx) => {
                    const meta = EVENT_META[ev.code] || { label: ev.code };
                    const isPos = ev.delta > 0;
                    const isLast = ev._uid === this.lastViewedEventUid;
                    const isWatched = this.watchedEventUids.has(ev._uid);
                    const stateCls = isLast ? 'is-last-viewed' : isWatched ? 'is-watched' : '';
                    const viewedBadge = isLast
                      ? '<span class="ledger-viewed-badge last">👁 剛看過</span>'
                      : isWatched
                        ? '<span class="ledger-viewed-badge done">✓ 已看</span>'
                        : '';
                    return `
                      <div class="ledger-row ${isPos ? 'pos' : 'neg'} ${stateCls}" data-ev-uid="${ev._uid}">
                        <div class="ledger-row-top">
                          <div class="ledger-left-meta">
                            <span class="ledger-match-badge">${ev.dateLabel} · Set ${ev.setNum} · 第 ${ev.rallyNum} 球</span>
                            <span class="ledger-time">${ev.serveTime} · 比分 ${ev.scoreAfter} (${ev.winner}勝)</span>
                            <span class="ledger-code-badge ${isPos ? 'pos' : 'neg'}">${meta.label}</span>
                            <span class="ledger-delta ${isPos ? 'pos' : 'neg'}">${fmtSigned(ev.delta)}</span>
                            ${viewedBadge}
                          </div>
                          <div class="ledger-actions">
                            <button
                              class="replay-jump-btn"
                              data-ev-idx="${idx}"
                              data-set-key="${ev.setKey}"
                              data-rally-num="${ev.rallyNum}"
                              title="跳轉到 3D 動畫重播這一球"
                            >▶ 3D 重播</button>
                            ${
                              ev.clipUrl
                                ? `<button
                                     class="video-jump-btn ${isWatched ? 'watched' : ''}"
                                     data-ev-idx="${idx}"
                                     title="直接在網頁播放本球實戰原片片段"
                                   >🎬 看原片</button>`
                                : ''
                            }
                          </div>
                        </div>
                        <div class="ledger-note">${highlightNamesHtml(ev.note || ev.pbp)}</div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </div>
      `}
    `;

    this.elDetailContainer.querySelectorAll('.detail-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.dtab;
        if (nextTab && nextTab !== this.detailTab) {
          this.detailTab = nextTab;
          this.renderPlayerDetail();
        }
      });
    });

    if (this.detailTab === 'funfacts') {
      this._bindFunFactsEvents();
      return;
    }

    this.elDetailContainer.querySelectorAll('.set-pill-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterDate = btn.dataset.date;
        this.filterSet = 'all';
        this.filterCode = 'all';
        this.renderPlayerDetail();
      });
    });

    this.elDetailContainer.querySelectorAll('.bd-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.filterCode = this.filterCode === btn.dataset.code ? 'all' : btn.dataset.code;
        this.renderPlayerDetail();
      });
    });

    const resetBtn = this.elDetailContainer.querySelector('#f-reset');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        this.filterDate = 'all';
        this.filterSet = 'all';
        this.filterSign = 'all';
        this.filterCode = 'all';
        this.renderPlayerDetail();
      });
    }

    this.elDetailContainer.querySelectorAll('.replay-jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ev = filteredEvents[Number(btn.dataset.evIdx)];
        if (ev) this._markEventViewed(ev, { watchedClip: false });
        const setKey = btn.dataset.setKey;
        const rallyNum = Number(btn.dataset.rallyNum);
        if (this.onJumpToReplay) {
          this.onJumpToReplay(setKey, rallyNum);
        }
      });
    });

    this.elDetailContainer.querySelectorAll('.video-jump-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ev = filteredEvents[Number(btn.dataset.evIdx)];
        if (ev) this.openVideoModal(ev);
      });
    });
  }

  _pickEligible(rels, countKey, wrKey, desiredMin) {
    for (let m = desiredMin; m >= 1; m--) {
      const list = rels.filter((r) => r[countKey] >= m && r[wrKey] !== null);
      if (list.length > 0) return { list, usedMin: m };
    }
    return { list: [], usedMin: desiredMin };
  }

  _renderFunFactsHtml(p) {
    if (!this.funFactsMap) {
      this.funFactsMap = computeAllFunFacts(this.data);
    }
    const ff = this.funFactsMap.get(p.id);
    if (!ff) return '<div class="ledger-empty">尚無趣味統計資料。</div>';

    const { left, right, relations } = ff;
    const lrBadge = (() => {
      if (left.wr == null && right.wr == null) return { text: '場次累積中', cls: 'muted' };
      if (left.wr != null && right.wr == null) return { text: '全場都在左半場出賽', cls: 'pos' };
      if (right.wr != null && left.wr == null) return { text: '全場都在右半場出賽', cls: 'pos' };
      const diff = left.wr - right.wr;
      if (diff >= 12) return { text: `左場守護神（左場勝率 +${diff.toFixed(1)}%）`, cls: 'pos' };
      if (diff <= -12) return { text: `右場戰神（右場勝率 +${Math.abs(diff).toFixed(1)}%）`, cls: 'pos' };
      return { text: '左右半場均衡體質', cls: 'zero' };
    })();

    const mostTm = [...relations].filter((r) => r.tmN > 0).sort((a, b) => b.tmN - a.tmN || (b.tmWr ?? -1) - (a.tmWr ?? -1))[0];
    const mostAdj = [...relations].filter((r) => r.adN > 0).sort((a, b) => b.adN - a.adN || (b.adWr ?? -1) - (a.adWr ?? -1))[0];
    const mostOpp = [...relations].filter((r) => r.opN > 0).sort((a, b) => b.opN - a.opN || b.opL - a.opL)[0];

    const tmPick = this._pickEligible(relations, 'tmN', 'tmWr', this.ffMinSets);
    const bestTm = [...tmPick.list].sort((a, b) => b.tmWr - a.tmWr || b.tmN - a.tmN)[0];
    const worstTm = [...tmPick.list].sort((a, b) => a.tmWr - b.tmWr || b.tmN - a.tmN)[0];

    const adjPick = this._pickEligible(relations, 'adN', 'adWr', Math.min(this.ffMinSets, 3));
    const bestAdj = [...adjPick.list].sort((a, b) => b.adWr - a.adWr || b.adN - a.adN)[0];
    const worstAdj = [...adjPick.list].sort((a, b) => a.adWr - b.adWr || b.adN - a.adN)[0];

    const cards = [
      {
        icon: '👯',
        title: '最常同隊（常駐搭檔）',
        whoHtml: mostTm ? renderNameSpan(mostTm.name, mostTm.id) : '—',
        stat: mostTm ? `${mostTm.tmN} 局` : '—',
        sub: mostTm ? `${fmtWld(mostTm.tmW, mostTm.tmL, mostTm.tmD)} · 勝率 ${fmtWr(mostTm.tmW, mostTm.tmL)}` : '尚無同隊紀錄',
        tone: 'sky',
      },
      {
        icon: '🧲',
        title: '最常站隔壁（黏踢踢鄰居）',
        whoHtml: mostAdj ? renderNameSpan(mostAdj.name, mostAdj.id) : '—',
        stat: mostAdj ? `${mostAdj.adN} 局` : '—',
        sub: mostAdj
          ? `同隊 ${mostAdj.tmN} 局中有 ${mostAdj.adN} 局站隔壁（${fmtWld(mostAdj.adW, mostAdj.adL, mostAdj.adD)}）`
          : '尚無站隔壁紀錄',
        tone: 'cyan',
      },
      {
        icon: '⚔️',
        title: '最常當對手（頭號宿敵）',
        whoHtml: mostOpp ? renderNameSpan(mostOpp.name, mostOpp.id) : '—',
        stat: mostOpp ? `${mostOpp.opN} 局` : '—',
        sub: mostOpp ? `對戰 ${fmtWld(mostOpp.opW, mostOpp.opL, mostOpp.opD)} · 勝率 ${fmtWr(mostOpp.opW, mostOpp.opL)}` : '尚無對手紀錄',
        tone: 'gold',
      },
      {
        icon: '🔥',
        title: `同隊勝率最高（≥${tmPick.usedMin}局）`,
        whoHtml: bestTm ? renderNameSpan(bestTm.name, bestTm.id) : '—',
        stat: bestTm ? `${bestTm.tmWr.toFixed(1)}%` : '—',
        sub: bestTm ? `${fmtWld(bestTm.tmW, bestTm.tmL, bestTm.tmD)} · 共同隊 ${bestTm.tmN} 局` : '樣本不足',
        tone: 'pos',
      },
      {
        icon: '🚧',
        title: `同隊勝率最低（≥${tmPick.usedMin}局）`,
        whoHtml: worstTm ? renderNameSpan(worstTm.name, worstTm.id) : '—',
        stat: worstTm ? `${worstTm.tmWr.toFixed(1)}%` : '—',
        sub: worstTm ? `${fmtWld(worstTm.tmW, worstTm.tmL, worstTm.tmD)} · 共同隊 ${worstTm.tmN} 局` : '樣本不足',
        tone: 'neg',
      },
      {
        icon: '⭐',
        title: `神鄰居 vs 地雷鄰居（≥${adjPick.usedMin}局）`,
        whoHtml: bestAdj && worstAdj
          ? (bestAdj.id === worstAdj.id
              ? renderNameSpan(bestAdj.name, bestAdj.id)
              : `${renderNameSpan(bestAdj.name, bestAdj.id)} <span class="ff-slash">/</span> ${renderNameSpan(worstAdj.name, worstAdj.id)}`)
          : '—',
        stat: bestAdj && worstAdj
          ? (bestAdj.id === worstAdj.id ? `${bestAdj.adWr.toFixed(0)}%` : `${bestAdj.adWr.toFixed(0)}% vs ${worstAdj.adWr.toFixed(0)}%`)
          : '—',
        sub: bestAdj && worstAdj
          ? (bestAdj.id === worstAdj.id
              ? `${fmtWld(bestAdj.adW, bestAdj.adL, bestAdj.adD)}`
              : `神鄰居 ${fmtWld(bestAdj.adW, bestAdj.adL, bestAdj.adD)} ｜ 苦主 ${fmtWld(worstAdj.adW, worstAdj.adL, worstAdj.adD)}`)
          : '樣本不足',
        tone: 'purple',
      },
    ];

    const sortedRels = [...relations].sort((a, b) => {
      const va = a[this.ffSortKey];
      const vb = b[this.ffSortKey];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (vb !== va) return this.ffSortDir === 'desc' ? vb - va : va - vb;
      return b.tmN - a.tmN;
    });

    const thArrow = (key, label) => {
      const active = this.ffSortKey === key;
      return `<th class="ff-sort-th ${active ? 'sort-active' : ''}" data-ff-sort="${key}">${label}${active ? (this.ffSortDir === 'desc' ? ' ▼' : ' ▲') : ''}</th>`;
    };

    const leftPct = left.wr != null ? left.wr : 0;
    const rightPct = right.wr != null ? right.wr : 0;

    return `
      <!-- 1. Left vs Right Court Split -->
      <div class="detail-subblock ff-block">
        <div class="subblock-title">
          <span>🧭 場地體質：左半場 vs 右半場勝率</span>
          <span class="ff-lr-badge ${lrBadge.cls}">${lrBadge.text}</span>
        </div>
        <div class="ff-lr-grid">
          <div class="ff-lr-card">
            <div class="ff-lr-top">
              <span class="ff-lr-side">◀ 左半場（${left.n} 局）</span>
              <span class="ff-lr-pct ${wrClass(left.wr)}">${fmtWr(left.w, left.l)}</span>
            </div>
            <div class="ff-lr-track">
              <div class="ff-lr-fill ${wrClass(left.wr)}" style="width: ${leftPct.toFixed(1)}%"></div>
            </div>
            <div class="ff-lr-meta">
              <span>戰績 <strong>${fmtWld(left.w, left.l, left.d)}</strong></span>
              <span>左場局均 <strong class="${left.avg != null ? signClass(left.avg) : 'muted'}">${fmtSigned(left.avg, 2)}</strong></span>
            </div>
          </div>

          <div class="ff-lr-card">
            <div class="ff-lr-top">
              <span class="ff-lr-side">右半場（${right.n} 局） ▶</span>
              <span class="ff-lr-pct ${wrClass(right.wr)}">${fmtWr(right.w, right.l)}</span>
            </div>
            <div class="ff-lr-track">
              <div class="ff-lr-fill ${wrClass(right.wr)}" style="width: ${rightPct.toFixed(1)}%"></div>
            </div>
            <div class="ff-lr-meta">
              <span>戰績 <strong>${fmtWld(right.w, right.l, right.d)}</strong></span>
              <span>右場局均 <strong class="${right.avg != null ? signClass(right.avg) : 'muted'}">${fmtSigned(right.avg, 2)}</strong></span>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. 6 Highlight Cards + Threshold Toggle -->
      <div class="detail-subblock ff-block">
        <div class="subblock-title">
          <span>🎲 球友默契亮點卡</span>
          <div class="ff-threshold-bar">
            <span class="subblock-hint">勝率門檻：</span>
            ${[2, 3, 4]
              .map(
                (m) =>
                  `<button class="ff-pill-btn ${this.ffMinSets === m ? 'active' : ''}" data-ff-min="${m}">≥${m}局</button>`
              )
              .join('')}
          </div>
        </div>
        <div class="ff-cards-grid">
          ${cards
            .map(
              (c) => `
                <div class="ff-card tone-${c.tone}">
                  <div class="ff-card-title">${c.icon} ${c.title}</div>
                  <div class="ff-card-main">
                    <span class="ff-card-who">${c.whoHtml}</span>
                    <span class="ff-card-stat">${c.stat}</span>
                  </div>
                  <div class="ff-card-sub">${c.sub}</div>
                </div>
              `
            )
            .join('')}
        </div>
      </div>

      <!-- 3. Sortable Peer Relationship Table -->
      <div class="detail-subblock ff-block">
        <div class="subblock-title">
          <span>📋 ${renderNameSpan(p.name, p.id)} 與所有 ${relations.length} 位球友互動明細表</span>
          <span class="subblock-hint">點擊欄位標題可排序；點擊任一球友可直接切換檢視他的數據</span>
        </div>
        <div class="stats-table-wrap">
          <table class="stats-table ff-rel-table">
            <thead>
              <tr>
                <th class="sticky-player">球友</th>
                ${thArrow('tmN', '同隊局數')}
                ${thArrow('tmWr', '同隊勝率')}
                ${thArrow('adN', '站隔壁局數')}
                ${thArrow('adWr', '站隔壁勝率')}
                ${thArrow('opN', '當對手局數')}
                ${thArrow('opWr', '對戰勝率')}
                ${thArrow('avgWith', `同隊時${renderNameSpan(p.name, p.id)}局均`)}
              </tr>
            </thead>
            <tbody>
              ${sortedRels
                .map(
                  (r) => `
                    <tr class="ff-peer-row" data-peer-id="${r.id}">
                      <td class="player-name-cell sticky-player">${renderNamePill(r.name, r.id)}</td>
                      <td class="num bold">${r.tmN || '·'}</td>
                      <td class="num ${wrClass(r.tmWr)}">
                        ${r.tmN ? `<strong>${fmtWr(r.tmW, r.tmL)}</strong> <span class="ff-wld-sub">(${fmtWld(r.tmW, r.tmL, r.tmD)})</span>` : '—'}
                      </td>
                      <td class="num bold">${r.adN || '·'}</td>
                      <td class="num ${wrClass(r.adWr)}">
                        ${r.adN ? `<strong>${fmtWr(r.adW, r.adL)}</strong> <span class="ff-wld-sub">(${fmtWld(r.adW, r.adL, r.adD)})</span>` : '—'}
                      </td>
                      <td class="num bold">${r.opN || '·'}</td>
                      <td class="num ${wrClass(r.opWr)}">
                        ${r.opN ? `<strong>${fmtWr(r.opW, r.opL)}</strong> <span class="ff-wld-sub">(${fmtWld(r.opW, r.opL, r.opD)})</span>` : '—'}
                      </td>
                      <td class="num bold ${r.avgWith == null ? 'muted' : r.avgWith >= p.advPerSet ? 'pos' : 'neg'}">
                        ${fmtSigned(r.avgWith, 2)}
                      </td>
                    </tr>
                  `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  _bindFunFactsEvents() {
    this.elDetailContainer.querySelectorAll('.ff-pill-btn[data-ff-min]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.ffMinSets = Number(btn.dataset.ffMin);
        this.renderPlayerDetail();
      });
    });

    this.elDetailContainer.querySelectorAll('.ff-sort-th[data-ff-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.ffSort;
        if (this.ffSortKey === key) {
          this.ffSortDir = this.ffSortDir === 'desc' ? 'asc' : 'desc';
        } else {
          this.ffSortKey = key;
          this.ffSortDir = 'desc';
        }
        this.renderPlayerDetail();
      });
    });

    this.elDetailContainer.querySelectorAll('.ff-peer-row[data-peer-id]').forEach((tr) => {
      tr.addEventListener('click', () => {
        this.selectPlayer(tr.dataset.peerId, { tab: 'funfacts', scrollToDetail: true });
      });
    });
  }
}
