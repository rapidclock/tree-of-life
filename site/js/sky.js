// The colors of the sky at each moment of time, from the approved design. Mass extinctions turn it red.

import { EXTINCTIONS } from './scale.js';

// [place on the timeline, dark, clouds, light]
const COLORS = [
  [0, '#1a0806', '#57180c', '#e0672a'], [.06, '#0a0c1c', '#2a1638', '#c0637a'], [.16, '#08161a', '#3b2a18', '#cf8a3c'], [.24, '#041a1e', '#0c4a4a', '#46c9a6'],
  [.3, '#0a1a2c', '#3f6f92', '#cfe8ff'], [.345, '#06182a', '#1d4c78', '#9fd2ff'], [.4, '#03182a', '#07506a', '#37d6d0'], [.475, '#081428', '#2c4a7c', '#8fb0ff'],
  [.54, '#05181a', '#125048', '#5fd09a'], [.61, '#06180e', '#1f5a28', '#a6d95c'], [.65, '#1c0a06', '#6b2412', '#ff7a3a'], [.69, '#170c0a', '#5c3318', '#e0a050'],
  [.74, '#06180f', '#175a3c', '#7fe08a'], [.83, '#0a1430', '#3a2a78', '#ff86a8'], [.862, '#1a0604', '#7a1e0c', '#ff6a2a'], [.9, '#0a1622', '#2b4f56', '#ffd08a'],
  [.96, '#070d22', '#1c3266', '#ffc58a'], [1, '#050817', '#1a2558', '#7fa8ff'],
].map(([place, ...colors]) => [place, ...colors.map(c => [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) / 255) ** 1.1 * 1.05))]);

const mix = (a, b, k) => a.map((x, i) => x + (b[i] - x) * k);

export class Sky {
  constructor(scale) {
    this.extinctions = EXTINCTIONS.map(e => scale.place(e[0]));
    this.colors = null;
  }

  /** Moves the colors towards those of this moment. */
  move(place, seconds) {
    const at = Math.min(1, place);
    let i = 1;
    while (i < COLORS.length - 1 && COLORS[i][0] < at) i++;
    const [a, ...from] = COLORS[i - 1], [b, ...to] = COLORS[i], k = Math.max(0, (at - a) / (b - a)), goal = from.map((c, j) => mix(c, to[j], k));
    this.colors = this.colors ? this.colors.map((c, j) => mix(c, goal[j], 1 - Math.exp(-seconds * 2.2))) : goal;
  }

  /** How much of the red glow of a mass extinction is left. */
  heat(place) {
    if (place >= .985) return 0;
    return Math.max(0, ...this.extinctions.map(e => (place > e ? Math.exp((e - place) * 34) : 0)));
  }
}
