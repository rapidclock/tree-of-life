// Time: the stretched scale that the tree is drawn on, the periods of Earth's history, and how ages are written.
// Ages are in millions of years. A "place" runs from 0 (Earth forms) to 1 (today) along the timeline.
// A "ring" is the same moment measured from the center of the round map (0) to its rim (1).
// The "height" of a moment is how far up the tree it is when you look at the tree from the side.

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/** Boundaries from the International Chronostratigraphic Chart. [name, start, what it is known for] */
export const PERIODS = [
  ['Hadean', 4567, 'Young Earth, first oceans'],
  ['Archean', 4031, 'Microbes and no free oxygen'],
  ['Proterozoic', 2500, 'Oxygen, then complex cells'],
  ['Cambrian', 538.8, 'Animals burst into view'],
  ['Ordovician', 486.85, 'Life fills the seas'],
  ['Silurian', 443.1, 'Plants take hold on land'],
  ['Devonian', 419.62, 'Age of fishes'],
  ['Carboniferous', 358.86, 'Coal forests and giant insects'],
  ['Permian', 298.9, 'One supercontinent'],
  ['Triassic', 251.9, 'Recovery, and the first dinosaurs'],
  ['Jurassic', 201.4, 'Giant dinosaurs'],
  ['Cretaceous', 143.1, 'Flowers and T. rex'],
  ['Paleogene', 66, 'Mammals spread out'],
  ['Neogene', 23.04, 'Grasslands and apes'],
  ['Quaternary', 2.58, 'Ice ages and people'],
];

/** The five great mass extinctions. */
export const EXTINCTIONS = [
  [443.1, 'End of the Ordovician'],
  [372.15, 'Late Devonian'],
  [251.9, 'End of the Permian, the largest of all'],
  [201.4, 'End of the Triassic'],
  [66, 'End of the Cretaceous, when the asteroid hit'],
];

export const periodAt = age => PERIODS.findLast(p => age <= p[1] * .9985) || PERIODS[0];

export class Scale {
  /** points: [[age, place], ...] from oldest to youngest, as in meta.json. */
  constructor(points) {
    this.points = points;
  }

  place(age) {
    const { points } = this;
    for (let i = 1; i < points.length; i++) {
      const [a, x] = points[i - 1], [b, y] = points[i];
      if (age >= b) return clamp(x + (y - x) * (a - age) / (a - b), 0, 1);
    }
    return 1;
  }

  age(place) {
    const { points } = this;
    for (let i = 1; i < points.length; i++) {
      const [a, x] = points[i - 1], [b, y] = points[i];
      if (place <= y) return a + (b - a) * clamp((place - x) / (y - x), 0, 1);
    }
    return 0;
  }

  ring(age) {
    return ringOf(this.place(age));
  }
}

// The center of the map is squeezed, because few lines run there.
export const ringOf = place => (.06 + 9.9 * place ** 1.8) / 9.96;
export const placeOf = ring => clamp((ring * 9.96 - .06) / 9.9, 0, 1) ** (1 / 1.8);

/** The height above the start of time, in the same unit as the ring. It rises fast at first, so that the tree has a stem, and slowly at the end, so that it spreads out.
 *  The graphics card works it out in the same way: see `rise` in gl.js. */
export const heightOf = ring => .743 * (1 - (1 - placeOf(ring)) ** 1.55);

/** The ring at a height. */
export const ringAt = height => ringOf(1 - (1 - clamp(height / .743, 0, 1)) ** (1 / 1.55));

const round = (x, digits) => String(+x.toFixed(digits));

function parted(age) {
  if (age >= 1000) return [round(age / 1000, 2), 'billion'];
  if (age >= 1) return [round(age, age >= 20 ? 0 : 1), 'million'];
  return [(Math.round(age * 10000) * 100).toLocaleString('en-US'), ''];
}

/** "66 million", "1.74 billion", "43,000" */
export const short = age => parted(age).filter(Boolean).join(' ');

/** The same without rounding, for the rings of the map: "145.5 million" */
export const exact = age => (age >= 1000 ? `${round(age / 1000, 4)} billion` : age >= 1 ? `${round(age, 3)} million` : (Math.round(age * 1e6)).toLocaleString('en-US'));

/** "66 million years ago" */
export const ago = age => (age < .00005 ? 'today' : `${short(age)} years ago`);

/** The same with one decimal, for limits, because they are often borders of periods, and for dates that are compared. */
const finer = (age, billions = age >= 1000) => (billions ? [round(age / 1000, 3), 'billion'] : age >= 1 ? [round(age, 1), 'million'] : parted(age));

/** "75.2 million" */
export const fine = age => finer(age).filter(Boolean).join(' ');

/** "72.2 to 66 million years ago" */
export function span(old, young) {
  const parts = x => finer(x, young >= 1000);
  if (young < .00005) return `the last ${parts(old).filter(Boolean).join(' ')} years`;
  const [a, unit] = parts(old), [b, unit2] = parts(young);
  if (a === b && unit === unit2) return `about ${a}${unit && ' ' + unit} years ago`;
  return `${a}${unit && unit !== unit2 ? ' ' + unit : ''} to ${b}${unit2 && ' ' + unit2} years ago`;
}
