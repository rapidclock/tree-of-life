// Draws the sky and the tree with WebGL 2. No libraries.
// Every line is one "instance": the graphics card bends it into shape, so that moving the map costs almost nothing.

import { smooth } from './camera.js';

/** What one instance of a line holds: 8 numbers and 2 colors (red, green, blue, strength). */
export const LINE = { arc: 2 };     // a line with this bend is an arc around the center
export const POINT = { solid: 0, hollow: 1, lit: 2 };     // the last one is added to one of the others

const SCREEN = `out vec2 v;
void main() { v = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v * 2. - 1., 0., 1.); }`;

const SKY = `in vec2 v; out vec4 o;
uniform vec3 dark, cloud, light; uniform vec2 off; uniform vec4 facing; uniform float wide, time, heat;
float h(vec3 p) { p = fract(p * .3183 + vec3(.1, .17, .13)); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(mix(h(i), h(i + vec3(1, 0, 0)), f.x), mix(h(i + vec3(0, 1, 0)), h(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(h(i + vec3(0, 0, 1)), h(i + vec3(1, 0, 1)), f.x), mix(h(i + vec3(0, 1, 1)), h(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = .5, s = 0.; for (int i = 0; i < 5; i++) { s += a * n(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= .5; } return s; }
void main() {
  vec2 q = v * 2. - 1.; vec3 d = normalize(vec3(q.x * wide * .7 + off.x, 1., q.y * .7 + off.y));
  d.yz = vec2(d.y * facing.y - d.z * facing.x, d.y * facing.x + d.z * facing.y);          // the view leans
  d.xz = vec2(d.x * facing.w - d.z * facing.z, d.z * facing.w + d.x * facing.z);          // the tree is turned, and the sky with it
  vec3 p = d * 2.1 + vec3(0., 0., time * .006);
  float w = fbm(p * 1.3 + 4.), a = fbm(p + w * 1.5), b = fbm(p * 2.2 - w * 1.2 + 8.);
  float puff = smoothstep(.34, .72, a), wisp = smoothstep(.44, .8, b) * smoothstep(.34, .64, a), lane = smoothstep(.55, .3, fbm(p * 1.7 + 20.));
  vec3 c = mix(dark * (.7 + .6 * a), cloud, puff * .8) + light * wisp * wisp * .6;
  float r = length(q * vec2(.8, 1.));
  c *= (1. - lane * .5) * (1. - .5 * smoothstep(.4, 1.6, r));
  c += vec3(.9, .22, .08) * heat * (.1 + .5 * puff) * exp(-r * 1.2);
  o = vec4(c, 1.);
}`;

// a little noise hides the steps between dark colors
const COPY = `in vec2 v; out vec4 o; uniform sampler2D t; uniform float night;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.98, 78.23))) * 43758.5); }
void main() { o = vec4(texture(t, v).rgb * night + (h(gl_FragCoord.xy) - .5) / 200., 1.); }`;

const STAR = [`layout(location = 0) in vec4 a; layout(location = 1) in vec3 k;
uniform vec2 off; uniform float time, px; out vec3 c;
void main() {
  vec2 p = fract((a.xy + off * (.25 + .6 * k.x)) * .5 + .5) * 2. - 1.; gl_Position = vec4(p, 0., 1.);
  float twinkle = .75 + .25 * sin(time * (.6 + k.y * 1.4) + k.x * 40.); gl_PointSize = a.w * px;
  c = mix(vec3(.72, .83, 1.), vec3(1., .86, .7), k.z) * twinkle * (.3 + .6 * k.x);
}`, `in vec3 c; out vec4 o; void main() { float a = smoothstep(1., 0., length(gl_PointCoord - .5) * 2.); o = vec4(c * a * a, 1.); }`];

