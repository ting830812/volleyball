// Extensible Match Catalog — automatically discovers all JSON set files in src/data/sets/
// To add a new date or set manually: simply place a new JSON file in src/data/sets/
// (e.g. `2026-12-17-set1.json`) and it will automatically appear in the Date & Set menus!

import { getRosterForDate } from './players.js';
import { compileRally } from './rallyEngine.js';

const setModules = import.meta.glob('./sets/*.json', { eager: true });

class MatchCatalog {
  constructor() {
    this.setsByKey = new Map();
    this.dates = [];

    for (const mod of Object.values(setModules)) {
      const data = mod.default || mod;
      if (data && data.date && data.rallies) {
        this.registerSet(data);
      }
    }
  }

  registerSet(setData) {
    const key = `${setData.date}::set${setData.setNumber}`;
    const roster = getRosterForDate(setData.date, setData.teamByPlayer || {});

    const entry = {
      key,
      date: setData.date,
      dateLabel: setData.dateLabel || setData.date,
      setNumber: setData.setNumber,
      setLabel: setData.setLabel || `Set ${setData.setNumber}`,
      title: setData.title || `${setData.dateLabel || setData.date} · Set ${setData.setNumber}`,
      finalScore: setData.finalScore || { left: 0, right: 0 },
      teamNames: setData.teamNames || { left: '左隊', right: '右隊' },
      rallyCount: setData.rallies.length,
      roster,
      _rawRallies: setData.rallies,
      _compiledRallies: null,
    };

    this.setsByKey.set(key, entry);
    this._rebuildDateIndex();
    return entry;
  }

  _ensureCompiled(entry) {
    if (!entry._compiledRallies) {
      entry._compiledRallies = entry._rawRallies.map((spec) => compileRally(spec, entry.roster));
    }
    entry.rallies = entry._compiledRallies;
    return entry;
  }

  _rebuildDateIndex() {
    const grouped = new Map();
    for (const s of this.setsByKey.values()) {
      if (!grouped.has(s.date)) {
        grouped.set(s.date, {
          date: s.date,
          dateLabel: s.dateLabel,
          sets: [],
        });
      }
      grouped.get(s.date).sets.push(s);
    }

    // Chronological order: 11/26 -> 12/03 -> 12/10
    const dates = Array.from(grouped.values()).sort((a, b) => a.date.localeCompare(b.date));
    for (const d of dates) {
      d.sets.sort((a, b) => a.setNumber - b.setNumber);
    }
    this.dates = dates;
  }

  getDates() {
    return this.dates;
  }

  getSetsForDate(date) {
    const found = this.dates.find((d) => d.date === date);
    return found ? found.sets : [];
  }

  getSet(key) {
    const entry = this.setsByKey.get(key);
    return entry ? this._ensureCompiled(entry) : null;
  }

  getDefaultSet() {
    // Always default to the newest date & latest set (Rally #1)
    if (this.dates.length === 0) return null;
    const latestDate = this.dates[this.dates.length - 1];
    const latestSet = latestDate.sets[latestDate.sets.length - 1];
    return latestSet ? this._ensureCompiled(latestSet) : null;
  }
}

export const matchCatalog = new MatchCatalog();
