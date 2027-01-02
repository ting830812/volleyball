import './style.css';
import * as THREE from 'three';
import { PLAYERS } from './data/players.js';
import { matchCatalog } from './data/matches.js';
import {
  evaluatePlayerAtTime,
  formatMatchTime,
} from './data/rallyEngine.js';
import { createCourt } from './scene/court.js';
import { PlayerRig } from './scene/playerRig.js';
import { BallSystem } from './scene/ballSystem.js';
import { CameraSystem } from './scene/cameraSystem.js';
import { StatsView } from './ui/statsView.js';
import { highlightNamesHtml, renderNameSpan } from './ui/nameHighlighter.js';

// ===== 1. THREE.JS SCENE SETUP =====
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b1222);
scene.fog = new THREE.FogExp2(0x0b1222, 0.014);

const camera = new THREE.PerspectiveCamera(
  48,
  window.innerWidth / window.innerHeight,
  0.08,
  120
);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
container.appendChild(renderer.domElement);

// Build Court & Camera
const court = createCourt(scene);
const cameraSystem = new CameraSystem(camera, renderer.domElement);

// Build 12 Player Rigs (reused & updated per rally/set)
let activeSet = matchCatalog.getDefaultSet();
let currentRallyIndex = 0;
let rally = activeSet.rallies[0];

const ballSystem = new BallSystem(scene, rally);

let playerRigs = {};
let clickableMeshes = [];

function rebuildPlayerRigs(rosterMap) {
  for (const rig of Object.values(playerRigs)) {
    scene.remove(rig.root);
  }
  playerRigs = {};
  clickableMeshes = [];
  const showLabels = document.getElementById('toggle-labels')?.checked ?? true;
  // Build rigs for every player who appears in this set (12, or 13 if mid-set sub occurred)
  const setPlayerIds = new Set();
  for (const r of activeSet.rallies) {
    for (const pid of r.rotations.left) setPlayerIds.add(pid);
    for (const pid of r.rotations.right) setPlayerIds.add(pid);
  }
  for (const id of setPlayerIds) {
    const pData = rosterMap[id] || PLAYERS[id];
    if (!pData) continue;
    const rig = new PlayerRig({ ...pData });
    rig.setLabelVisible(showLabels);
    scene.add(rig.root);
    playerRigs[id] = rig;
    clickableMeshes.push(rig.hitMesh);
  }
}

rebuildPlayerRigs(activeSet.roster);

// ===== 2. PLAYBACK STATE =====
const state = {
  t: 0.0,
  isPlaying: true,
  speed: 1.0,
  endMode: 'loop', // 'loop' | 'auto_next' | 'stop'
  activeEventIdx: -1,
  isScrubbing: false,
  wasPlayingBeforeScrub: false,
  rallyFilter: 'all',
};

// ===== 3. DOM ELEMENTS =====
const elSelectDate = document.getElementById('select-date');
const elSelectSet = document.getElementById('select-set');
const elSelectRally = document.getElementById('select-rally');
const elBtnPrevRally = document.getElementById('btn-prev-rally');
const elBtnNextRally = document.getElementById('btn-next-rally');
const elBtnToggleVideo = document.getElementById('btn-toggle-video');
const elYtLink = document.getElementById('yt-link');
const elVideoPip = document.getElementById('video-pip');
const elVideoPipTitle = document.getElementById('video-pip-title');
const elVideoPipSizeBtn = document.getElementById('video-pip-size-btn');
const elVideoPipCloseBtn = document.getElementById('video-pip-close-btn');
const elPipVideo = document.getElementById('pip-video');

let isVideoPipOpen = false;
let isSyncingVideo = false;

function map3dToVideoTime(t3d) {
  const vdur = elPipVideo.duration;
  if (!isFinite(vdur) || vdur <= 0 || !rally || rally.duration <= 0) return Math.max(0, t3d);
  return Math.max(0, Math.min(Math.max(0, vdur - 0.04), (t3d / rally.duration) * vdur));
}

function mapVideoTo3dTime(vt) {
  const vdur = elPipVideo.duration;
  if (!isFinite(vdur) || vdur <= 0 || !rally || rally.duration <= 0) return Math.max(0, vt);
  return Math.max(0, Math.min(rally.duration, (vt / vdur) * rally.duration));
}

function alignPipVideoTo3d(shouldPlay) {
  if (!isVideoPipOpen || !elPipVideo) return;
  const apply = () => {
    isSyncingVideo = true;
    elPipVideo.playbackRate = state.speed;
    elPipVideo.currentTime = map3dToVideoTime(state.t);
    if (shouldPlay) {
      elPipVideo.play().catch(() => {});
    } else {
      elPipVideo.pause();
    }
    setTimeout(() => {
      isSyncingVideo = false;
    }, 60);
  };

  if (elPipVideo.readyState >= 1) {
    apply();
  } else {
    elPipVideo.addEventListener('loadedmetadata', apply, { once: true });
  }
}