// Angle and ring to screen, measured from the middle of the screen like in camera.js, so that it stays exact however far you zoom.
// `at` gives the place on the screen in pixels, and as a third number how far away it is: 1 is as far as the middle of the view.
const MAP = `uniform vec4 cam, frame, lean; uniform vec2 screen, fade, pivot; uniform float squeeze, shift, rim, now, dpr, dusk, wound, veil;
// cam: radius, depth, ring and swirl in the middle of the screen | wound: how far the lines are wound up there | frame: directions outward and sideways
// lean: how far the view leans, as sine and cosine, how much smaller things get with each pixel of distance, and the height of the moment shown
float rise(float g) { float u = pow(clamp((g * 9.96 - .06) / 9.9, 0., 1.), .5556); return .743 * (1. - pow(1. - u, 1.55)); }       // heightOf in scale.js
// sin() on a graphics card is only good to about 1 in 10,000, far too coarse when the rim is millions of pixels away
float fine(float a) { float b = a * a; return abs(a) < .6 ? a * (1. - b / 6. * (1. - b / 20. * (1. - b / 42.))) : sin(a); }
// what all places on a ring have in common: how far it is from the center and from the middle of the screen, and how much further the lines are wound up there
vec3 circle(float g) { float away = cam.y * (g - cam.z); return vec3(cam.x + away, away, cam.w * (1. - pow(max(g, 1e-5), .5556)) - wound); }
float turned(float angle, vec3 ring) { return (angle + shift) * squeeze + ring.z; }
vec2 ground(float angle, vec3 ring) {
  float a = turned(angle, ring), s = fine(a * .5);
  return screen * .5 + frame.xy * (ring.y - 2. * ring.x * s * s) + frame.zw * ring.x * fine(a);
}
vec3 raise(vec2 p, float g) {
  if (lean.x == 0.) return vec3(p, 1.);
  vec2 d = p - pivot; float high = cam.y * (rise(g) - lean.w), away = 1. - (d.y * lean.x + high * lean.y) * lean.z;
  if (abs(away) < 1e-3) away = 1e-3;
  return vec3(pivot + vec2(d.x, d.y * lean.y - high * lean.x) / away, away);
}
vec3 at(float angle, float g) { return raise(ground(angle, circle(g)), g); }
// what is behind the eye, or too close to it, is cut off by the graphics card
vec4 clip(vec3 p) { return vec4((p.x / screen.x * 2. - 1.) * p.z, (1. - p.y / screen.y * 2.) * p.z, lean.x == 0. ? 0. : .12, p.z); }
// seen from the side, the branches on this side of the tree are fainter, so that they do not hide the others
float clear(float angle, float g, float away, float dusk) {
  if (lean.x == 0.) return veil;          // the tree fades when the map of the viruses takes its place
  float a = turned(angle, circle(g)), back = -frame.y * cos(a) - frame.w * sin(a);
  return mix(1., .16 + .84 * smoothstep(-.35, .55, back), dusk) * smoothstep(.15, .45, away) * veil;
}
`;

const IN = `layout(location = 0) in vec4 a; layout(location = 1) in vec4 b; layout(location = 2) in vec4 ca; layout(location = 3) in vec4 cb;
`;

