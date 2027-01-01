// Draws the map of the viruses over the same sky as the tree: a glow for each realm, the branches that join the groups inside it, a soft disc for each family
// and genus, and a point of light for each species. What is lit stands out, and the rest becomes dark, in the same way as the lines of the tree.

const SEGMENTS = 20;
export const MOST_REALMS = 24;      // that the graphics have room for. Today there are 10, and what has no realm
// Everything has its own brightness, `shine`: 1 as always, less for what steps back, more for what the visitor asked for. See Shine below
const VIEW = `uniform vec2 screen, middle, at; uniform float k, dpr, alpha; uniform vec2 centers[${MOST_REALMS}];
vec2 spot(vec2 p, float realm) { return (p + centers[int(realm)] - at) * k + middle; }
vec4 clip(vec2 p) { return vec4(p.x / screen.x * 2. - 1., 1. - p.y / screen.y * 2., 0., 1.); }
`;

// a: place relative to the middle of the realm, radius, realm | c: color | kind: 0 a realm, 1 a family, 2 a genus, 3 a point where branches meet
const DISC = [`layout(location = 0) in vec4 a; layout(location = 1) in vec4 ca; layout(location = 2) in float kind; layout(location = 3) in float shine; ${VIEW}
uniform float dim; out vec2 v; out vec4 c; flat out float r, what;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2. - 1.; what = kind; r = what > 2.5 ? clamp(a.z * pow(k, .45), 1., 5.5) : a.z * k;
  float wide = what < .5 ? r * 1.5 + 26. : what > 2.5 ? r * 3. + 1. : r + 2., strong = what > 2.5 ? min(shine, 1.15) : shine > 1. ? shine * shine : shine; v = corner * wide; c = ca; c.a *= alpha * (what < .5 ? mix(.45, 1., dim) * mix(.22, 1., min(shine, 1.)) : mix(dim, max(dim, .3), step(2.5, what)) * strong);
  gl_Position = clip(spot(a.xy, a.w) + v);
  if (r < (what < .5 || what > 2.5 ? 0. : what < 1.5 ? 7. : 9.)) gl_Position = vec4(2., 2., 2., 1.);
}`, `in vec2 v; in vec4 c; flat in float r, what; out vec4 o; uniform float dpr;
void main() {
  float d = length(v), a; vec3 color = c.rgb;
  if (what < .5) {
    float q = d / (r * 1.5 + 26.);
    a = (.17 * pow(max(0., 1. - q), 1.6) + .05 * smoothstep(r + 1., r - 1., d)) * mix(.22, 1., smoothstep(1700., 420., r));          // inside an island it is night again
  } else if (what > 2.5) {
    color = mix(c.rgb, vec3(1.), .62); a = smoothstep(r + .6, r - .6, d) * .95 + .3 * pow(max(0., 1. - d / (r * 3.)), 2.);
  } else {
    float line = 1. - smoothstep(.45, .45 + 1.2 / dpr, abs(d - r)), near = what < 1.5 ? smoothstep(7., 26., r) * smoothstep(1500., 500., r) : smoothstep(9., 34., r) * smoothstep(1500., 500., r);
    a = smoothstep(r + .5, r - .5, d) * (.035 + .05 * pow(clamp(d / r, 0., 1.), 3.)) + line * (what < 1.5 ? .24 : .13);
    a *= near;
  }
  o = vec4(color * a * c.a, 1.);
}`];