function syncPipVideoSource(shouldPlay) {
  if (!rally) return;
  const clipSrc = rally.clipUrl || '';
  elVideoPipTitle.textContent = `🎬 實戰原片 · ${activeSet.dateLabel} Set ${activeSet.setNumber} 第 ${rally.id} 球`;
  if (!isVideoPipOpen) return;
  if (elPipVideo.dataset.clipSrc !== clipSrc) {
    isSyncingVideo = true;
    elPipVideo.dataset.clipSrc = clipSrc;
    elPipVideo.src = clipSrc;
    elPipVideo.load();
    isSyncingVideo = false;
  }
  alignPipVideoTo3d(shouldPlay);
}

function setVideoPipOpen(open) {
  isVideoPipOpen = open;
  elVideoPip.classList.toggle('hidden', !open);
  elBtnToggleVideo.classList.toggle('active', open);
  if (open) {
    syncPipVideoSource(state.isPlaying);
  } else {
    isSyncingVideo = true;
    elPipVideo.pause();
    isSyncingVideo = false;
  }
}

// Bidirectional sync: controls on the <video> player also drive 3D animation!
elPipVideo.addEventListener('play', () => {
  if (isSyncingVideo || !isVideoPipOpen) return;
  isSyncingVideo = true;
  if (state.t >= rally.duration - 0.05) state.t = 0;
  setPlaying(true, false);
  isSyncingVideo = false;
});

elPipVideo.addEventListener('pause', () => {
  if (isSyncingVideo || !isVideoPipOpen || state.isScrubbing) return;
  // Ignore automatic pause fired right at 'ended'
  if (isFinite(elPipVideo.duration) && elPipVideo.currentTime >= elPipVideo.duration - 0.08) return;
  isSyncingVideo = true;
  setPlaying(false, false);
  isSyncingVideo = false;
});

elPipVideo.addEventListener('seeked', () => {
  if (isSyncingVideo || !isVideoPipOpen || state.isScrubbing) return;
  state.t = mapVideoTo3dTime(elPipVideo.currentTime);
  updateSceneForTime(state.t, 0.016);
});

elPipVideo.addEventListener('timeupdate', () => {
  if (isSyncingVideo || !isVideoPipOpen || state.isScrubbing) return;
  if (elPipVideo.paused) {
    state.t = mapVideoTo3dTime(elPipVideo.currentTime);
    updateSceneForTime(state.t, 0.016);
  }
});

elPipVideo.addEventListener('ended', () => {
  if (!isVideoPipOpen) return;
  if (state.endMode === 'auto_next' && currentRallyIndex < activeSet.rallies.length - 1) {
    loadRally(currentRallyIndex + 1, true);
  } else if (state.endMode === 'loop' || state.endMode === 'auto_next') {
    state.t = 0;
    alignPipVideoTo3d(true);
  } else {
    state.t = rally.duration;
    setPlaying(false, false);
  }
});

elBtnToggleVideo.addEventListener('click', () => setVideoPipOpen(!isVideoPipOpen));
elVideoPipCloseBtn.addEventListener('click', () => setVideoPipOpen(false));
elVideoPipSizeBtn.addEventListener('click', () => {
  const expanded = elVideoPip.classList.toggle('expanded');
  elVideoPipSizeBtn.textContent = expanded ? '⤡' : '⤢';
  elVideoPipSizeBtn.title = expanded ? '縮小影片視窗' : '放大影片視窗';
});

const elClock = document.getElementById('match-clock');
const elNameLeft = document.getElementById('name-left');
const elNameRight = document.getElementById('name-right');
const elScoreLeft = document.getElementById('score-left');
const elScoreRight = document.getElementById('score-right');
const elPillLeft = document.getElementById('pill-left');
const elPillRight = document.getElementById('pill-right');

const elLiveBanner = document.getElementById('live-banner');
const elBannerTag = document.getElementById('banner-tag');
const elBannerHeadline = document.getElementById('banner-headline');
const elBannerDetail = document.getElementById('banner-detail');

const elPovBadge = document.getElementById('pov-badge');
const elPovBadgeText = document.getElementById('pov-badge-text');
const elPovExitBtn = document.getElementById('pov-exit-btn');

const elSidePanel = document.getElementById('side-panel');
const elTogglePanelBtn = document.getElementById('toggle-panel-btn');
const elReopenPanelBtn = document.getElementById('reopen-panel-btn');
const elMobilePanelBtn = document.getElementById('mobile-panel-btn');
const elDrawerBackdrop = document.getElementById('drawer-backdrop');
const elOpenStatsBtn = document.getElementById('open-stats-btn');
const elStatsPage = document.getElementById('stats-page');

let isStatsViewOpen = false;
let wasPlayingBeforeStats = true;

const statsView = new StatsView(elStatsPage, {
  onBackToReplay: () => setStatsViewOpen(false),
  onJumpToReplay: (setKey, rallyNum) => {
    setStatsViewOpen(false);
    if (activeSet.key !== setKey) {
      loadSet(setKey, Math.max(0, rallyNum - 1));
    } else {
      loadRally(Math.max(0, rallyNum - 1), true);
    }
    populateDateAndSetSelectors();
  },
});

