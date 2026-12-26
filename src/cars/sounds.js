// Every car's own voice. The engine type (src/cars/index.js) gives the firing pattern; the entry
// here lays that car's real differences over it: idle and rev limit (rpm), exhaust resonances
// f = [Hz, dB], kc = how sharp each pulse is, rasp = how hard it distorts under load, turbo 0-1,
// bright and breath = tone and exhaust-gas hiss, vol = loudness, pop = crackles when you lift off.
// `orders` = how loud each crank order is next to the firing order.
//
// s04 (Aventador SVJ) was measured: a 5 minute recording of the real car was analysed and the
// game's sound was fitted until its order profile matched (firing order 6 dominant, order 12 at
// 0.30, order 3 at 0.22, order 9 at 0.20). The other cars are set from what is known of their
// engines and exhausts, not yet measured.
export const VOICE = {
  // hypercars
  h01: { idle: 900, red: 8500, kc: 12, f: [[340, 7], [1500, 6]], rasp: 0.7, turbo: 0.8, bright: 1.1, pop: 0.5 },
  h02: { idle: 950, red: 8500, kc: 14, f: [[390, 7], [1750, 7]], rasp: 0.9, turbo: 0.85, bright: 1.28, pop: 0.8, vol: 1.08 },
  h03: { idle: 700, red: 7100, f: [[110, 10], [420, 5]], kc: 5, rasp: 0.4, turbo: 1, bright: 0.85, breath: 1.2 },
  h04: { idle: 900, red: 7000, f: [[150, 8], [600, 6]], kc: 8, rasp: 0.7, turbo: 1, bright: 1.2, pop: 0.6, vol: 1.1 },
  h05: { idle: 700, red: 7100, f: [[155, 9], [640, 6]], kc: 7.5, rasp: 0.55, turbo: 0.9, bright: 1.08, breath: 1.35 },
  h06: { idle: 800, red: 6800, f: [[240, 7], [950, 4]], rasp: 0.5, turbo: 0.9 },
  h07: { idle: 850, red: 6700, f: [[290, 6], [1300, 5]], rasp: 0.6, turbo: 0.7, bright: 1.1, orders: { 3: 0.18 } },
  h08: { idle: 1000, red: 9250, kc: 18, f: [[520, 6], [2500, 8]], rasp: 0.8, bright: 1.15, orders: { 3: 0.1, 9: 0.12, 12: 0.45, 18: 0.25 }, pop: 0.4 },
  h09: { idle: 950, red: 8500, kc: 8, f: [[210, 8], [820, 4]], rasp: 0.6, turbo: 1, bright: 0.84, pop: 0.3 },
  // supercars
  s01: { idle: 1000, red: 7750, kc: 9, f: [[230, 8], [900, 5]], rasp: 0.75, turbo: 1, pop: 0.5 },
  s02: { idle: 950, red: 8000, f: [[310, 6], [1350, 5]], rasp: 0.6, turbo: 0.7, vol: 0.92 },
  s03: { idle: 1000, red: 8900, kc: 17, f: [[480, 6], [2300, 7]], rasp: 0.7, orders: { 3: 0.12, 9: 0.14, 12: 0.4, 18: 0.2 } },
  s04: { idle: 1000, red: 8700, kc: 16, f: [[330, 5], [620, 4], [2400, 5]], q: 1.0, rasp: 0.45, breath: 0.8, rest: 0.25, pop: 0.9, vol: 1.1,
    orders: { 1.5: 0.15, 3: 0.254, 4.5: 0.113, 7.5: 0.15, 9: 0.246, 10.5: 0.112, 12: 0.403, 15: 0.139, 18: 0.163, 24: 0.075, 30: 0.062, 36: 0.157 } },
  s05: { idle: 1000, red: 8500, f: [[400, 7], [1750, 6]], rasp: 0.85, pop: 0.7 },
  s06: { idle: 1000, red: 7500, kc: 11, f: [[300, 7], [1200, 5]], rasp: 0.6, bright: 0.85, breath: 1.2, orders: { 1.5: 0.15, 3: 0.35, 9: 0.2 } },
  s07: { idle: 950, red: 9000, kc: 17, f: [[440, 7], [2000, 7]], rasp: 0.9 },
  s08: { idle: 1000, red: 8400, kc: 17, f: [[470, 6], [2300, 8]], rasp: 0.8, bright: 1.15 },
  s09: { idle: 950, red: 8500, kc: 11, f: [[300, 6], [1250, 5]], rasp: 0.6, turbo: 0.9, pop: 0.4 },
  s10: { idle: 900, red: 7000, kc: 8, f: [[220, 7], [900, 4]], rasp: 0.6, turbo: 0.9 },
  // rally
  r01: { pop: 0.8 },
  r02: { idle: 1000, red: 7600, f: [[250, 6], [1050, 5]], rasp: 0.65, turbo: 0.9, pop: 0.6 },
  r03: { idle: 1400, red: 8500, rasp: 0.8, pop: 0.9 },
  r04: { idle: 1100, red: 8000, f: [[320, 8], [1300, 6]], rasp: 0.8, turbo: 1, pop: 1 },
  r05: { idle: 1000, red: 8000, kc: 13, f: [[350, 7], [1600, 6]], rasp: 0.75, bright: 1.1 },
  r06: { idle: 950, red: 7000, kc: 8, f: [[230, 6], [950, 4]], rasp: 0.55, turbo: 0.85 },
  r07: { idle: 1000, red: 7200, kc: 11, f: [[270, 7], [1150, 5]], rasp: 0.7, turbo: 1, pop: 0.5 },
  r08: { idle: 1200, red: 8000, kc: 12, f: [[300, 6], [1300, 6]], rasp: 0.8, turbo: 1, bright: 1.15, pop: 0.8 },
  r09: { idle: 1500, red: 8500, kc: 12, f: [[290, 6], [1250, 5]], rasp: 0.75, turbo: 0.9, pop: 0.9 },
  r10: { idle: 950, red: 7200, kc: 9, f: [[240, 7], [1000, 4]], rasp: 0.6, turbo: 0.8 },
  // GT
  g01: { idle: 1500, red: 9400, kc: 18, f: [[460, 7], [2100, 8]], rasp: 1, bright: 1.2, vol: 1.1 },
  g02: { idle: 1200, red: 7500, f: [[290, 7], [1200, 5]], rasp: 0.75, turbo: 0.7 },
  g03: { idle: 1000, red: 7500, kc: 9, f: [[140, 10], [560, 6]], rasp: 0.8, pop: 0.6, vol: 1.15 },
  g04: { idle: 1000, red: 7200, f: [[160, 8], [600, 4]], rasp: 0.6, turbo: 0.6 },
  g05: { idle: 1500, red: 8600, f: [[360, 7], [1600, 6]], rasp: 0.9 },
  // racing prototypes
  c01: { f: [[300, 6], [1400, 5]], rasp: 0.65 },
  c02: { idle: 1500, red: 8000, f: [[270, 6], [1100, 4]], rasp: 0.6, turbo: 0.85 },
  c05: { idle: 1200, red: 8200, f: [[280, 7], [1100, 5]], pop: 0.6 },
  // formula
  f01: { idle: 1500, red: 9500, kc: 14, f: [[400, 7], [1700, 6]], rasp: 0.9 },
  f02: { idle: 2000, red: 12200, kc: 18, f: [[520, 6], [2400, 8]] },
  f03: { idle: 2500, red: 14000, kc: 22, f: [[620, 6], [3000, 10]], bright: 1.15 },
  // drift
  d01: { idle: 950, red: 8000, kc: 12, f: [[290, 6], [1250, 6]], rasp: 0.7, turbo: 0.9 },
  d02: { pop: 0.7 },
  d03: { idle: 900, red: 7200, kc: 9, f: [[240, 7], [1000, 5]], rasp: 0.6, turbo: 1, bright: 0.92 },
  d04: { idle: 950, red: 7500, kc: 12, f: [[310, 7], [1350, 6]], rasp: 0.72, turbo: 0.9, pop: 0.5 },
  d05: { idle: 950, red: 7800, kc: 14, f: [[320, 6], [1400, 6]], rasp: 0.75 },
  d06: { idle: 850, red: 7000, kc: 12, f: [[300, 8], [1250, 6]], rasp: 0.7, bright: 1.1 },
  // off-road
  o02: { idle: 750, red: 6750, f: [[130, 9], [550, 5]], turbo: 0.5 },
  o03: { idle: 800, red: 6600, kc: 8, f: [[220, 6], [900, 3]], rasp: 0.4, bright: 0.85, vol: 0.9 },
  o04: { idle: 800, red: 6250, kc: 7, f: [[190, 7], [750, 3]], rasp: 0.5, turbo: 0.8 },
  o05: { idle: 750, red: 7000, f: [[125, 10], [480, 5]], rasp: 0.6, pop: 0.5, vol: 1.1 },
  o06: { idle: 850, red: 6300, kc: 8, f: [[230, 5], [950, 3]], rasp: 0.4, bright: 0.8, vol: 0.85 },
};