// A branch from a group to one that belongs to it. a, b: the four points of the curve | more: realm, how many species, and 1 if it leads to a family
// Where very many start at one point they are weaker, above all near this point
const BRANCH = [`layout(location = 0) in vec4 a; layout(location = 1) in vec4 b; layout(location = 2) in vec4 ca; layout(location = 3) in vec3 more; layout(location = 4) in float shine; ${VIEW}
uniform float dim; out vec4 c; out float side; flat out float wide;
void main() {
  float what = more.z, t = float(gl_VertexID >> 1) / ${SEGMENTS}., u = 1. - t; side = float(gl_VertexID & 1) * 2. - 1.;
  vec2 p = u * u * u * a.xy + 3. * u * u * t * a.zw + 3. * u * t * t * b.xy + t * t * t * b.zw, d = 3. * u * u * (a.zw - a.xy) + 6. * u * t * (b.xy - a.zw) + 3. * t * t * (b.zw - b.xy); float l = length(d); d = l > 1e-5 ? d / l : vec2(1., 0.);
  float w = clamp((what > .5 ? .03 : .042) * sqrt(more.y) * pow(k, .5), .45, 4.6); wide = w + 1.5;
  c = ca; c.a *= alpha * mix(1., smoothstep(-.05, .5, t), step(ca.a, .99)) * max(dim, .22) * (shine > 1. ? mix(1., shine, .5) : shine) * (what > .5 ? mix(.3, .42, smoothstep(2., 7., k)) : mix(.62, .8, smoothstep(2., 7., k))); gl_Position = clip(spot(p, more.x) + vec2(-d.y, d.x) * side * wide);
}`, `in vec4 c; in float side; flat in float wide; out vec4 o; uniform float dpr;
void main() { float x = abs(side) * wide, w = wide - 1.5; o = vec4(mix(c.rgb, vec3(1.), .3) * c.a * (1. - smoothstep(w - .5 / dpr, w + .9 / dpr, x) + .16 * (1. - x / wide)), 1.); }`];

// a: place, realm | light: 0 as always, 1 lit, 2 open
const POINT = [`layout(location = 0) in vec3 a; layout(location = 1) in vec4 ca; layout(location = 2) in float light; layout(location = 3) in float shine; ${VIEW}
uniform float dim, time; out vec4 c; flat out float lit, size;
float h(float n) { return fract(sin(n * 78.233) * 43758.5453); }
void main() {
  float own = h(a.x * 3.1 + a.y * 7.7), glow = 1. - dim; lit = light > .5 ? 1. : 0.;
  size = clamp(.62 * pow(k, .78), 1.05, 15.) * (.82 + .36 * own);
  float bright = (.62 + .38 * own) * (.9 + .1 * sin(time * (.5 + own) + own * 40.));
  if (lit > .5) { size = max(size * 1.15, mix(size, 3.1, glow)); bright = 1.; } else { bright *= dim * (shine > 1. ? mix(1., shine, .45) : shine); size *= clamp(.9 + .22 * (shine - .5), .9, 1.2); }
  if (light > 1.5) size *= 1.35;
  c = vec4(mix(ca.rgb, vec3(1., .87, .68), lit * glow * .85), bright * alpha);
  gl_PointSize = size * (lit > .5 ? 5.2 : 3.4) * dpr; gl_Position = clip(spot(a.xy, a.z));
}`, `in vec4 c; flat in float lit, size; out vec4 o; uniform float dpr;
void main() {
  float d = length(gl_PointCoord - .5) * 2. * (lit > .5 ? 5.2 : 3.4) * .5, soft = .5 / (size * dpr);         // in sizes of the point
  float core = smoothstep(.5 + soft, .5 - soft, d), halo = pow(max(0., 1. - d / (lit > .5 ? 2.6 : 1.7)), 2.4);
  o = vec4((mix(c.rgb, vec3(1.), .42) * core + c.rgb * halo * (lit > .5 ? .55 : .34)) * c.a, 1.);
}`];

const FEW = 26;                     // in larger genera there would be too many of these lines

/** A thin line from each species to the middle of its genus. It shows what belongs together, not time. */
const SPOKE = [`layout(location = 0) in vec4 a; layout(location = 1) in vec4 ca; layout(location = 2) in float realm; layout(location = 3) in float shine; ${VIEW}
uniform float dim; out vec4 c; out float side; flat out float wide;
void main() {
  float end = float(gl_VertexID & 1); side = float(gl_VertexID >> 1) * 2. - 1.;
  vec2 p = spot(a.xy, realm), q = spot(a.zw, realm), d = q - p; float l = length(d); d = l > .01 ? d / l : vec2(1., 0.);
  wide = 1.3; vec2 here = mix(p, q, end) + vec2(-d.y, d.x) * side * wide;
  c = ca; c.a *= alpha * dim * shine * smoothstep(7., 20., k) * mix(.42, .16, end); gl_Position = clip(here);
}`, `in vec4 c; in float side; flat in float wide; out vec4 o; uniform float dpr;
void main() { float x = abs(side) * wide; o = vec4(c.rgb * c.a * (1. - smoothstep(.35, .35 + 1. / dpr, x)), 1.); }`];