function setStatsViewOpen(open, pushHash = true) {
  isStatsViewOpen = open;
  if (open) {
    wasPlayingBeforeStats = state.isPlaying;
    setPlaying(false);
    if (isVideoPipOpen) elPipVideo.pause();
    statsView.mount();
    elStatsPage.classList.remove('hidden');
    if (pushHash && window.location.hash !== '#stats') {
      window.location.hash = 'stats';
    }
  } else {
    statsView.closeVideoModal();
    elStatsPage.classList.add('hidden');
    if (pushHash && window.location.hash === '#stats') {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    if (wasPlayingBeforeStats) setPlaying(true);
  }
}

elOpenStatsBtn.addEventListener('click', () => setStatsViewOpen(true));
window.addEventListener('hashchange', () => {
  setStatsViewOpen(window.location.hash === '#stats', false);
});

const isMobileLayout = () => window.innerWidth <= 860;

function setSidePanelOpen(open) {
  elSidePanel.classList.toggle('collapsed', !open);
  elLiveBanner.classList.toggle('panel-collapsed', !open);
  if (isMobileLayout()) {
    elDrawerBackdrop.classList.toggle('hidden', !open);
    elReopenPanelBtn.classList.add('hidden');
  } else {
    elDrawerBackdrop.classList.add('hidden');
    elReopenPanelBtn.classList.toggle('hidden', open);
  }
}

const elBtnPlay = document.getElementById('btn-play');
const elBtnPrev = document.getElementById('btn-prev');
const elBtnNext = document.getElementById('btn-next');
const elBtnLoop = document.getElementById('btn-loop');

const elScrubberTrack = document.getElementById('scrubber-track');
const elScrubberFill = document.getElementById('scrubber-fill');
const elScrubberThumb = document.getElementById('scrubber-thumb');
const elScrubberMarkers = document.getElementById('scrubber-markers');
const elScrubberTooltip = document.getElementById('scrubber-tooltip');

const elTimeCurrent = document.getElementById('time-current');
const elTimeRel = document.getElementById('time-rel');
const elTimeEnd = document.getElementById('time-end');

// Row 2: Full-Set Match Timeline elements
const elSetTlTitle = document.getElementById('set-tl-title');
const elSetTlPos = document.getElementById('set-tl-pos');
const elSetTlTrack = document.getElementById('set-tl-track');
const elSetTlTooltip = document.getElementById('set-tl-tooltip');

const elSubFree = document.getElementById('sub-free');
const elSubFollow = document.getElementById('sub-follow');
const elSubPov = document.getElementById('sub-pov');
const elRosterLeft = document.getElementById('roster-left');
const elRosterRight = document.getElementById('roster-right');
const elRallySummaryBox = document.getElementById('rally-summary-box');
const elPbpList = document.getElementById('pbp-list');
const elRallyList = document.getElementById('rally-list');
const elTabRalliesLabel = document.getElementById('tab-rallies-label');
const elPanePbp = document.getElementById('pane-pbp');
const elPaneRallies = document.getElementById('pane-rallies');

let playerButtons = {};
let pbpItems = [];
let setTimelineSegs = [];

// ===== 4. DATE / SET / RALLY SELECTOR & FULL-SET TIMELINE BUILDERS =====
function populateDateAndSetSelectors() {
  const dates = matchCatalog.getDates();
  elSelectDate.innerHTML = '';
  for (const d of dates) {
    const opt = document.createElement('option');
    opt.value = d.date;
    opt.textContent = d.dateLabel;
    elSelectDate.appendChild(opt);
  }
  elSelectDate.value = activeSet.date;
  populateSetSelector(activeSet.date);
}

function populateSetSelector(date) {
  const sets = matchCatalog.getSetsForDate(date);
  elSelectSet.innerHTML = '';
  for (const s of sets) {
    const opt = document.createElement('option');
    opt.value = s.key;
    opt.textContent = `${s.setLabel} (${s.finalScore.left}:${s.finalScore.right} · ${s.rallyCount}球)`;
    elSelectSet.appendChild(opt);
  }
  elSelectSet.value = activeSet.key;
}

function populateRallySelector() {
  elSelectRally.innerHTML = '';
  activeSet.rallies.forEach((r, idx) => {
    const opt = document.createElement('option');
    opt.value = String(idx);
    opt.textContent = `第${r.id}球 (${r.scoreAfter.left}:${r.scoreAfter.right})`;
    elSelectRally.appendChild(opt);
  });
  elSelectRally.value = String(currentRallyIndex);
  elTabRalliesLabel.textContent = `全場 ${activeSet.rallies.length} 球`;
  elSetTlTitle.textContent = `全場 ${activeSet.rallies.length} 球`;
  renderAllRalliesList();
  buildSetTimelineBar();
}

function buildSetTimelineBar() {
  elSetTlTrack.innerHTML = '';
  setTimelineSegs = [];
  const total = activeSet.rallies.length;

  activeSet.rallies.forEach((r, idx) => {
    const seg = document.createElement('div');
    const isLong = r.events.length >= 7;
    seg.className = `set-tl-seg ${r.winnerTeam}${isLong ? ' long' : ''}`;
    seg.dataset.rallyIdx = String(idx);

    const prog = document.createElement('div');
    prog.className = 'set-tl-seg-progress';
    seg.appendChild(prog);

    seg.addEventListener('mouseenter', () => {
      const pct = ((idx + 0.5) / total) * 100;
      const winLabel = r.winnerTeam === 'left' ? activeSet.teamNames.left : activeSet.teamNames.right;
      elSetTlTooltip.innerHTML = highlightNamesHtml(`#${r.id} (${r.scoreAfter.left}:${r.scoreAfter.right} ${winLabel}得分) · ${r.summary} · ${r.events.length}觸球`);
      elSetTlTooltip.style.left = `${Math.max(14, Math.min(86, pct))}%`;
      elSetTlTooltip.classList.remove('hidden');
    });

    seg.addEventListener('mouseleave', () => {
      elSetTlTooltip.classList.add('hidden');
    });

    seg.addEventListener('click', () => {
      loadRally(idx, true);
    });

    elSetTlTrack.appendChild(seg);
    setTimelineSegs.push({ seg, prog });
  });
}

function renderAllRalliesList() {
  elRallyList.innerHTML = '';
  activeSet.rallies.forEach((r, idx) => {
    if (state.rallyFilter === 'left' && r.winnerTeam !== 'left') return;
    if (state.rallyFilter === 'right' && r.winnerTeam !== 'right') return;
    if (state.rallyFilter === 'long' && r.events.length < 7) return;

    const card = document.createElement('div');
    card.className = `rally-card ${r.winnerTeam}${idx === currentRallyIndex ? ' active' : ''}`;
    card.dataset.rallyIdx = String(idx);
    card.innerHTML = `
      <span class="rally-num-pill ${r.winnerTeam}">#${r.id}</span>
      <div class="pbp-content">
        <div class="pbp-head">${r.scoreAfter.left}:${r.scoreAfter.right} · ${r.summary || '得分'}</div>
        <div class="pbp-sub">${r.events.length} 觸球 · ${r.duration.toFixed(1)}s · ${r.winnerTeam === 'left' ? activeSet.teamNames.left : activeSet.teamNames.right}得分</div>
      </div>
    `;
    card.addEventListener('click', () => {
      loadRally(idx, true);
      if (isMobileLayout()) setSidePanelOpen(false);
    });
    elRallyList.appendChild(card);
  });
}

function buildRosterForCurrentRally() {
  elRosterLeft.innerHTML = '';
  elRosterRight.innerHTML = '';
  playerButtons = {};

  // Active 12 on-court players for this exact rally (handles mid-set substitutions cleanly!)
  const activeIds = new Set([...rally.rotations.left, ...rally.rotations.right]);

  for (const [id, rig] of Object.entries(playerRigs)) {
    const onCourt = activeIds.has(id);
    rig.root.visible = onCourt;
    if (onCourt) {
      rig.setZone(rally.zonesByPlayer[id] ?? 1);
      rig.resetMotionState();
    }
  }

  // If currently watching a player who is not on court in this rally/set, switch POV cleanly
  if (cameraSystem.mode === 'player_pov' && !activeIds.has(cameraSystem.povPlayerId)) {
    cameraSystem.povPlayerId = rally.serverId;
    cameraSystem.snapPovNextFrame = true;
  }

  const ordered = [
    ...rally.rotations.left.map((id, idx) => ({ id, team: 'left', zone: idx + 1 })),
    ...rally.rotations.right.map((id, idx) => ({ id, team: 'right', zone: idx + 1 })),
  ];

  for (const { id, team, zone } of ordered) {
    const p = activeSet.roster[id] || PLAYERS[id];
    if (!p) continue;

    const btn = document.createElement('button');
    btn.className = 'player-btn';
    btn.dataset.playerId = id;
    const isFeatured = rally.featuredPlayers.includes(id);
    btn.innerHTML = `
      <span>${renderNameSpan(p.name, id)}${isFeatured ? ' <span class="player-star" title="本球參與球員">★</span>' : ''}</span>
      <span class="player-zone">Z${zone}</span>
    `;
    btn.title = `${p.name} — Z${zone} (${p.description})`;
    btn.addEventListener('click', () => {
      selectPlayerPov(id);
    });

    if (team === 'left') elRosterLeft.appendChild(btn);
    else elRosterRight.appendChild(btn);

    playerButtons[id] = btn;
  }
}

function buildPbpAndMarkersForCurrentRally() {
  elPbpList.innerHTML = '';
  elScrubberMarkers.innerHTML = '';
  pbpItems = [];

  elRallySummaryBox.innerHTML = highlightNamesHtml(`第 ${rally.id} 球摘要：${rally.summary || '—'}（${rally.scoreBefore.left}:${rally.scoreBefore.right} → ${rally.scoreAfter.left}:${rally.scoreAfter.right}）`);

  rally.events.forEach((ev, idx) => {
    const item = document.createElement('div');
    item.className = `pbp-item ${ev.team}`;
    item.innerHTML = `
      <span class="pbp-time">${ev.matchLabel}</span>
      <div class="pbp-content">
        <div class="pbp-head">${highlightNamesHtml(ev.headline)}</div>
        <div class="pbp-sub">${ev.tag} · ${ev.t.toFixed(1)}s</div>
      </div>
    `;
    item.addEventListener('click', () => {
      seekTo(ev.t);
      if (isMobileLayout()) setSidePanelOpen(false);
    });
    elPbpList.appendChild(item);
    pbpItems.push(item);

    const pct = (ev.t / rally.duration) * 100;
    const dot = document.createElement('div');
    dot.className = `marker-dot ${ev.team} ${ev.tagType}`;
    dot.style.left = `${pct}%`;
    dot.addEventListener('mouseenter', () => {
      elScrubberTooltip.innerHTML = highlightNamesHtml(`${ev.matchLabel} · ${ev.headline}`);
      elScrubberTooltip.style.left = `${Math.max(12, Math.min(88, pct))}%`;
      elScrubberTooltip.classList.remove('hidden');
    });
    dot.addEventListener('mouseleave', () => {
      elScrubberTooltip.classList.add('hidden');
    });
    dot.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      seekTo(ev.t);
    });
    elScrubberMarkers.appendChild(dot);
  });
}

