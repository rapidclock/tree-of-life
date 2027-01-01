// Simple drawings of viruses, to scale, from the sizes in data/viruses/texts.json (in nanometers). They show the outline, and are no pictures of a real one.

const BARS = [5, 10, 20, 50, 100, 200, 500, 1000], f = n => n.toFixed(1);
const around = (n, draw) => Array.from({ length: n }, (_, i) => draw(i / n * Math.PI * 2, i)).join('');

const SHAPES = {
  ball(w, h, more, s) {
    const r = w * s / 2, spikes = { spikes: [34, 7, 0], crown: [18, 11, 3.2], knobs: [14, 6, 2.4] }[more];
    return [r + 14, r + 14, `<circle r="${f(r)}" class="in"/><circle r="${f(r * .68)}" class="core"/>${spikes ? around(spikes[0], a => {
      const [x, y] = [Math.cos(a), Math.sin(a)], far = r + spikes[1];
      return `<path d="M${f(x * r)} ${f(y * r)}L${f(x * far)} ${f(y * far)}"/>${spikes[2] ? `<circle cx="${f(x * far)}" cy="${f(y * far)}" r="${spikes[2]}" class="dot"/>` : ''}`;
    }) : ''}`];
  },
  bubble(w, h, more, s) {
    const r = w * s / 2;
    return [r + 12, r + 12, `<circle r="${f(r)}" class="in"/><circle r="${f(r - 5)}"/>${around(18, a => `<path d="M${f(Math.cos(a) * r)} ${f(Math.sin(a) * r)}L${f(Math.cos(a) * (r + 7))} ${f(Math.sin(a) * (r + 7))}"/>`)}<path class="core" d="M${f(-r * .5)} 0C${f(-r * .4)} ${f(-r * .6)} ${f(r * .2)} ${f(r * .5)} ${f(r * .1)} ${f(-r * .1)}S${f(r * .5)} ${f(-r * .4)} ${f(r * .45)} ${f(r * .2)}"/>`];
  },
  ico(w, h, more, s) {
    const r = w * s / 2 * (more === 'fur' ? 2 / 3 : 1), at = (i, k = 1) => [Math.sin(i / 6 * Math.PI * 2) * r * k, -Math.cos(i / 6 * Math.PI * 2) * r * k], line = points => points.map(([x, y], i) => `${i ? 'L' : 'M'}${f(x)} ${f(y)}`).join(''), six = [0, 1, 2, 3, 4, 5].map(i => at(i)), three = [0, 2, 4].map(i => at(i, .56));
    return [w * s / 2 + 12, w * s / 2 + 12, `${more === 'fur' ? around(90, (a, i) => `<path class="fine" d="M${f(Math.cos(a) * r * .9)} ${f(Math.sin(a) * r * .9)}L${f(Math.cos(a) * r * (1.44 + .06 * (i % 2)))} ${f(Math.sin(a) * r * (1.44 + .06 * (i % 2)))}"/>`) : ''}<path class="in solid" d="${line(six)}Z"/><path d="${line(three)}Z"/>${three.map(([x, y], i) => [0, -1, 1].map(d => {
      const [a, b] = at((i * 2 + d + 6) % 6);
      return `<path d="M${f(x)} ${f(y)}L${f(a)} ${f(b)}"/>`;
    }).join('')).join('')}${more === 'knobs' ? six.map(([x, y]) => `<circle cx="${f(x * 1.06)}" cy="${f(y * 1.06)}" r="4" class="dot"/>`).join('') : ''}`];
  },
  rod(w, h, more, s) {
    const l = w * s / 2, r = Math.max(1.6, h * s / 2), n = Math.round(l * 2 / Math.max(4.5, r * .7));
    return [l + 8, r + 8, `<rect x="${f(-l)}" y="${f(-r)}" width="${f(l * 2)}" height="${f(r * 2)}" rx="${f(Math.min(2, r))}" class="in"/>${Array.from({ length: n - 1 }, (_, i) => `<path class="fine" d="M${f(-l + (i + 1) * l * 2 / n)} ${f(-r)}l${f(-r * .35)} ${f(r * 2)}"/>`).join('')}`];
  },
  thread(w, h, more, s) {
    const l = w * s / 2, r = Math.max(2.2, h * s), high = more ? 30 : 15, path = more ? `M${f(-l)} 14C${f(-l * .5)} -30 ${f(-l * .1)} 36 ${f(l * .45)} 4S${f(l * 1.06)} -34 ${f(l * .8)} -26S${f(l * .62)} 2 ${f(l * .8)} 6` : `M${f(-l)} 6C${f(-l * .5)} -18 ${f(-l * .2)} 18 ${f(l * .2)} 2S${f(l * .7)} -12 ${f(l)} 4`;
    return [l + 10, high + 8, `<path d="${path}" style="stroke-width:${f(r)}px" class="thick"/><path d="${path}" style="stroke-width:${f(Math.max(.8, r - 2.4))}px" class="hole"/>`];
  },
  bullet(w, h, more, s) {
    const l = w * s / 2, r = h * s / 2, top = -l + r, spikes = [];
    for (let x = top; x < l - 2; x += 8) spikes.push(`<path d="M${f(x)} ${f(-r)}v-6M${f(x)} ${f(r)}v6"/>`);
    for (let a = -75; a <= 75; a += 21) spikes.push(`<path d="M${f(top - Math.cos(a * Math.PI / 180) * r)} ${f(Math.sin(a * Math.PI / 180) * r)}L${f(top - Math.cos(a * Math.PI / 180) * (r + 6))} ${f(Math.sin(a * Math.PI / 180) * (r + 6))}"/>`);
    return [l + 12, r + 12, `<path class="in" d="M${f(l)} ${f(-r)}H${f(top)}A${f(r)} ${f(r)} 0 0 0 ${f(top)} ${f(r)}H${f(l)}Z"/>${spikes.join('')}${Array.from({ length: Math.floor((l * 2 - r - 6) / 7) }, (_, i) => `<path class="fine" d="M${f(top + 2 + i * 7)} ${f(-r * .66)}l-4 ${f(r * 1.32)}"/>`).join('')}`];
  },
  brick(w, h, more, s) {
    const l = w * s / 2, r = h * s / 2;
    return [l + 8, r + 8, `<rect x="${f(-l)}" y="${f(-r)}" width="${f(l * 2)}" height="${f(r * 2)}" rx="${f(r * .5)}" class="in"/><path class="core" d="M${f(-l * .72)} 0C${f(-l * .72)} ${f(-r * .8)} ${f(-l * .3)} ${f(-r * .5)} 0 ${f(-r * .26)}S${f(l * .72)} ${f(-r * .8)} ${f(l * .72)} 0S${f(l * .3)} ${f(r * .5)} 0 ${f(r * .26)}S${f(-l * .72)} ${f(r * .8)} ${f(-l * .72)} 0Z"/>`];
  },
  oval(w, h, more, s) {
    const l = w * s / 2, r = h * s / 2;
    return [l + 50, r + 8, `<ellipse rx="${f(l)}" ry="${f(r)}" class="in"/><rect x="${f(-l * .8)}" y="${f(-r * .62)}" width="${f(l * 1.6)}" height="${f(r * 1.24)}" rx="${f(r * .5)}" class="core"/>${more ? `<path d="M${f(l)} 0c14 -8 22 10 40 1"/>` : ''}`];
  },
  /** Head: width and height. Tail: length and width. */
  tailed(w, h, more, s, tail, thin, legs) {
    const a = w * s / 2, b = h * s / 2, t = tail * s, r = Math.max(1.5, thin * s / 2), all = b * 2 + t, up = -all / 2;
    const head = `M0 ${f(up)}L${f(a)} ${f(up + b * .5)}V${f(up + b * 1.5)}L0 ${f(up + b * 2)}L${f(-a)} ${f(up + b * 1.5)}V${f(up + b * .5)}Z`, foot = up + all, rows = Array.from({ length: Math.round(t / 6) }, (_, i) => `<path class="fine" d="M${f(-r)} ${f(up + b * 2 + 3 + i * 6)}h${f(r * 2)}"/>`).join('');
    const fibers = legs ? [-1, 1].flatMap(d => [1, .62, .3].map(k => `<path d="M${f(d * r)} ${f(foot - 3)}L${f(d * (r + 46 * k))} ${f(foot - 34 - 8 * k)}L${f(d * (r + 78 * k))} ${f(foot + 8)}"/>`)).join('') : `<path d="M0 ${f(foot)}v8"/>`;
    return [legs ? r + 84 : a + 10, all / 2 + 14, `<path class="in solid" d="${head}"/><path d="M${f(-a)} ${f(up + b * .5)}L0 ${f(up + b * .95)}L${f(a)} ${f(up + b * .5)}M0 ${f(up + b * .95)}V${f(up + b * 2)}"/><rect x="${f(-r)}" y="${f(up + b * 2)}" width="${f(r * 2)}" height="${f(t)}" class="in"/>${rows}${legs ? `<path d="M${f(-r * 2)} ${f(foot)}h${f(r * 4)}"/>` : ''}${fibers}`];
  },
  ring() {
    return [120, 26, '<path d="M-112 0C-112 -13 -96 -13 -90 -5S-76 -5 -70 -8S-56 -4 -50 -6S-36 -9 -30 -5S-14 -7 -8 -5S8 -9 14 -6S30 -4 36 -6S52 -9 58 -5S74 -5 80 -6S112 -14 112 0S86 13 80 6S64 5 58 5S42 9 36 6S20 5 14 6S-2 9 -8 5S-24 5 -30 5S-44 9 -50 6S-64 5 -70 8S-84 5 -90 5S-112 13 -112 0Z"/>'];
  },
};

/** Returns the drawing and what to say about it, or ''. */
export function shape([kind, w, h, ...more], sized = true) {
  const tall = kind === 'tailed' ? h + more[0] : h, scale = w ? Math.min(300 / w, (kind === 'tailed' ? 150 : 104) / tall, 3.4) : 1, draw = SHAPES[kind];
  if (!draw) return '';
  const [half, high, inside] = kind === 'tailed' ? draw(w, h, '', scale, ...more) : draw(w, h, more[0], scale), bar = sized && w ? BARS.findLast(b => b * scale <= 120) || 5 : 0, foot = bar ? 30 : 4;
  const box = [-Math.max(half, 70), -high, Math.max(half, 70) * 2, high * 2 + foot], length = bar * scale;
  return `<svg class="shape" viewBox="${box.map(f).join(' ')}" style="width:min(100%,${f(box[2])}px)" role="img" aria-label="Simple drawing of its shape">${inside}${bar ? `<path class="bar" d="M${f(-length / 2)} ${f(high + 6)}v6h${f(length)}v-6"/><text x="0" y="${f(high + 26)}">${bar.toLocaleString('en-US')} nanometers</text>` : ''}</svg>`;
}
