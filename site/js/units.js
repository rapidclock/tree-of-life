// Weights, lengths and times, in metric and in everyday American units.

import { number } from './words.js';

/** Halves are rounded up: 1.355 is stored as a little less than that. */
export const round = (x, digits = 3) => number(+(x * (1 + 1e-12)).toPrecision(digits));
/** "1.2 to 3.4", or "1.2" if both are the same when rounded. */
const between = (values, per, digits) => [...new Set(values.map(x => round(x / per, digits)))].join(' to ');
const tons = n => (n === '1' ? 'ton' : 'tons');

/** Grams as "149 kg (328 lb)". */
export function weight(g, digits = 3) {
  const [t, us] = [round(g / 1e6, digits), round(g / 907185, digits)];
  if (g >= 1e6) return `${t} metric ${tons(t)} (${us} US ${tons(us)})`;
  if (g >= 1000) return `${round(g / 1000, digits)} kg (${round(g / 453.592, g < 10000 ? 2 : digits)} lb)`;
  if (g >= 1) return `${round(g, digits)} g (${round(g / 28.3495, 2)} oz)`;
  return `${round(g * 1000, digits)} mg`;
}

/** Two weights in grams as "130 to 480 kg (280 to 1,100 lb)". */
export function weights(low, high, digits = 2) {
  const [per, name, other, foreign] = high >= 1e6 ? [1e6, 'metric tons', 907185, 'US tons'] : high >= 1000 ? [1000, 'kg', 453.592, 'lb'] : [1, 'g', 28.3495, 'oz'];
  const said = (each, unit) => (n => `${n} ${n === '1' ? unit.replace(/s$/, '') : unit}`)(between([low, high], each, digits));
  return `${said(per, name)} (${said(other, foreign)})`;
}

/** Millimeters as "2.17 m (7.1 ft)". */
export const length = mm => lengths(mm, mm);

/** Two lengths in millimeters as "4.8 to 6.2 cm (1.9 to 2.4 in)". */
export function lengths(low, high) {
  const both = [low, high];
  if (high >= 1000) return `${between(both, 1000, 3)} m (${between(both, 304.8, high < 3048 ? 2 : 3)} ft)`;
  if (high >= 10) return `${between(both, 10, 3)} cm (${between(both, 25.4, 2)} in)`;
  return `${between(both, 1, 3)} mm`;
}

export const meters = m => `${number(m)} m (${number(Math.round(m * 3.28084))} ft)`;

/** Days as "109 days (about 3.6 months)". */
export function days(n) {
  const whole = n >= 10 ? Math.round(n) : +n.toPrecision(2);
  return `${number(whole)} ${whole === 1 ? 'day' : 'days'}${n >= 700 ? ` (about ${round(n / 365.25, 2)} years)` : n >= 75 ? ` (about ${round(n / 30.44, 2)} months)` : ''}`;
}