const RIBBON = [IN + MAP + `uniform float parts, grown; out vec4 c0, c1, m; out float dash;
// a: angle at the start, angle at the end, ring at the start, ring where the turn ends
// b: ring at the end, share of the rim, bend (2 is an arc), half the width in pixels (below 0: dashed)
vec3 path(float k) {
  if (b.z > 1.5) return vec3(mix(a.x, a.y, k), a.z, k);
  const float K = .68;
  float q = clamp(k / K, 0., 1.), l1 = mix(q * q * (3. - 2. * q), q, .25), l2 = sin(q * 1.5708), r = mix(q, 1. - cos(q * 1.5708), b.z), way = mix(l1, l2, b.z);
  return vec3(mix(a.x, a.y, way), k > K ? mix(a.w, b.x, (k - K) / (1. - K)) : mix(a.z, a.w, r), way);
}
// Seen from above, a line goes around along the circle. The more the view leans, the more it takes the direct way through the inside of the tree, like a branch.
vec3 place(vec3 p) {
  vec3 ring = circle(p.y); vec2 q = ground(p.x, ring);
  if (grown > 0. && b.z < 1.5) q = mix(q, mix(ground(a.x, ring), ground(a.y, ring), p.z), grown * mix(.5, 1., smoothstep(1.6, 2.8, abs(a.y - a.x) * squeeze)));
  return raise(q, p.y);
}
vec2 spot(float k) { return place(path(k)).xy; }
void main() {
  float k = float(gl_VertexID >> 1) / parts, side = float(gl_VertexID & 1) * 2. - 1.;
  vec3 p = path(k), here = place(p); vec2 d = spot(min(1., k + .02)) - spot(max(0., k - .02));
  if (dot(d, d) < 1e-4 && b.z < 1.5) d = spot(min(k, .68)) - spot(min(k, .68) - .04);     // nothing comes after the turn: keep its direction, or the line gets a barb
  if (dot(d, d) < 1e-4) d = spot(1.) - spot(0.);                                          // it has no turn
  float w = abs(b.w) * clamp(1. / here.z, .75, 1.7), light = clear(p.x, p.y, here.z, dusk);
  d = dot(d, d) > 1e-8 ? normalize(d) : frame.xy;
  float seen = b.z > 1.5 || b.y <= 0. ? 1. : smoothstep(fade.x, fade.y, b.y * rim);
  dash = -1.;
  if (b.w < 0.) dash = k * (length(spot(.34) - spot(0.)) + length(spot(.68) - spot(.34)) + length(spot(1.) - spot(.68)));
  c0 = ca; c1 = cb; c0.a *= seen * light; c1.a *= seen * light; m = vec4(side * w, p.y, k, w);
  gl_Position = clip(vec3(here.xy + vec2(-d.y, d.x) * side * w, here.z));
}`, `in vec4 c0, c1, m; in float dash; out vec4 o; uniform float now, dpr, depth;
void main() {
  if (m.y > now) discard;
  vec4 c = mix(c0, c1, m.z); float x = abs(m.x), w = .42 + m.w * .055;
  float core = 1. - smoothstep(w - .5 / dpr, w + .7 / dpr, x), glow = pow(max(0., 1. - x / m.w), 3.), head = now < 1. ? exp(-(now - m.y) * depth / 9.) : 0.;
  float gap = dash < 0. ? 1. : smoothstep(3.2, 4.2, abs(mod(dash, 11.) - 5.5) + 1.2);
  o = vec4((c.rgb * glow * (.26 + head) + mix(c.rgb, vec3(1.), .32 + .4 * head) * core * (.8 + head * .5)) * c.a * gap, 1.);
}`];

// The soft fill of a group whose members are too thin to draw one by one.
const FAN_STEPS = 14;
const FAN = [IN + MAP + `out vec4 c; out vec3 m; out vec2 edge; flat out vec2 tips; flat out float last;
// a: angle and ring of the split, first and last angle | b: mean share of the rim, ring of the end, number of the first organism, how many
void main() {
  float k = float(gl_VertexID >> 1) / ${(FAN_STEPS - 1).toFixed(1)}, s = float(gl_VertexID & 1); k = k * k * .6 + k * .4;
  float g = mix(a.y, b.y, k), q = sin(clamp(k / .3, 0., 1.) * 1.5708), angle = mix(a.x, mix(a.z, a.w, s), q);
  float r = max(1., cam.x + cam.y * (g - cam.z)), half_ = (a.w - a.z) * q * squeeze * r * .5, pad = .8 / dpr;
  angle += (s * 2. - 1.) * pad / (r * squeeze); edge = vec2((s * 2. - 1.) * (half_ + pad), half_);
  vec3 place = at(angle, g);
  c = ca; c.a *= (b.x > 0. ? 1. - smoothstep(fade.x, fade.y, b.x * rim) : 1.) * clear(angle, g, place.z, dusk);
  m = vec3(s * max(q, 1e-3), g, max(q, 1e-3)); tips = b.zw; last = b.y; gl_Position = clip(place);
}`, `in vec4 c; in vec3 m; in vec2 edge; flat in vec2 tips; flat in float last; out vec4 o; uniform float now, tipWidth, dpr, depth;
float h(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
float noise(float x, float e) { float i = floor(x), f = x - i; f = f * f * (3. - 2. * f); return mix(h(i + e), h(i + 1. + e), f); }
void main() {
  if (m.y > now) discard;
  float q = tips.x + clamp(m.x / m.z, 0., 1.) * tips.y, cover = clamp((edge.y - abs(edge.x)) * dpr + .5, 0., 1.) * min(1., edge.y * 2. * dpr + .15);
  float level = max(0., log2(max(3. / tipWidth, 1.))), e = exp2(floor(level)), streak = mix(noise(q / e, e), noise(q / (e * 2.), e * 2.), fract(level));
  float a = c.a * (.10 + .20 * m.y * m.y) * (.35 + 1.1 * streak) * smoothstep(0., .25, m.z + .05);
  if (last > .9999) a += c.a * .35 * exp(-(1. - m.y) * 70.) * (.4 + .8 * streak);      // alive today: bright at the rim
  else a *= smoothstep(0., 1., (last - m.y) * depth / 24. + .15);                      // extinct: fades out where the last one ends
  o = vec4(c.rgb * a * cover, 1.);
}`];