function loadSet(setKey, startRallyIdx = 0) {
  const nextSet = matchCatalog.getSet(setKey);
  if (!nextSet) return;
  activeSet = nextSet;
  elNameLeft.textContent = activeSet.teamNames.left;
  elNameRight.textContent = activeSet.teamNames.right;
  document.title = 'Volleyball';

  rebuildPlayerRigs(activeSet.roster);
  populateSetSelector(activeSet.date);
  populateRallySelector();
  loadRally(Math.min(startRallyIdx, activeSet.rallies.length - 1), true);
}

function loadRally(rallyIdx, autoPlay = true) {
  const clamped = Math.max(0, Math.min(activeSet.rallies.length - 1, rallyIdx));
  currentRallyIndex = clamped;
  rally = activeSet.rallies[currentRallyIndex];

  elSelectRally.value = String(currentRallyIndex);
  if (rally.youtubeUrl) {
    elYtLink.href = rally.youtubeUrl;
    elYtLink.classList.remove('hidden');
  } else {
    elYtLink.classList.add('hidden');
  }
  elTimeEnd.textContent = formatMatchTime(rally, rally.duration);
  elSetTlPos.textContent = `第 ${rally.id} / ${activeSet.rallies.length} 球`;
  state.t = 0.0;
  syncPipVideoSource(autoPlay);

  ballSystem.setRally(rally);
  buildRosterForCurrentRally();
  buildPbpAndMarkersForCurrentRally();

  // Sync active highlight on both the bottom set timeline and sidebar list
  setTimelineSegs.forEach(({ seg, prog }, idx) => {
    const isAct = idx === currentRallyIndex;
    seg.classList.toggle('active', isAct);
    prog.style.width = isAct ? '0%' : '0%';
    if (isAct && isMobileLayout()) {
      seg.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  });

  document.querySelectorAll('#rally-list .rally-card').forEach((c) => {
    const active = Number(c.dataset.rallyIdx) === currentRallyIndex;
    c.classList.toggle('active', active);
    if (active) c.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

  state.t = 0.0;
  state.activeEventIdx = -999;
  cameraSystem.snapPovNextFrame = true;
  updateCameraUi();
  updateSceneForTime(0.0, 0.016);
  setPlaying(autoPlay);
}

// Wire Date / Set / Rally selectors
elSelectDate.addEventListener('change', () => {
  const sets = matchCatalog.getSetsForDate(elSelectDate.value);
  if (sets.length > 0) loadSet(sets[0].key, 0);
});

elSelectSet.addEventListener('change', () => {
  loadSet(elSelectSet.value, 0);
});

elSelectRally.addEventListener('change', () => {
  loadRally(Number(elSelectRally.value), true);
});

elBtnPrevRally.addEventListener('click', () => {
  if (currentRallyIndex > 0) loadRally(currentRallyIndex - 1, true);
});

elBtnNextRally.addEventListener('click', () => {
  if (currentRallyIndex < activeSet.rallies.length - 1) loadRally(currentRallyIndex + 1, true);
});

// Right panel List Tabs (本球逐觸球 vs 全場 N 球)
document.querySelectorAll('#list-tab-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('#list-tab-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    elPanePbp.classList.toggle('hidden', tab !== 'pbp');
    elPaneRallies.classList.toggle('hidden', tab !== 'rallies');
  });
});

