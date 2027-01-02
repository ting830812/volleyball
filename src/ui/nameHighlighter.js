// Highlights every player name mention across the entire site with a single
// unified high-contrast color + bold + underline for clean readability.

import { PLAYERS } from '../data/players.js';

export const UNIFIED_NAME_COLOR = '#fde047';

const ALL_NAMES = [];
for (const p of Object.values(PLAYERS)) {
  if (p?.name) ALL_NAMES.push(p.name);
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

export function getPlayerColor() {
  return UNIFIED_NAME_COLOR;
}

export function renderNameSpan(name) {
  if (!name) return '';
  return `<strong class="pname-hl">${escapeHtml(name)}</strong>`;
}

export function renderNamePill(name) {
  if (!name) return '';
  return `<span class="player-avatar-pill pname-pill">${escapeHtml(name)}</span>`;
}

// Guard against known non-name Chinese compound words & ASCII word boundaries
function isFalsePositiveMatch(rawText, match, offset) {
  const prev = offset > 0 ? rawText[offset - 1] : '';
  const next = offset + match.length < rawText.length ? rawText[offset + match.length] : '';

  // Latin nicknames (Ting, Jack, Tony, Rohnie) must respect ASCII letter boundaries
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
 * Escapes HTML and highlights every player name mention with unified color + bold + underline.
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
    out += `<strong class="pname-hl">${escapeHtml(match)}</strong>`;
    lastIndex = idx + match.length;
  }

  out += escapeHtml(raw.slice(lastIndex));
  return out;
}