const DOT = [`layout(location = 0) in vec4 a; layout(location = 1) in vec4 ca; ${MAP} out vec4 c; flat out float hollow;
void main() {
  vec3 place = at(a.x, a.y); bool lit = a.w > 1.5; c = ca; c.a *= a.y > now ? 0. : clear(a.x, a.y, place.z, lit ? 0. : dusk);
  hollow = lit ? a.w - 2. : a.w; gl_PointSize = a.z * dpr * clamp(1. / place.z, .75, 1.7); gl_Position = clip(place);
}`,
`in vec4 c; flat in float hollow; out vec4 o;
void main() {
  float d = length(gl_PointCoord - .5) * 2., a = hollow > .5 ? smoothstep(.72, .6, d) * smoothstep(.34, .48, d) * .7 : smoothstep(.6, .48, d) + pow(max(0., 1. - d), 2.) * .35;
  o = vec4(mix(c.rgb, vec3(1.), hollow > .5 ? .15 : .35) * a * c.a, 1.);
}`];

/** Returns null if the browser cannot do it. */
export function makePainter(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
  if (!gl) return null;
  const deep = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');

  function program([vertex, fragment]) {
    const p = gl.createProgram(), uniforms = {};
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, `#version 300 es\nprecision highp float;\nprecision highp int;\n${source}`);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(p, shader);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const { name, type } = gl.getActiveUniform(p, i), place = gl.getUniformLocation(p, name);
      const set = { [gl.FLOAT]: 'uniform1f', [gl.FLOAT_VEC2]: 'uniform2fv', [gl.FLOAT_VEC3]: 'uniform3fv', [gl.FLOAT_VEC4]: 'uniform4fv', [gl.SAMPLER_2D]: 'uniform1i' }[type];
      uniforms[name] = value => gl[set](place, value);
    }
    return { use(values) {
      gl.useProgram(p);
      for (const name in uniforms) if (name in values) uniforms[name](values[name]);
    } };
  }

  const sky = program([SCREEN, SKY]), copy = program([SCREEN, COPY]), star = program(STAR), ribbon = program(RIBBON), fan = program(FAN), dot = program(DOT);

  // Buffers that are filled anew each time the branches to draw are chosen.
  function layer(shape, stride, perInstance) {
    const array = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let at = 0;
    for (const [i, [size, type]] of shape.entries()) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, type, type === gl.UNSIGNED_BYTE, stride, at);
      if (perInstance) gl.vertexAttribDivisor(i, 1);
      at += type === gl.UNSIGNED_BYTE ? size : size * 4;
    }
    return { array, buffer, count: 0 };
  }
  const four = [4, gl.FLOAT], color = [4, gl.UNSIGNED_BYTE], line = () => layer([four, four, color, color], 40, true);
  const layers = { fan: line(), ring: line(), line: line(), lit: line(), dot: layer([four, color], 20, false) };

  const STARS = 900, stars = layer([four, [3, gl.FLOAT]], 28, false);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  gl.bindBuffer(gl.ARRAY_BUFFER, stars.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(Array.from({ length: STARS }, () => {
    const big = random(), size = big > .985 ? 5.4 : big > .9 ? 3.3 : 1.7 + random() * .7;
    return [random() * 2 - 1, random() * 2 - 1, 0, size, random(), random(), random() > .75 ? 1 : 0];
  }).flat()), gl.STATIC_DRAW);
  const empty = gl.createVertexArray(), texture = gl.createTexture(), small = gl.createFramebuffer();
  let width = 1, height = 1, dpr = 1, w = 1, h = 1, skyAge = 99;

  return {
    gl, program,
    /** Size of the page in its own pixels, and how many screen pixels each has. */
    resize(a, b, sharp) {
      [width, height, dpr, skyAge] = [a, b, sharp, 99];
      canvas.width = Math.max(2, Math.round(a * sharp));
      canvas.height = Math.max(2, Math.round(b * sharp));
      w = Math.max(64, Math.round(a / 4.5));                       // the sky is soft, so a small picture of it will do
      h = Math.max(48, Math.round(b / 4.5));
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, gl.LINEAR);
      for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, small);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },

    fill(name, bytes, count, stride) {
      layers[name].count = count;
      if (!count) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, layers[name].buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bytes, 0, count * stride), gl.DYNAMIC_DRAW);
    },

    /** camera: see camera.js. shift: how far it turned since the branches were chosen. now: ring of the time shown, 2 is today. veil: how much of the tree
     *  is visible. night: how bright the sky is behind it. after: draws something else over the same sky, for example the map of the viruses. */
    draw({ camera, shift, now, grown, fade, colors, drift, time, heat, veil = 1, night = 1, after = null }) {
      const { lean, sin, cos, bend, height: high, whole } = camera.sight, turned = camera.tilt * whole;
      gl.disable(gl.BLEND);
      gl.bindVertexArray(empty);
      if (++skyAge >= 2) {
        skyAge = 0;
        gl.bindFramebuffer(gl.FRAMEBUFFER, small);
        gl.viewport(0, 0, w, h);
        sky.use({ dark: colors[0], cloud: colors[1], light: colors[2], off: drift, facing: [sin, cos, Math.sin(turned), Math.cos(turned)], wide: width / height, time, heat });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      copy.use({ t: 0, night });
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      star.use({ off: [drift[0] * 1.6 + turned * sin, -drift[1] * 1.6 - lean], time, px: dpr * .8 });
      gl.bindVertexArray(stars.array);
      gl.drawArrays(gl.POINTS, 0, STARS);

      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR);                 // crowded places glow without burning out
      const heading = camera.heading(camera.angle, camera.ring), x = Math.sin(heading), y = Math.cos(heading);
      const map = { cam: [camera.radius(camera.ring), camera.depth, camera.ring, camera.swirl], wound: camera.twist(camera.ring), frame: [x, -y, y, x], screen: [width, height], fade, squeeze: camera.squeeze,
        shift, rim: camera.rim, depth: camera.depth, now, dpr, tipWidth: camera.tipWidth, lean: [sin, cos, bend, high], pivot: camera.pivot, dusk: camera.dusk, veil };
      if (veil > .003) {
        if (layers.fan.count) {
          fan.use(map);
          gl.bindVertexArray(layers.fan.array);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, FAN_STEPS * 2, layers.fan.count);
        }
        for (const name of ['ring', 'line', 'lit']) {
          const { array, count } = layers[name];
          if (!count) continue;
          const steps = count < 700 ? 72 : count < 2500 ? 40 : 24;
          ribbon.use({ ...map, parts: steps - 1, grown, ...(name !== 'line' && { dusk: 0 }), ...(name === 'ring' && { shift: 0, now: 2 }) });
          gl.bindVertexArray(array);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, steps * 2, count);
        }
        if (layers.dot.count) {
          dot.use(map);
          gl.bindVertexArray(layers.dot.array);
          gl.drawArrays(gl.POINTS, 0, layers.dot.count);
        }
      }
      gl.bindVertexArray(null);
      after?.(dpr);
    },
  };
}