// Rally filter chips
document.querySelectorAll('#rally-filter-group .chip-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.rallyFilter = btn.dataset.filter;
    document.querySelectorAll('#rally-filter-group .chip-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    renderAllRalliesList();
  });
});

// ===== 5. CAMERA & UI SYNC HELPERS =====
function updateCameraUi() {
  document.querySelectorAll('#cam-mode-group .seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === cameraSystem.mode);
  });

  elSubFree.classList.toggle('hidden', cameraSystem.mode !== 'free');
  elSubFollow.classList.toggle('hidden', cameraSystem.mode !== 'follow_ball');
  elSubPov.classList.toggle('hidden', cameraSystem.mode !== 'player_pov');

  for (const [id, btn] of Object.entries(playerButtons)) {
    btn.classList.toggle(
      'selected',
      cameraSystem.mode === 'player_pov' && cameraSystem.povPlayerId === id
    );
  }

  if (cameraSystem.mode === 'free') {
    elPovBadge.classList.add('hidden');
  } else if (cameraSystem.mode === 'follow_ball') {
    elPovBadgeText.textContent = '正在使用：自動跟隨球視角（可拖曳調整角度）';
    elPovBadge.classList.remove('hidden');
  } else if (cameraSystem.mode === 'player_pov') {
    const p = activeSet.roster[cameraSystem.povPlayerId] || PLAYERS[cameraSystem.povPlayerId];
    const zone = rally.zonesByPlayer[cameraSystem.povPlayerId] ?? p.zone;
    const styleLabel = cameraSystem.povStyle === 'first_person' ? '第一人稱' : '肩後跟拍';
    elPovBadgeText.innerHTML = `球員視角：${renderNameSpan(p.name, cameraSystem.povPlayerId)} · Z${zone} (${styleLabel})`;
    elPovBadge.classList.remove('hidden');
  }
}