/** The curves that join a realm with its groups, and these with their own. Each one leaves in the direction in which the branch before it arrived. In map units, relative to the middle of the realm. */
export function branchesOf(viruses) {
  const all = [];
  const grow = (group, [x0, y0], [dx, dy]) => {
    const add = (child, x, y, rim) => {
      let far = Math.hypot(x - x0, y - y0);
      if (far < .01) return [0, 0];
      const u = (x - x0) / far, v = (y - y0) / far;
      far -= rim;
      const x1 = x0 + u * far, y1 = y0 + v * far, still = !dx && !dy, bend = Math.max(0, .55 + .45 * (u * dx + v * dy)) * far * .42;
      if (far > .05) all.push({ child, curve: [x0, y0, x0 + (still ? u : dx) * bend, y0 + (still ? v : dy) * bend, x1 - u * far * .3, y1 - v * far * .3, x1, y1] });
      return [u, v];
    };
    for (const g of group.groups) grow(g, [g.rootX, g.rootY], add(g, g.rootX, g.rootY, 0));
    for (const f of viruses.families) if (f.parent === group && f.name) add(f, f.dx, f.dy, f.r);
  };
  for (const r of viruses.realms) {
    if (r.name) grow(r, [r.rootX, r.rootY], [0, 0]);
    else for (const g of r.groups) grow(g, [g.rootX, g.rootY], [0, 0]);         // what has no realm is no group, but some of its families are related
  }
  return all;
}

/** How bright each piece of one kind is. It never jumps: each piece is on its way from what it was to what it should be. `ranges`: the species that it stands for, two numbers for each piece. */
class Shine {
  constructor(gl, array, place, ranges, each) {
    const now = new Float32Array(ranges.length / 2).fill(1), buffer = gl.createBuffer();
    Object.assign(this, { gl, ranges, now, goal: now.slice(), buffer, still: true });
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, now, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, 1, gl.FLOAT, false, 4, 0);
    if (each) gl.vertexAttribDivisor(place, 1);
  }

  aim(level) {
    const { goal, ranges } = this;
    for (let i = 0; i < goal.length; i++) goal[i] = level(ranges[i * 2], ranges[i * 2 + 1]);
    this.still = false;
  }

  /** share: how much of the way that is left comes now. */
  step(share) {
    if (this.still) return;
    const { gl, now, goal } = this;
    let far = 0;
    for (let i = 0; i < now.length; i++) {
      const d = goal[i] - now[i];
      now[i] += d * share;
      if (d > far || -d > far) far = Math.abs(d);
    }
    this.still = far * (1 - share) < .004;
    if (this.still) now.set(goal);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, now);
  }
}

