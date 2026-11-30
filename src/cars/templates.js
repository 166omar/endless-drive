// Body templates: the starting measurements for each kind of car. A car row only
// lists what differs. Lengths in metres; *F values are positions along the car
// (0 = nose, 1 = tail); roofK values are fractions of the car's height.
const base = {
  ride: 0.11, wr: 0.345, tw: 0.29, noseLift: 0.05, tailLift: 0.2, noseW: 0.74, tailW: 0.86,
  front: 0.98, hips: 1.0, waist: 0.94, cab: 0.68, roofK: 1.0, roofK2: 0.97,
  lights: 'slit', tail: 'bar', exhaust: 'dual', rim: 'silver', wing: 'none',
};

export const TEMPLATES = {
  // modern mid-engine wedge: cabin far forward, high engine deck
  hyper: {
    ...base, L: 4.6, W: 2.0, H: 1.16, wb: 2.7, fo: 1.02, wrR: 0.36, twR: 0.34,
    noseH: 0.5, hood: 0.63, cowlF: 0.3, cowlH: 0.76, roofF: 0.43, roofR: 0.55, deckF: 0.75, deckH: 0.9, deckR: 0.88, tailH: 0.82,
    intake: true, rearGlass: false, splitter: true, rim: 'dark',
  },
  // long-tail top-speed car: stretched, low drag tail
  longtail: {
    ...base, L: 4.85, W: 2.03, H: 1.2, wb: 2.7, fo: 1.02, wrR: 0.36, twR: 0.34,
    noseH: 0.5, hood: 0.63, cowlF: 0.29, cowlH: 0.77, roofF: 0.41, roofR: 0.52, deckF: 0.74, deckH: 0.9, deckR: 0.86, tailH: 0.74, tailW: 0.8,
    intake: true, rearGlass: false, splitter: true, rim: 'dark', tailLift: 0.26,
  },
  // track-only hypercar: very low, big wing, roof scoop
  track: {
    ...base, L: 4.75, W: 2.0, H: 1.02, wb: 2.75, fo: 1.05, wr: 0.35, wrR: 0.36, twR: 0.36, ride: 0.07,
    noseH: 0.4, hood: 0.56, cowlF: 0.31, cowlH: 0.68, roofF: 0.43, roofR: 0.55, deckF: 0.76, deckH: 0.8, deckR: 0.78, tailH: 0.7,
    intake: true, rearGlass: false, splitter: true, wing: 'big', scoop: true, fin: true, rim: 'dark', tailLift: 0.3, cab: 0.6,
  },
  // 1980s wedge: flat panels, sharp nose, tall rear wing
  wedge: {
    ...base, L: 4.36, W: 1.97, H: 1.12, wb: 2.45, fo: 1.05, wr: 0.325, wrR: 0.34, twR: 0.33, crown: 0.01, soft: 0,
    noseH: 0.42, hood: 0.58, cowlF: 0.33, cowlH: 0.72, roofF: 0.45, roofR: 0.57, deckF: 0.76, deckH: 0.84, deckR: 0.84, tailH: 0.82, noseW: 0.8, tailW: 0.94,
    intake: true, rearGlass: false, lights: 'pop', tail: 'round4', wing: 'hoop', cab: 0.7,
  },
  // front-engine grand tourer: long bonnet, cabin set back
  gt: {
    ...base, L: 4.66, W: 1.97, H: 1.28, wb: 2.72, fo: 0.95, wr: 0.35, wrR: 0.355, twR: 0.32,
    noseH: 0.56, hood: 0.78, cowlF: 0.42, cowlH: 0.9, roofF: 0.52, roofR: 0.68, deckF: 0.87, deckH: 0.96, tailH: 0.9,
    tail: 'round4', exhaust: 'quad', vents: true, quarter: true,
  },
  // rear-engine sports coupe: round nose, fastback sloping to the tail
  coupe: {
    ...base, L: 4.57, W: 1.9, H: 1.3, wb: 2.46, fo: 1.03, wr: 0.34, wrR: 0.35, twR: 0.33, noseW: 0.8, crown: 0.02,
    noseH: 0.56, hood: 0.72, cowlF: 0.31, cowlH: 0.9, roofF: 0.42, roofR: 0.58, deckF: 0.86, deckH: 0.92, tailH: 0.84, hips: 1.0, front: 0.94,
    lights: 'round', tail: 'bar', exhaust: 'centre', quarter: true,
  },
  // rally hatchback: tall, short, roof runs to the back
  hatch: {
    ...base, L: 4.05, W: 1.8, H: 1.42, wb: 2.55, fo: 0.82, wr: 0.33, tw: 0.24, ride: 0.17, noseLift: 0.08, tailLift: 0.14,
    noseH: 0.7, hood: 0.86, cowlF: 0.29, cowlH: 0.98, roofF: 0.4, roofR: 0.86, deckF: 0.97, deckH: 1.0, tailH: 0.98, noseW: 0.86, tailW: 0.92, cab: 0.76, waist: 0.96,
    quarter: true, soft: 0.5, lights: 'tall', tail: 'tall', exhaust: 'centre', wing: 'gt', wingH: 1.5, wingZ: 0.12, wingW: 0.8, mudflaps: true, roofVent: true, rim: 'white', grille: 0.5,
  },
  // rally saloon: three-box shape with a boot
  saloon: {
    ...base, L: 4.35, W: 1.77, H: 1.4, wb: 2.52, fo: 0.9, wr: 0.33, tw: 0.24, ride: 0.17, noseLift: 0.08, tailLift: 0.14,
    noseH: 0.68, hood: 0.86, cowlF: 0.32, cowlH: 0.98, roofF: 0.43, roofR: 0.68, deckF: 0.82, deckH: 1.02, tailH: 1.0, noseW: 0.86, tailW: 0.92, cab: 0.74, waist: 0.96,
    quarter: true, soft: 0.5, lights: 'tall', tail: 'block', exhaust: 'centre', wing: 'gt', wingH: 1.36, wingW: 0.92, mudflaps: true, roofVent: true, rim: 'gold', grille: 0.5,
  },
  // Japanese sports coupe: front engine, rear drive, upright cabin
  jdm: {
    ...base, L: 4.5, W: 1.78, H: 1.33, wb: 2.6, fo: 0.9, wr: 0.325, tw: 0.25, ride: 0.12, noseLift: 0.07, tailLift: 0.16,
    noseH: 0.6, hood: 0.8, cowlF: 0.37, cowlH: 0.94, roofF: 0.48, roofR: 0.67, deckF: 0.86, deckH: 0.97, tailH: 0.92, noseW: 0.86, tailW: 0.9,
    cab: 0.74, waist: 0.96, quarter: true, soft: 0.5, lights: 'tall', tail: 'round4', exhaust: 'dual', wing: 'gt', wingH: 1.28, wingW: 0.88,
    rim: 'white', rimStyle: 'six', grille: 0.42, grilleW: 0.66, doors: 2, plate: true,
  },
  // upright 4x4 wagon: tall, boxy, big tyres, lots of ground clearance
  suv: {
    ...base, L: 4.6, W: 1.9, H: 1.9, wb: 2.8, fo: 0.85, ride: 0.28, wr: 0.42, tw: 0.28, noseLift: 0.12, tailLift: 0.12,
    noseH: 1.02, hood: 1.12, cowlF: 0.27, cowlH: 1.22, roofF: 0.34, roofR: 0.93, deckF: 0.985, deckH: 1.24, tailH: 1.2, noseW: 0.96, tailW: 0.97,
    cab: 0.86, waist: 0.98, front: 1.0, quarter: true, soft: 0.08, crown: 0.01, lights: 'roundface', tail: 'tall', exhaust: 'dual', exhaustY: 0.46,
    rim: 'dark', rimStyle: 'six', grille: 0.42, grilleW: 0.56, doors: 4, archK: 1.28, flare: 0x16171a, mudflaps: 0x16171a, diffuser: false, plate: true, steps: true,
  },
  // pickup truck: cab at the front, open load bed behind
  pickup: {
    ...base, L: 5.3, W: 1.86, H: 1.82, wb: 3.1, fo: 0.95, ride: 0.27, wr: 0.4, tw: 0.27, noseLift: 0.12, tailLift: 0.12,
    noseH: 0.98, hood: 1.08, cowlF: 0.25, cowlH: 1.18, roofF: 0.32, roofR: 0.53, deckF: 0.6, deckH: 1.18, tailH: 1.16, noseW: 0.95, tailW: 0.97,
    cab: 0.84, waist: 0.98, front: 1.0, quarter: true, soft: 0.2, crown: 0.02, lights: 'tall', tail: 'tall', exhaust: 'dual', exhaustY: 0.44,
    rim: 'dark', rimStyle: 'six', grille: 0.5, grilleW: 0.7, doors: 4, archK: 1.26, flare: 0x16171a, mudflaps: 0x16171a, diffuser: false, plate: true, bed: true, steps: true,
  },
  // Le Mans style prototype: very low, narrow cabin bubble, tall wheel pontoons
  lmp: {
    ...base, L: 4.65, W: 1.9, H: 1.05, wb: 2.95, fo: 0.95, ride: 0.06, wr: 0.34, wrR: 0.35, tw: 0.31, twR: 0.34,
    noseH: 0.34, hood: 0.42, cowlF: 0.33, cowlH: 0.6, roofF: 0.44, roofR: 0.56, deckF: 0.8, deckH: 0.62, tailH: 0.6, noseW: 0.9, tailW: 0.96,
    cab: 0.46, waist: 0.9, noseLift: 0.03, tailLift: 0.25, rearGlass: false, splitter: true, wing: 'big', wingH: 1.0, wingW: 0.98, fin: true,
    rim: 'dark', rimStyle: 'ten', lights: 'tall', tail: 'tall', exhaust: 'dual', intake: true, noPlate: true,
  },
  // open-wheel single seater; row settings move it between eras
  formula: {
    ...base, formula: true, L: 5.0, W: 1.9, H: 0.97, wb: 3.1, fo: 0.95, ride: 0.05, wr: 0.33, wrR: 0.33, tw: 0.3, twR: 0.38,
    noseLift: 0.1, tailLift: 0.1, noseW: 0.1, tailW: 0.16, noseH: 0.22, hood: 0.4, cowlF: 0.38, cowlH: 0.5, roofF: 0.5, roofR: 0.55, roofK2: 0.98,
    deckF: 0.9, deckH: 0.34, tailH: 0.3, cab: 0.2, crown: 0.02, exhaust: 'centre', exhaustY: 0.3, rim: 'dark', rimStyle: 'ten',
    widthPts: [[0, 0.1], [0.19, 0.2], [0.36, 0.24], [0.42, 0.7], [0.6, 0.72], [0.8, 0.36], [1, 0.16]], extra: [0.36, 0.42, 0.6],
  },
};

export function resolve(row) {
  return { ...TEMPLATES[row.t], ...row };
}