function selectCameraMode(mode) {
  if (mode === 'player_pov' && !rally.zonesByPlayer[cameraSystem.povPlayerId]) {
    cameraSystem.povPlayerId = rally.serverId;
    cameraSystem.snapPovNextFrame = true;
  }
  cameraSystem.setMode(mode);
  updateCameraUi();
}

function selectPlayerPov(playerId) {
  cameraSystem.snapPovNextFrame = true;
  cameraSystem.setMode('player_pov', { playerId });
  updateCameraUi();
  if (isMobileLayout()) setSidePanelOpen(false);
}

document.querySelectorAll('#cam-mode-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    if (mode === 'player_pov') cameraSystem.snapPovNextFrame = true;
    selectCameraMode(mode);
  });
});

document.querySelectorAll('#preset-grid .chip-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    cameraSystem.applyPreset(btn.dataset.preset, false);
    document.querySelectorAll('#preset-grid .chip-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    updateCameraUi();
    if (isMobileLayout()) setSidePanelOpen(false);
  });
});

document.querySelectorAll('#pov-style-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    cameraSystem.snapPovNextFrame = true;
    cameraSystem.setPovStyle(btn.dataset.style);
    document.querySelectorAll('#pov-style-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    document.getElementById('pov-hint').textContent =
      btn.dataset.style === 'first_person'
        ? '拖曳滑鼠可環顧四周，雙擊畫面回正視線'
        : '自動跟拍球員肩後視角，滾輪可微調距離';
    updateCameraUi();
  });
});

document.getElementById('pov-lock-ball').addEventListener('change', (e) => {
  cameraSystem.setPovLockBall(e.target.checked);
});

elPovExitBtn.addEventListener('click', () => {
  selectCameraMode('free');
});

document.querySelectorAll('#trail-mode-group .seg-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    ballSystem.setTrailMode(btn.dataset.trail);
    document.querySelectorAll('#trail-mode-group .seg-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

document.getElementById('toggle-labels').addEventListener('change', (e) => {
  for (const rig of Object.values(playerRigs)) {
    rig.setLabelVisible(e.target.checked);
  }
});

document.getElementById('toggle-zones').addEventListener('change', (e) => {
  court.setZonesVisible(e.target.checked);
});

elTogglePanelBtn.addEventListener('click', () => setSidePanelOpen(false));
elReopenPanelBtn.addEventListener('click', () => setSidePanelOpen(true));
elMobilePanelBtn.addEventListener('click', () => {
  const isClosed = elSidePanel.classList.contains('collapsed');
  setSidePanelOpen(isClosed);
});
elDrawerBackdrop.addEventListener('click', () => setSidePanelOpen(false));

// ===== 6. TIMELINE & PLAYBACK CONTROLS =====
function setPlaying(playing, syncVideo = true) {
  state.isPlaying = playing;
  elBtnPlay.textContent = playing ? '⏸' : '▶';
  if (syncVideo && isVideoPipOpen && !isSyncingVideo) {
    isSyncingVideo = true;
    if (playing) {
      elPipVideo.playbackRate = state.speed;
      if (elPipVideo.readyState >= 1) {
        const targetVt = map3dToVideoTime(state.t);
        if (Math.abs(elPipVideo.currentTime - targetVt) > 0.25) {
          elPipVideo.currentTime = targetVt;
        }
      }
      elPipVideo.play().catch(() => {});
    } else {
      elPipVideo.pause();
    }
    setTimeout(() => {
      isSyncingVideo = false;
    }, 50);
  }
}

function seekTo(newT, syncVideo = true) {
  state.t = Math.max(0, Math.min(rally.duration, newT));
  updateSceneForTime(state.t, 0.016);
  if (syncVideo && isVideoPipOpen && !isSyncingVideo && elPipVideo.readyState >= 1) {
    isSyncingVideo = true;
    elPipVideo.currentTime = map3dToVideoTime(state.t);
    setTimeout(() => {
      isSyncingVideo = false;
    }, 50);
  }
}

elBtnPlay.addEventListener('click', () => {
  if (!state.isPlaying && state.t >= rally.duration - 0.02) {
    state.t = 0;
  }
  setPlaying(!state.isPlaying);
});

elBtnPrev.addEventListener('click', () => {
  let target = 0;
  for (let i = rally.events.length - 1; i >= 0; i--) {
    if (rally.events[i].t < state.t - 0.25) {
      target = rally.events[i].t;
      break;
    }
  }
  seekTo(target);
});

elBtnNext.addEventListener('click', () => {
  let target = rally.duration;
  for (let i = 0; i < rally.events.length; i++) {
    if (rally.events[i].t > state.t + 0.15) {
      target = rally.events[i].t;
      break;
    }
  }
  seekTo(target);
});

elBtnLoop.addEventListener('click', () => {
  if (state.endMode === 'loop') {
    state.endMode = 'auto_next';
    elBtnLoop.textContent = '⏭';
    elBtnLoop.classList.remove('active');
    elBtnLoop.classList.add('auto-next');
    elBtnLoop.title = '循環模式：連續自動播放下一球（點擊切換單球循環）';
  } else {
    state.endMode = 'loop';
    elBtnLoop.textContent = '🔁';
    elBtnLoop.classList.remove('auto-next');
    elBtnLoop.classList.add('active');
    elBtnLoop.title = '循環模式：單球循環（點擊切換連續播放下一球）';
  }
});

document.querySelectorAll('#speed-group .speed-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.speed = parseFloat(btn.dataset.speed);
    if (isVideoPipOpen) elPipVideo.playbackRate = state.speed;
    document.querySelectorAll('#speed-group .speed-btn').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
  });
});