export class VirusPainter {
  /** painter: the one of the tree, see makePainter in gl.js. */
  constructor(painter, viruses, branches) {
    Object.assign(this, { painter, viruses });
    const { gl, program } = painter, { count, realms, groups, families, genera, genusOf, dx, dy } = viruses, rgb = color => [1, 3, 5].map(i => (parseInt(color.slice(i, i + 2), 16) / 255) ** 1.35);
    this.disc = program(DISC);
    this.branch = program(BRANCH);
    this.point = program(POINT);
    this.spoke = program(SPOKE);
    const shape = (data, sizes, each) => {
      const array = gl.createVertexArray(), buffer = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b) * 4;
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      let at = 0;
      sizes.forEach((size, i) => {
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, at);
        if (each) gl.vertexAttribDivisor(i, 1);
        at += size * 4;
      });
      return array;
    };
    // what has no realm is no group, so it has no glow around all of it
    const disc = (g, what, strong = 1) => ({ g, piece: [g.dx || 0, g.dy || 0, g.r, (g.realm || g).i, ...rgb(g.color), strong, what] });
    const node = g => ({ g, piece: [g.rootX, g.rootY, .62 + .024 * Math.sqrt(g.n), (g.realm || g).i, ...rgb(g.color), 1, 3] });
    const discs = [...realms.filter(r => r.name).map(r => disc(r, 0)), ...families.filter(f => f.n > 1).map(f => disc(f, 1, f.realm.name ? 1 : 1.3)), ...genera.filter(g => g.n > 1 && g.family.n > g.n).map(g => disc(g, 2)), ...realms.filter(r => r.name && (r.groups.length || r.families.length > 1)).map(node), ...groups.map(node)];
    this.shines = [];
    const shines = (array, place, ranges, each) => this.shines.push(new Shine(gl, array, place, new Float32Array(ranges.flat()), each));
    this.discs = { array: shape(new Float32Array(discs.flatMap(d => d.piece)), [4, 4, 1], true), count: discs.length };
    shines(this.discs.array, 3, discs.map(d => viruses.range(d.g)), true);
    const crowd = new Map();
    for (const { child } of branches) crowd.set(child.parent, (crowd.get(child.parent) || 0) + 1);
    const lines = branches.map(({ child: g, curve }) => [...curve, ...rgb(g.color), g.kind === 'family' && crowd.get(g.parent) > 24 ? .62 : 1, g.realm.i, g.n, g.kind === 'family' ? 1 : 0]);
    this.branches = { array: shape(new Float32Array(lines.flat()), [4, 4, 4, 3], true), count: lines.length };
    shines(this.branches.array, 4, branches.map(({ child }) => viruses.range(child)), true);
    const points = new Float32Array(count * 7), spokes = [], ends = [];
    for (let i = 0; i < count; i++) {
      const g = genera[genusOf[i]], c = rgb(g.color);
      points.set([dx[i], dy[i], g.realm.i, ...c, 1], i * 7);
      if (g.n > FEW || Math.hypot(dx[i] - g.dx, dy[i] - g.dy) <= .05) continue;
      spokes.push(dx[i], dy[i], g.dx, g.dy, ...c, 1, g.realm.i);
      ends.push([i, i + 1]);
    }
    this.points = { array: shape(points, [3, 4], false), count };
    this.light = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.light);
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(count), gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.UNSIGNED_BYTE, false, 1, 0);
    shines(this.points.array, 3, Array.from({ length: count }, (_, i) => [i, i + 1]), false);
    this.spokes = { array: shape(new Float32Array(spokes), [4, 4, 1], true), count: ends.length };
    shines(this.spokes.array, 3, ends, true);
    gl.bindVertexArray(null);
  }

  /** light: for each species 0, 1 (lit) or 2 (open). */
  mark(light) {
    const { gl } = this.painter;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.light);
    gl.bufferData(gl.ARRAY_BUFFER, light, gl.DYNAMIC_DRAW);
  }

  /** level: a function that tells how bright what stands for the species `from` to `to` should be. */
  aim(level) {
    for (const shine of this.shines) shine.aim(level);
  }

  step(share) {
    for (const shine of this.shines) shine.step(share);
  }

  draw({ camera, alpha, dim, time, dpr }) {
    if (alpha <= .003) return;
    const { gl } = this.painter, { realms } = this.viruses, view = { screen: [camera.width, camera.height], middle: camera.middle(), at: [camera.x, camera.y], k: camera.k, alpha, dim, time, dpr, 'centers[0]': realms.flatMap(r => [r.x, r.y]) };
    const draw = (program, { array, count }, corners) => {
      program.use(view);
      gl.bindVertexArray(array);
      if (corners) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, count);
      else gl.drawArrays(gl.POINTS, 0, count);
    };
    draw(this.disc, this.discs, 4);
    if (this.branches.count) draw(this.branch, this.branches, SEGMENTS * 2 + 2);
    if (camera.k > 7) draw(this.spoke, this.spokes, 4);
    draw(this.point, this.points, 0);
    gl.bindVertexArray(null);
  }
}
