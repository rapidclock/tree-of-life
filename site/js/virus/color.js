// Colors of the viruses. Each realm has its own, and its branches have slightly different ones, so that relatives look alike.

/** `?`: what belongs to no realm. `other`: a realm that is newer than this list. */
export const REALM = { Riboviria: '#8fb4ff', Duplodnaviria: '#7fe0c0', Floreoviria: '#ffc98a', Varidnaviria: '#ff9db0', Volvereviria: '#c7a6ff', Efunaviria: '#9fe07f', Adnaviria: '#ffe08a',
  Pleomoviria: '#7fd4ff', Ribozyviria: '#ff8a6a', Singelaviria: '#d4ff9a', '?': '#aab4d8', other: '#e6b8d8' };

/** The same color, turned on the color wheel by some degrees. */
export function shade(color, turn) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16) / 255), most = Math.max(r, g, b), least = Math.min(r, g, b), d = most - least, light = (most + least) / 2;
  if (!d) return color;
  const strong = d / (1 - Math.abs(2 * light - 1)), hue = (most === r ? (g - b) / d : most === g ? 2 + (b - r) / d : 4 + (r - g) / d) * 60 + turn, a = strong * Math.min(light, 1 - light);
  return `#${[0, 8, 4].map(n => {
    const k = (n + (hue + 720) / 30) % 12;
    return Math.round((light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0');
  }).join('')}`;
}