function scrubFromClientX(clientX) {
  const rect = elScrubberTrack.getBoundingClientRect();
  const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  seekTo(ratio * rally.duration);
}

elScrubberTrack.addEventListener('pointerdown', (e) => {
  state.isScrubbing = true;
  state.wasPlayingBeforeScrub = state.isPlaying;
  setPlaying(false);
  elScrubberTrack.setPointerCapture(e.pointerId);
  scrubFromClientX(e.clientX);
});

elScrubberTrack.addEventListener('pointermove', (e) => {
  if (state.isScrubbing) scrubFromClientX(e.clientX);
});

elScrubberTrack.addEventListener('pointerup', (e) => {
  if (!state.isScrubbing) return;
  state.isScrubbing = false;
  elScrubberTrack.releasePointerCapture(e.pointerId);
  if (state.wasPlayingBeforeScrub) setPlaying(true);
});

window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
  if (e.code === 'Space') {
    e.preventDefault();
    elBtnPlay.click();
  } else if (e.code === 'ArrowLeft') {
    e.preventDefault();
    seekTo(state.t - 0.25);
  } else if (e.code === 'ArrowRight') {
    e.preventDefault();
    seekTo(state.t + 0.25);
  } else if (e.key === '[') {
    elBtnPrevRally.click();
  } else if (e.key === ']') {
    elBtnNextRally.click();
  } else if (e.key === '1') {
    selectCameraMode('free');
  } else if (e.key === '2') {
    selectCameraMode('follow_ball');
  } else if (e.key === '3') {
    cameraSystem.snapPovNextFrame = true;
    selectCameraMode('player_pov');
  } else if (e.key.toLowerCase() === 'r') {
    cameraSystem.applyPreset('broadcast', false);
    updateCameraUi();
  }
});

// ===== 7. CLICK ON 3D PLAYER TO SWITCH TO THEIR POV =====
const raycaster = new THREE.Raycaster();
const pointerDownPos = { x: 0, y: 0 };

renderer.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos.x = e.clientX;
  pointerDownPos.y = e.clientY;
});

