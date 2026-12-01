// Settings and progress kept on the device.
const KEY = 'endlessDrive1';
const DEFAULTS = {
  quality: 'medium', sound: 'on', units: 'kmh', seed: 2026, carId: 'd05',
  paint: {}, favs: [], pos: null, best: { top: 0, dist: 0 }, cam: 0,
  tokens: 0, upg: {}, unlocked: [], owned: null, raceKm: '20', music: 'night', map: 'alpine', traffic: 8, drift: 'off', tune: { steer: 1, grip: 1, brake: 1 },
};
export const save = { ...DEFAULTS };
try {
  const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (raw && typeof raw === 'object') Object.assign(save, raw);
  save.best = { ...DEFAULTS.best, ...(save.best || {}) };
  save.paint = save.paint || {};
  save.unlocked = Array.isArray(save.unlocked) ? save.unlocked : [];
  // cars now cost tokens: anyone who played before prices existed keeps the car they were driving
  if (!Array.isArray(save.owned)) save.owned = raw && raw.carId ? [raw.carId] : [];
  save.upg = save.upg && typeof save.upg === 'object' ? save.upg : {};
  save.tune = { ...DEFAULTS.tune, ...(save.tune || {}) };
  save.favs = Array.isArray(save.favs) ? save.favs : [];
} catch (e) { /* first run or storage blocked */ }
if (!Array.isArray(save.owned)) save.owned = [];

let timer = null;
export function persist() {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* storage full or blocked */ }
  }, 200);
}

export const QUALITY = {
  low: { view: 250, pr: 1, density: 0.45 },
  medium: { view: 375, pr: 1.25, density: 0.7 },
  high: { view: 500, pr: 1.5, density: 1 },
  // Ultra: full device resolution, capped by total pixels (about 4K) instead of a fixed ratio
  ultra: { view: 700, pr: 4, maxPx: 3840 * 2160, density: 1.5 },
};
export const TRAFFIC_CAP = { low: 10, medium: 20, high: 30, ultra: 30 };
