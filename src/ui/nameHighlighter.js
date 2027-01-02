// Assigns every player a distinct, high-contrast signature color on dark UI surfaces
// and highlights every player mention in bold + color across the entire site.

import { PLAYERS } from '../data/players.js';

// 30 distinct bright readable colors tailored for dark slate/navy backgrounds
export const PLAYER_COLORS = {
  player_a: '#38bdf8',     // 皓 - Sky
  player_b: '#facc15',     // 亭 - Gold
  player_c: '#fb7185',     // 軍 - Rose
  player_d: '#34d399',     // 曉 - Emerald
  player_e: '#c084fc',     // 培華 - Purple
  player_f: '#fb923c',     // 恩亦 - Orange
  player_g: '#22d3ee',     // 建 - Cyan
  player_h: '#a3e635',     // 伯瑜 - Lime
  player_i: '#f472b6',     // 萱 - Pink
  player_j: '#fde047',     // 瓊 - Bright Yellow
  player_k: '#f87171',     // Jack - Coral Red
  player_l: '#2dd4bf',     // 凱 - Teal
  player_m: '#818cf8',     // 黃一翔 - Indigo
  player_n: '#fbbf24',     // 仲家 - Amber
  player_o: '#4ade80',     // 閔 - Green
  player_p: '#f9a8d4',     // 柔 - Soft Pink
  player_q: '#60a5fa',     // 導 - Blue
  player_r: '#e879f9',     // 柯小嫻 - Fuchsia
  player_s: '#fdba74',     // 丹 - Peach
  player_t: '#67e8f9',     // 潔 - Ice Cyan
  player_u: '#a78bfa',     // 群 - Violet
  player_v: '#5eead4',     // 念華 - Mint Teal
  player_w: '#bef264',     // 臨打1029B - Yellow-Green
  player_x: '#fca5a5',     // Tony - Salmon
  player_y: '#7dd3fc',     // 臨打1029A - Light Sky
  player_z: '#86efac',     // 勝安 - Mint Green
  player_alpha: '#d8b4fe', // 威揚 - Lavender
  player_beta: '#fcd34d',  // 欸冷 - Warm Yellow
  player_gamma: '#fda4af', // 家君 - Blush Rose
  player_delta: '#93c5fd', // Rohnie - Periwinkle
};

const NAME_TO_COLOR = new Map();
const ALL_NAMES = [];

for (const [id, p] of Object.entries(PLAYERS)) {
  if (!p?.name) continue;
  const color = PLAYER_COLORS[id] || '#fde047';
  NAME_TO_COLOR.set(p.name, color);
  ALL_NAMES.push(p.name);
}

// Match longer names first (e.g., 臨打1029B before shorter tokens)
ALL_NAMES.sort((a, b) => b.length - a.length);

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const NAME_PATTERN = new RegExp(ALL_NAMES.map(escapeRegex).join('|'), 'g');

export function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getPlayerColor(idOrName) {
  if (!idOrName) return '#fde047';
  if (PLAYER_COLORS[idOrName]) return PLAYER_COLORS[idOrName];
  if (NAME_TO_COLOR.has(idOrName)) return NAME_TO_COLOR.get(idOrName);
  return '#fde047';
}

export function renderNameSpan(name, id = null) {
  if (!name) return '';
  const color = getPlayerColor(id || name);
  return `<strong class="pname-hl" style="color:${color}">${escapeHtml(name)}</strong>`;
}

export function renderNamePill(name, id = null) {
  if (!name) return '';
  const color = getPlayerColor(id || name);
  return `<span class="player-avatar-pill pname-pill" style="color:${color};border-color:${color}55;background:${color}1a">${escapeHtml(name)}</span>`;
}

// Guard against known non-name Chinese compound words for 1-char nicknames
function isFalsePositiveMatch(rawText, match, offset) {
  const prev = offset > 0 ? rawText[offset - 1] : '';
  const next = offset + match.length < rawText.length ? rawText[offset + match.length] : '';

  // Latin nicknames must respect ASCII letter boundaries
  if (/^[A-Za-z]+$/.test(match)) {
    if (/[A-Za-z]/.test(prev) || /[A-Za-z]/.test(next)) return true;
  }

  if (match === '導') {
    if (next === '致' || prev === '推' || prev === '指' || prev === '誘' || prev === '傳' || prev === '主') {
      return true;
    }
  }
  if (match === '軍' && next === '綠') return true;
  if (match === '柔' && (prev === '輕' || next === '和' || next === '順')) return true;
  if (match === '建' && (prev === '重' || next === '立' || next === '議')) return true;
  if (match === '群' && (prev === '一' || prev === '人' || next === '眾')) return true;
  if (match === '曉' && prev === '揭') return true;
  if (match === '潔' && prev === '簡') return true;

  return false;
}

/**
 * Escapes HTML and highlights every player name mention in bold + distinct player color.
 */
export function highlightNamesHtml(text) {
  if (text == null || text === '') return '';
  const raw = String(text);
  let out = '';
  let lastIndex = 0;
  NAME_PATTERN.lastIndex = 0;

  let m;
  while ((m = NAME_PATTERN.exec(raw)) !== null) {
    const match = m[0];
    const idx = m.index;
    if (isFalsePositiveMatch(raw, match, idx)) continue;

    out += escapeHtml(raw.slice(lastIndex, idx));
    const color = getPlayerColor(match);
    out += `<strong class="pname-hl" style="color:${color}">${escapeHtml(match)}</strong>`;
    lastIndex = idx + match.length;
  }

  out += escapeHtml(raw.slice(lastIndex));
  return out;
}