renderer.domElement.addEventListener('pointerup', (e) => {
  if (e.button !== 0) return;
  const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
  if (dist > 6) return;

  const rect = renderer.domElement.getBoundingClientRect();
  const mouse = new THREE.Vector2(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  raycaster.setFromCamera(mouse, camera);
  const hits = raycaster.intersectObjects(clickableMeshes, false);
  if (hits.length > 0) {
    const pid = hits[0].object.userData.playerId;
    if (pid) selectPlayerPov(pid);
  }
});

// ===== 8. FRAME UPDATE FUNCTION =====
function updateSceneForTime(t, dt) {
  const ballState = ballSystem.update(t);

  let evIdx = -1;
  for (let i = 0; i < rally.events.length; i++) {
    if (t >= rally.events[i].t - 0.08) {
      evIdx = i;
    }
  }
  const activeEvent = evIdx >= 0 ? rally.events[evIdx] : null;
  const activePlayerId = activeEvent ? activeEvent.playerId : rally.serverId;

  for (const id of Object.keys(playerRigs)) {
    const rig = playerRigs[id];
    if (!rig.root.visible) continue;
    const pState = evaluatePlayerAtTime(rally, id, t);
    rig.update(pState, ballState, t, dt);
    const isPov = cameraSystem.mode === 'player_pov' && cameraSystem.povPlayerId === id;
    rig.setHighlight(id === activePlayerId, isPov);
  }

  const matchStr = formatMatchTime(rally, t);
  elClock.textContent = matchStr;
  elTimeCurrent.textContent = matchStr;
  elTimeRel.textContent = `${t.toFixed(1)}s / ${rally.duration.toFixed(1)}s`;

  const pct = (t / rally.duration) * 100;
  elScrubberFill.style.width = `${pct}%`;
  elScrubberThumb.style.left = `${pct}%`;

  // Update active rally segment fill on the full-set 52-rally timeline bar
  if (setTimelineSegs[currentRallyIndex]) {
    setTimelineSegs[currentRallyIndex].prog.style.width = `${pct}%`;
  }

  const scored = t >= rally.scoreChangeTime;
  elScoreLeft.textContent = scored ? rally.scoreAfter.left : rally.scoreBefore.left;
  elScoreRight.textContent = scored ? rally.scoreAfter.right : rally.scoreBefore.right;
  elPillLeft.classList.toggle('scored', scored && rally.winnerTeam === 'left');
  elPillRight.classList.toggle('scored', scored && rally.winnerTeam === 'right');

  if (evIdx !== state.activeEventIdx) {
    state.activeEventIdx = evIdx;
    if (activeEvent) {
      elBannerTag.textContent = activeEvent.tag;
      elBannerTag.className = `event-tag ${activeEvent.tagType}`;
      elBannerHeadline.innerHTML = highlightNamesHtml(`${activeEvent.matchLabel} · ${activeEvent.headline}`);
      elBannerDetail.innerHTML = highlightNamesHtml(activeEvent.detail);
    } else {
      const serverName = activeSet.roster[rally.serverId]?.name || rally.serverId;
      const teamName = rally.serverTeam === 'left' ? activeSet.teamNames.left : activeSet.teamNames.right;
      elBannerTag.textContent = '準備發球';
      elBannerTag.className = 'event-tag serve';
      elBannerHeadline.innerHTML = `第 ${rally.id} 球 · ${teamName} ${renderNameSpan(serverName, rally.serverId)} 1 號位準備發球`;
      elBannerDetail.innerHTML = highlightNamesHtml(rally.summary || '拖曳滑鼠調整視角，或點擊球員切換第一／第三人稱視角');
    }

    pbpItems.forEach((item, idx) => {
      item.classList.toggle('active', idx === evIdx);
    });
    if (evIdx >= 0 && pbpItems[evIdx] && !elPanePbp.classList.contains('hidden') && !isMobileLayout()) {
      pbpItems[evIdx].scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  return ballState;
}

// ===== 9. INITIALIZE & MAIN LOOP =====
// Start with drawer collapsed on mobile so the full 3D court is immediately visible!
document.title = 'Volleyball';
setSidePanelOpen(!isMobileLayout());
populateDateAndSetSelectors();
populateRallySelector();
loadRally(0, true);
if (window.location.hash === '#stats') {
  setStatsViewOpen(true, false);
}

let lastTimestamp = performance.now();

function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTimestamp) / 1000);
  lastTimestamp = now;

  // Pause 3D rendering while browsing the Stats Report page to save battery/CPU
  if (isStatsViewOpen) return;

  if (state.isPlaying && !state.isScrubbing) {
    // When embedded real video is open & actively playing, lock 3D time directly to the video clock!
    if (
      isVideoPipOpen &&
      !elPipVideo.paused &&
      elPipVideo.readyState >= 2 &&
      isFinite(elPipVideo.duration) &&
      elPipVideo.duration > 0
    ) {
      state.t = mapVideoTo3dTime(elPipVideo.currentTime);
    } else {
      state.t += rawDt * state.speed;
      if (state.t >= rally.duration) {
        if (state.endMode === 'auto_next' && currentRallyIndex < activeSet.rallies.length - 1) {
          loadRally(currentRallyIndex + 1, true);
        } else if (state.endMode === 'loop' || state.endMode === 'auto_next') {
          state.t = 0;
          if (isVideoPipOpen) alignPipVideoTo3d(true);
        } else {
          state.t = rally.duration;
          setPlaying(false);
        }
      }
    }
  }

  const ballState = updateSceneForTime(state.t, rawDt * state.speed);

  if (cameraSystem.snapPovNextFrame && cameraSystem.mode === 'player_pov') {
    const rig = playerRigs[cameraSystem.povPlayerId];
    if (rig && cameraSystem.povStyle === 'first_person') {
      cameraSystem.smoothPos.copy(rig.getEyeWorldPosition(new THREE.Vector3()));
      cameraSystem.smoothTarget.set(ballState.x, Math.max(0.5, ballState.y), ballState.z);
    }
    cameraSystem.snapPovNextFrame = false;
  }

  cameraSystem.update(ballState, playerRigs);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);

// Handle window resize & portrait/landscape orientation switch
let lastWasMobile = isMobileLayout();
let lastWasPortrait = window.innerWidth < window.innerHeight;
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);

  const nowMobile = isMobileLayout();
  const nowPortrait = window.innerWidth < window.innerHeight;
  if (nowMobile !== lastWasMobile) {
    lastWasMobile = nowMobile;
    setSidePanelOpen(!nowMobile);
  }
  if (nowPortrait !== lastWasPortrait && cameraSystem.mode === 'free') {
    lastWasPortrait = nowPortrait;
    cameraSystem.applyPreset('broadcast', true);
  }
});
