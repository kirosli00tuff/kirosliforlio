// robot-gl.js: draws the robot with WebGL2. No library.
// Light comes from many directions at once. Each has a small shadow map, and all of them together give the soft
// shadows of the pre-rendered frames. The maps belong to the robot, not to the view, so turning needs no new ones.
// A frame has two passes: the first keeps only which surface each pixel shows, the second lights every pixel once.
// When nothing moves, new directions replace old ones for about a second and the pictures are averaged.
// Parts move in groups: robot-motion.js gives one matrix for each. Clear walls are drawn last, over the lit picture.
import { cameraOf, homeView, HOME_TARGET } from './robot-view.js';

const REFINE = 48;         // pictures averaged once the view rests
const MAPS = { large: 6, small: 3 }; // shadow maps redrawn in each frame: a phone draws fewer triangles
const SAME_SHARE = 0.03;   // maps of a build this close are good enough for the first picture
const LOWEST = -0.4;       // the directions reach a little below the horizon: light from the floor
const GOLDEN = 2.399963;
const LAMPS = [[5, -6, 10], [8, 6, 5], [-7, -3, 8]]; // key, fill, back; they turn with the view, as in the frames
const LINK_STEP = 8;       // see robot-model.js
const GHOST = 0.13;        // what is left of the near side when it has faded
const EXTRA_LOOKS = 24;    // room for the looks of the field and of a marked part
const REACH = 0.9;         // blocks in front of the robot and behind it throw shadows too
const FLOOR = -0.345, FIELD_FLOOR = -0.2565; // alone the robot stands on the floor of the frames, a little lower
const MARK = [0.05, 0.24, 0.86, 0.5, 0, 0, 0.45, 0]; // the blue of the page, with a little light of its own
const UNMOVED = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const HEAD = '#version 300 es\nprecision highp float; precision highp int;\n';

const FLIGHT = (links) => `
uniform highp sampler2D uFlights; uniform float uShare, uFly; uniform vec3 uLow, uSize; uniform vec4 uLinks[${links * 3}]; uniform bool uIsField;
layout(location=0) in vec3 aPlace; layout(location=1) in uint aId; layout(location=2) in vec4 aNormal;
// Where the part is at this point of the build; w is how far it has come, 0 to 1
vec4 fly(out vec3 normal) {
  vec4 f = uIsField ? vec4(0., 0., 0., -.5) : texelFetch(uFlights, ivec2(int(aId & 511u), 0), 0);
  float link = floor((f.w + 1.) / ${LINK_STEP}.);
  float u = clamp((uShare - f.w + link * ${LINK_STEP}.) / uFly, 0., 1.), rest = 1. - u;
  int k = int(link) * 3; vec4 a = uLinks[k], b = uLinks[k + 1], c = uLinks[k + 2], p = vec4(uLow + aPlace * uSize, 1.);
  normal = vec3(dot(a.xyz, aNormal.xyz), dot(b.xyz, aNormal.xyz), dot(c.xyz, aNormal.xyz));
  return vec4(vec3(dot(a, p), dot(b, p), dot(c, p)) + f.xyz * rest * rest * rest, u);
}`;

const MAP_VERTEX = (links) => `${HEAD}${FLIGHT(links)}
uniform vec3 uU, uV, uD, uMid;
void main() { vec3 n; vec4 p = fly(n); vec3 q = p.xyz - uMid;
  gl_Position = p.w < .2 ? vec4(2., 2., 2., 1.) : vec4(dot(q, uU) * 2., dot(q, uV) * 2., -dot(q, uD) * 2., 1.); }`;
const MAP_FRAGMENT = `${HEAD}void main() {}`;

const PART_VERTEX = (links) => `${HEAD}${FLIGHT(links)}
uniform mat4 uCamera; uniform int uLookFrom; uniform ivec2 uMark; out vec3 vNormal, vPlace; out float vIn; flat out uint vLook;
void main() { vec4 p = fly(vNormal); vPlace = p.xyz; vIn = p.w; vLook = uint(int(aId >> 9u) + uLookFrom);
  if (!uIsField && int(aId & 511u) == uMark.x) vLook = uint(uMark.y);
  gl_Position = p.w <= .02 ? vec4(2., 2., 2., 1.) : uCamera * vec4(p.xyz, 1.); }`;
// One number for each pixel: the look in 8 bits, the normal folded onto a square in 24
const PART_FRAGMENT = `${HEAD}
in vec3 vNormal; in float vIn; flat in uint vLook; out uint surface; uniform float uTurn, uSeen;
void main() {
  float grain = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))) + uTurn);
  if (min(vIn / .45, uSeen) < grain) discard; // parts fade in, and the near side fades out
  vec3 n = gl_FrontFacing ? vNormal : -vNormal; n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 o = n.z >= 0. ? n.xy : (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.);
  uvec2 q = uvec2(clamp(o * .5 + .5, 0., 1.) * 4095.);
  surface = (vLook + 1u) | (q.x << 8u) | (q.y << 20u);
}`;

// Clear walls and what is left of the near side, over the finished picture
const GLASS_FRAGMENT = `${HEAD}
in vec3 vNormal, vPlace; out vec4 color; uniform vec3 uEye; uniform float uGhost;
void main() {
  float edge = 1. - abs(dot(normalize(vNormal), normalize(uEye - vPlace)));
  color = uGhost > 0. ? vec4(.42, .47, .55, uGhost * (.5 + 1.6 * edge * edge)) : vec4(mix(vec3(.62, .7, .79), vec3(.36, .45, .57), edge), .09 + .5 * edge * edge * edge);
}`;

// Flat on the field: soft shadows, and the driven way
const FLAT_VERTEX = `${HEAD}
layout(location=0) in vec2 aAt; layout(location=1) in vec3 aOn; uniform mat4 uCamera; uniform vec4 uHere[3]; uniform float uLevel; out vec3 vOn;
void main() { vOn = aOn; vec4 p = vec4(aAt * .254, 0., 1.);
  gl_Position = uCamera * vec4(dot(uHere[0], p), dot(uHere[1], p), uLevel, 1.); }`;
const FLAT_FRAGMENT = `${HEAD}
in vec3 vOn; out vec4 color;
void main() {
  float r = max(0., 1. - dot(vOn.xy, vOn.xy)), side = abs(vOn.x);
  color = vOn.z < 0. ? vec4(.157, .188, .243, -vOn.z * r * r) : vec4(.055, .37, .85, .85 * (1. - smoothstep(1. - 1.5 * fwidth(side), 1., side)));
}`;

const SCREEN_VERTEX = `${HEAD}out vec2 vAt;
void main() { vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; vAt = c; gl_Position = vec4(c * 2. - 1., 0., 1.); }`;
const LIGHT_FRAGMENT = (count) => `${HEAD}
#define N ${count}
uniform highp usampler2D uSurface; uniform highp sampler2D uDepth, uFlights;
uniform highp sampler2DArrayShadow uMaps; uniform highp sampler2DArray uWraps;
uniform vec3 uU[N], uV[N], uD[N], uMid, uEye, uLamp[3], uRays[3], uGround; uniform vec4 uWrap[6];
uniform vec4 uLight, uToField[2]; uniform vec2 uToDepth; uniform float uPixels, uFloor, uTurn, uLevel; uniform int uHalf; uniform bool uIsField;
out vec4 color;
const vec3 SKY = vec3(.67, .691, .72);
const vec3 POWER = vec3(44.6, 8.75, 23.9); // the lamps' light on a surface at distance 1
const vec3 GLOW = vec3(2.86, .76, 3.);     // the same lamps, seen in a mirror
vec3 toScreen(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float near(float c) { c += .22; return c < .44 ? max(c, 0.) * max(c, 0.) / .88 : c - .22; } // a wide lamp sets slowly
// Tiles, white lines and park zones, in inches from the middle. soft: the width of a pixel there
vec3 fieldAt(vec2 f, float soft) {
  vec2 seam = abs(fract(f / 23.4 + .5) - .5) * 23.4, g = abs(f);
  vec3 c = mix(vec3(.775, .803, .84), vec3(.69, .722, .768), clamp((.16 - min(seam.x, seam.y)) / soft + .5, 0., 1.) * min(1., .32 / soft));
  c = mix(c, vec3(.97), clamp((.32 - abs(g.x - .75)) / soft + .5, 0., 1.) * min(1., .64 / soft));
  return g.x > 53.3 && g.y < 9.3 ? mix(c, f.x > 0. ? vec3(.07, .33, .7) : vec3(.8, .12, .15), .16) : c;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 clip = gl_FragCoord.xy / uPixels * 2. - 1.;
  vec3 ray = clip.x * uRays[0] + clip.y * uRays[1] + uRays[2], p, n = vec3(0., 0., 1.);
  uint surface = texelFetch(uSurface, at, 0).r;
  bool isFloor = surface == 0u;
  float edge = 1., far; vec3 ground = uGround;
  if (isFloor) {
    far = (uLevel - uEye.z) / min(ray.z, -1e-4); p = uEye + ray * far;
    if (uIsField) {
      vec2 f = vec2(dot(uToField[0].xyz, vec3(p.xy, 1.)), dot(uToField[1].xyz, vec3(p.xy, 1.)));
      if (ray.z >= 0. || max(abs(f.x), abs(f.y)) > 70.6) { color = vec4(uGround, 1.); return; }
      ground = fieldAt(f, far * 2. * length(uRays[0]) / uPixels / .254 / max(.3, -normalize(ray).z));
    } else {
    edge = clamp((3.2 - length(p.xy - uMid.xy)) / 2.1, 0., 1.); edge *= edge * (3. - 2. * edge) * uFloor;
    if (ray.z >= 0. || edge <= 0.) { color = vec4(uGround, 1.); return; }
    }
  } else {
    far = uToDepth.y / (texelFetch(uDepth, at, 0).r * 2. - 1. + uToDepth.x); p = uEye + ray * far;
    vec2 o = vec2(float((surface >> 8u) & 4095u), float(surface >> 20u)) / 4095. * 2. - 1.;
    n = vec3(o, 1. - abs(o.x) - abs(o.y));
    if (n.z < 0.) n.xy = (1. - abs(n.yx)) * vec2(n.x >= 0. ? 1. : -1., n.y >= 0. ? 1. : -1.);
    n = normalize(n);
  }
  vec3 v = -normalize(ray), r = reflect(-v, n);
  // Lamps and shadow maps belong to the robot. Further away on the field the light is as near it, without shadows
  float gone = length(p.xy - uMid.xy), alone = uIsField ? smoothstep(3.4, 4.8, gone) : 0.;
  vec3 l = uIsField ? vec3(uMid.xy + (p.xy - uMid.xy) * min(1., 2.6 / gone), p.z) : p;
  vec3 a = uLamp[0] - l, b = uLamp[1] - l, c = uLamp[2] - l, off = vec3(dot(a, a), dot(b, b), dot(c, c));
  a = normalize(a); b = normalize(b); c = normalize(c);

  // How much of the sky, of the floor, of each lamp and of the mirror image this point can see
  vec3 q = p + n * .016 - uMid, lampSeen = vec3(0.), lampAll = vec3(1e-4);
  vec2 sky = vec2(0., 1e-4), low = sky, shine = sky;
  float grain = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584))) + uTurn), blur = isFloor ? .02 : .0025;
  if (alone == 1.) { sky = low = shine = vec2(1.); lampSeen = lampAll = vec3(1.); }
  else for (int i = 0; i < N; i++) {
    vec3 e = normalize(uD[i]); float facing = dot(n, e);
    if (facing <= 0. || (i & 1) == uHalf) continue;
    float turn = 6.283 * fract(grain + float(i) * .618);
    float open = texture(uMaps, vec4(dot(q, uU[i]) + .5 + cos(turn) * blur, dot(q, uV[i]) + .5 + sin(turn) * blur, float(i), .5 - dot(q, uD[i]) - .0012));
    if (uIsField) { vec2 out2 = abs(vec2(dot(q, uU[i]), dot(q, uV[i]))); open = max(out2.x, out2.y) > .495 ? 1. : mix(open, 1., alone); }
    if (e.z > 0.) {
      sky += facing * vec2(open, 1.);
      vec3 w = facing * exp(14. * (vec3(dot(e, a), dot(e, b), dot(e, c)) - 1.)); lampSeen += w * open; lampAll += w;
    } else {
      float lit = smoothstep(.2, 4.2, length(p.xy + e.xy * (p.z + .345) / max(-e.z, .05) - uMid.xy)); // dark under the robot
      low += facing * vec2(open * lit, 1.);
    }
    shine += pow(max(dot(r, e), 0.), 5.) * vec2(open, 1.);
  }
  float skySeen = sky.x / sky.y; lampSeen /= lampAll;
  vec3 lamps = POWER / off * vec3(near(dot(n, a)), near(dot(n, b)), near(dot(n, c)));
  if (isFloor) {
    float lit = (.6 * skySeen + dot(lamps, lampSeen)) / (.6 + dot(lamps, vec3(1.)));
    color = vec4(mix(ground, vec3(.157, .188, .243), (1. - lit) * .72 * edge), 1.); return;
  }
  int look = (int(surface & 255u) - 1) * 2;
  vec4 paintRough = texelFetch(uFlights, ivec2(look, 1), 0); vec3 metalWrap = texelFetch(uFlights, ivec2(look + 1, 1), 0).xyz;
  vec3 paint = paintRough.rgb; float metal = metalWrap.x, up = .5 + .5 * n.z;
  if (metalWrap.y > 0.) { // a can: around it and along it
    int k = int(metalWrap.y) - 1; vec3 along = uWrap[k * 3].xyz, y = uWrap[k * 3 + 1].xyz, z = uWrap[k * 3 + 2].xyz;
    vec3 d = p - vec3(uWrap[k * 3].w, uWrap[k * 3 + 1].w, uWrap[k * 3 + 2].w);
    float texels = 366. * far * 2. * length(uRays[0]) / uPixels / max(.25, dot(n, v));
    paint = textureLod(uWraps, vec3(atan(dot(d, z), dot(d, y)) / 6.28318 + .5, .5 - dot(d, along) / 1.397, k), log2(max(texels, 1.))).rgb;
  }
  vec3 bounce = .55 * mix(paint, vec3(.3), .35); // light that parts throw on each other
  vec3 matte = paint * (SKY * skySeen / (1. - bounce * (1. - skySeen)) * up + (vec3(.62, .64, .67) * low.x / low.y + .05) * (1. - up) + dot(lamps, lampSeen) + .06 * paint);
  vec3 f = mix(vec3(.04), paint, metal);
  f += (max(vec3(1. - paintRough.a), f) - f) * pow(1. - clamp(dot(n, v), 0., 1.), 5.) * .7;
  vec3 mirror = mix(vec3(.55), SKY, smoothstep(-.35, .35, r.z)) + dot(GLOW * exp(11. * (vec3(dot(r, a), dot(r, b), dot(r, c)) - 1.)), vec3(.5));
  vec3 spot = uLight.xyz - p; float reach = dot(spot, spot); // the small lamp of the colour sensor
  matte += paint * (uLight.w * max(dot(n, spot), 0.) / sqrt(reach) / (reach + .02) + metalWrap.z);
  color = vec4(toScreen(matte * (1. - metal) + f * mirror * mix(shine.x / shine.y, 1., .12)), 1.);
}`;
const COPY_FRAGMENT = `${HEAD}uniform sampler2D uPicture; uniform float uPart; in vec2 vAt; out vec4 color;
void main() { vec2 size = vec2(textureSize(uPicture, 0)); color = vec4(texture(uPicture, min(vAt * uPart, uPart - .5 / size)).rgb, 1.); }`;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const times = (a, s) => a.map((x) => x * s);

async function createPasses(gl, sources) {
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const programs = sources.map((pair) => {
    const program = gl.createProgram();
    pair.forEach((source, i) => {
      const shader = gl.createShader(i ? gl.FRAGMENT_SHADER : gl.VERTEX_SHADER);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.linkProgram(program);
    return program;
  });
  // They compile side by side. Asking for a result would stop the page until it is there, so ask only when it is.
  const isBusy = (program) => parallel && !gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR);
  while (programs.some(isBusy)) await new Promise((resolve) => { setTimeout(resolve, 15); });
  return programs.map((program) => {
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`shader: ${gl.getProgramInfoLog(program)} ${(gl.getAttachedShaders(program) ?? []).map((shader) => gl.getShaderInfoLog(shader)).join(' ')}`);
    }
    const at = {};
    for (let i = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i -= 1) {
      const name = gl.getActiveUniform(program, i).name.replace('[0]', '');
      at[name] = gl.getUniformLocation(program, name);
    }
    return { program, at };
  });
}

/** Starts WebGL2 on `canvas` with the unpacked model. Throws when the browser cannot do it.
    `ground` is the colour around the robot, red, green and blue from 0 to 1. */
export async function createRenderer(canvas, model, { ground, isSmall }) {
  const { links } = model; // how many groups of parts can move by themselves
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error('no WebGL2');
  const count = isSmall ? 32 : 48;
  const mapSize = isSmall ? 512 : 640;
  const mapsAtOnce = isSmall ? MAPS.small : MAPS.large;
  const canAverage = Boolean(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const [mapPass, partPass, glassPass, lightPass, copyPass] = await createPasses(gl, [
    [MAP_VERTEX(links), MAP_FRAGMENT], [PART_VERTEX(links), PART_FRAGMENT], [PART_VERTEX(links), GLASS_FRAGMENT], [SCREEN_VERTEX, LIGHT_FRAGMENT(count)], [SCREEN_VERTEX, COPY_FRAGMENT],
  ]);

  // All corners of a triangle carry the same part, so take the one that the graphics card has at hand
  const corner = gl.getExtension('WEBGL_provoking_vertex');
  corner?.provokingVertexWEBGL(corner.FIRST_VERTEX_CONVENTION_WEBGL);

  const meshOf = ({ vertices, index }) => {
    const mesh = gl.createVertexArray();
    gl.bindVertexArray(mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.UNSIGNED_SHORT, true, 12, 0);
    gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, 12, 6);
    gl.vertexAttribPointer(2, 4, gl.INT_2_10_10_10_REV, true, 12, 8);
    [0, 1, 2].forEach((slot) => gl.enableVertexAttribArray(slot));
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, index, gl.STATIC_DRAW);
    return mesh;
  };
  const mesh = meshOf(model);
  const corners = model.index.byteLength / 4;
  const farFrom = model.starts[model.clear]; // the clear parts come first,
  const nearFrom = model.starts[model.near]; // those of the near side last
  const screen = gl.createVertexArray();

  // Texture units: 0 flights and looks, 1 shadow maps, 2 can wraps, 3 surface, 4 depth, 5 picture, 6 average
  const texture = (unit, target, filter) => {
    const made = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(target, made);
    gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(target, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(target, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return made;
  };
  texture(0, gl.TEXTURE_2D, gl.NEAREST);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, model.flights.length / 4 + EXTRA_LOOKS, 2);
  const lookFrom = model.looks.length / 8 + 1; // after those of the robot: the marked part, then the field
  [model.flights, new Float32Array([...model.looks, ...MARK])].forEach((row, y) => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, row.length / 4, 1, gl.RGBA, gl.FLOAT, row));
  const maps = texture(1, gl.TEXTURE_2D_ARRAY, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.DEPTH_COMPONENT16, mapSize, mapSize, count);
  const [{ width }] = model.wraps.map((wrap) => wrap.bitmap);
  texture(2, gl.TEXTURE_2D_ARRAY, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(width) + 1, gl.SRGB8_ALPHA8, width, width, model.wraps.length);
  model.wraps.forEach(({ bitmap }, layer) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, width, width, 1, gl.RGBA, gl.UNSIGNED_BYTE, bitmap));
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  const [mapTarget, partTarget, lightTarget, glassTarget, sumTarget] = Array.from({ length: 5 }, () => gl.createFramebuffer());

  const middle = model.low.map((low, i) => (low + model.high[i]) / 2);
  const half = model.low.map((low, i) => (model.high[i] - low) / 2 + 0.05);
  const size = model.high.map((high, i) => high - model.low[i]);
  const [allU, allV, allD] = Array.from({ length: 3 }, () => new Float32Array(count * 3));
  const atRest = { links: new Float32Array(Array.from({ length: links }, () => UNMOVED).flat()), things: [], fade: 0, mark: null, light: [0, 0, 0, 0] };
  let field = null, pose = atRest;
  let flat = null, path = null; // for the field: program and buffers, and the way in one of them
  let slot = 0, round = 0, stale = count, averaged = 0, lastView = '', lastShare = -1;
  let side = 0, pictures = [], trials = 0, cost = 0, fence = null;

  /** What the things of the field are: the blocks, the goals and the loader, each with its own place. */
  const drawThings = ({ at }, isClear, isWanted = () => true) => {
    if (!field || pose.things.length === 0) return;
    gl.bindVertexArray(field.mesh);
    gl.uniform1i(at.uIsField, 1);
    gl.uniform3fv(at.uLow, field.low);
    gl.uniform3fv(at.uSize, field.size);
    gl.uniform1i(at.uLookFrom, lookFrom);
    for (const { part, matrix } of pose.things) {
      const index = field.names.indexOf(part);
      if (index < 0 || part.endsWith('Clear') !== isClear || !isWanted(matrix)) continue;
      gl.uniform4fv(at.uLinks, matrix, 0, 12);
      gl.drawElements(gl.TRIANGLES, field.starts[index + 1] - field.starts[index], gl.UNSIGNED_INT, field.starts[index] * 4);
    }
    gl.bindVertexArray(mesh);
    gl.uniform1i(at.uIsField, 0);
    gl.uniform3fv(at.uLow, model.low);
    gl.uniform3fv(at.uSize, size);
    gl.uniform4fv(at.uLinks, UNMOVED);
  };
  const drawClear = () => { // the first of them belong to the near side and go when it has faded
    const from = pose.fade > 0.5 ? model.starts[model.clearNear] : 0;
    gl.drawElements(gl.TRIANGLES, farFrom - from, gl.UNSIGNED_INT, from * 4);
  };
  const drawFar = () => gl.drawElements(gl.TRIANGLES, nearFrom - farFrom, gl.UNSIGNED_INT, farFrom * 4);
  const drawNear = () => gl.drawElements(gl.TRIANGLES, corners - nearFrom, gl.UNSIGNED_INT, nearFrom * 4);

  const startGeometry = ({ program, at }, target, pixels, share) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, pixels, pixels);
    gl.useProgram(program);
    gl.bindVertexArray(mesh);
    gl.enable(gl.DEPTH_TEST);
    gl.uniform1f(at.uShare, share);
    gl.uniform1f(at.uFly, model.fly);
    gl.uniform3fv(at.uLow, model.low);
    gl.uniform3fv(at.uSize, size);
    gl.uniform1i(at.uIsField, 0);
    gl.uniform4fv(at.uLinks, pose.links);
  };

  /** Points the next shadow map in a new direction and draws it. */
  const drawMap = () => {
    // An even spiral over the sphere from straight up to just below the horizon; every round it shifts a little
    const step = (slot * 19) % count;
    const z = 1 - (1 - LOWEST) * ((step + ((round * 0.618 + 0.5) % 1)) / count);
    const flat = Math.sqrt(1 - z * z), angle = step * GOLDEN + round * 1.1;
    const d = [flat * Math.cos(angle), flat * Math.sin(angle), z];
    const u = [-Math.sin(angle), Math.cos(angle), 0];
    const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, maps, 0, slot);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    [[u, allU, 'uU'], [v, allV, 'uV'], [d, allD, 'uD']].forEach(([axis, all, name]) => {
      const [x, y, z2] = half;
      const fitted = times(axis, 0.5 / dot(axis.map(Math.abs), [x, pose === atRest ? y : y + REACH, z2])); // the robot just fills the map
      all.set(fitted, slot * 3);
      gl.uniform3fv(mapPass.at[name], fitted);
    });
    drawFar();
    if (pose.fade < 0.5) drawNear();
    drawThings(mapPass, false, (matrix) => [0, 1].every((i) => Math.abs(matrix[i * 4 + 3] - middle[i]) < half[i] + REACH));
    slot = (slot + 1) % count;
    if (slot === 0) round += 1;
  };

  const drawMaps = (amount, share) => {
    startGeometry(mapPass, mapTarget, mapSize, share);
    gl.uniform3fv(mapPass.at.uMid, middle);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(1.5, 2);
    for (let i = 0; i < amount; i += 1) drawMap();
    gl.disable(gl.POLYGON_OFFSET_FILL);
    stale = Math.max(0, stale - amount);
  };

  const drawScreen = ({ program }, target, pixels) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, pixels, pixels);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(screen);
    gl.useProgram(program);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  const wrapRows = (share) => model.wraps.flatMap(({ part, M }) => {
    const [x, y, z, packed] = model.flights.subarray(part * 4, part * 4 + 4);
    const start = packed - LINK_STEP * Math.floor((packed + 1) / LINK_STEP);
    const rest = (1 - Math.min(1, Math.max(0, (share - start) / model.fly))) ** 3;
    const place = [M[3] + x * rest, M[7] + y * rest, M[11] + z * rest];
    return [0, 1, 2].flatMap((axis) => [M[axis], M[4 + axis], M[8 + axis], place[axis]]);
  });

  const startPart = (at) => {
    gl.uniform4fv(at.uLinks, pose.links);
    gl.uniform2i(at.uMark, model.marks?.[pose.mark] ?? -1, lookFrom - 1);
    gl.uniform1i(at.uLookFrom, 0);
  };

  const drawFlat = (matrix, pixels) => {
    const { stains, path: way, share } = pose.field, { at } = flat;
    gl.bindFramebuffer(gl.FRAMEBUFFER, glassTarget);
    gl.viewport(0, 0, pixels, pixels);
    gl.useProgram(flat.program);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniformMatrix4fv(at.uCamera, false, matrix);
    gl.uniform4fv(at.uHere, pose.field.matrix);
    gl.uniform1f(at.uLevel, FIELD_FLOOR);
    const draw = ({ mesh: own, buffer }, data, count) => {
      gl.bindVertexArray(own);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    };
    draw(flat.meshes[0], stains, stains.length / 5);
    draw(flat.meshes[1], path === way ? null : way, 6 * Math.round((share * way.length) / 30));
    path = way;
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  };

  const drawGlass = (matrix, eye, pixels, share) => {
    startGeometry(glassPass, glassTarget, pixels, share);
    const { at } = glassPass;
    gl.uniformMatrix4fv(at.uCamera, false, matrix);
    gl.uniform3fv(at.uEye, eye);
    startPart(at);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.uniform1f(at.uGhost, 0);
    drawThings(glassPass, true);
    gl.uniform4fv(at.uLinks, pose.links);
    drawClear();
    if (pose.fade > 0) { // first only how far away it is, so that one layer of it shows and not all
      gl.uniform1f(at.uGhost, GHOST * pose.fade);
      gl.depthMask(true);
      gl.colorMask(false, false, false, false);
      drawNear();
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.EQUAL);
      drawNear();
      gl.depthFunc(gl.LESS);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  };

  const drawRobot = (view, share, pixels) => {
    // Averaged pictures are each moved by part of a pixel: smooth edges
    const shift = averaged ? [0.7549, 0.5698].map((x) => (2 * (((averaged * x) % 1) - 0.5)) / pixels) : [0, 0];
    const { matrix, eye, rays, depth } = cameraOf(view, shift);
    startGeometry(partPass, partTarget, pixels, share);
    gl.clearBufferuiv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.uniformMatrix4fv(partPass.at.uCamera, false, matrix);
    const turn = (averaged * 0.618) % 1; // another pattern in each averaged picture, so together they are smooth
    gl.uniform1f(partPass.at.uTurn, turn);
    gl.uniform1f(partPass.at.uSeen, 1.1);
    gl.uniform1i(partPass.at.uLookFrom, 0);
    drawThings(partPass, false);
    startPart(partPass.at);
    drawFar();
    if (pose.fade < 1) {
      gl.uniform1f(partPass.at.uSeen, pose.fade > 0 ? 1 - pose.fade : 1.1);
      drawNear();
    }

    const { program, at } = lightPass;
    const angle = (view.az * Math.PI) / 180, c = Math.cos(angle), s = Math.sin(angle);
    gl.useProgram(program);
    gl.uniform3fv(at.uU, allU);
    gl.uniform3fv(at.uV, allV);
    gl.uniform3fv(at.uD, allD);
    gl.uniform3fv(at.uMid, middle);
    gl.uniform3fv(at.uEye, eye);
    gl.uniform3fv(at.uRays, rays);
    gl.uniform2fv(at.uToDepth, depth);
    gl.uniform3fv(at.uLamp, LAMPS.flatMap(([x, y, z]) => [HOME_TARGET[0] + c * x - s * y, HOME_TARGET[1] + s * x + c * y, z]));
    gl.uniform4fv(at.uWrap, wrapRows(share));
    gl.uniform3fv(at.uGround, ground);
    gl.uniform1f(at.uPixels, pixels);
    gl.uniform1f(at.uFloor, Math.min(1, Math.max(0, view.el / 4))); // no floor in the view from below
    gl.uniform1f(at.uTurn, turn);
    gl.uniform1i(at.uHalf, averaged ? averaged % 2 : 2); // averaged pictures take turns with half of the maps
    gl.uniform4fv(at.uLight, pose.light);
    gl.uniform1i(at.uIsField, pose.field ? 1 : 0);
    gl.uniform1f(at.uLevel, pose.field ? FIELD_FLOOR : FLOOR);
    if (pose.field) {
      const [ca, sa, , x, sb, cb, , y] = pose.field.matrix, inch = 1 / 0.254;
      gl.uniform4fv(at.uToField, [ca * inch, sb * inch, -(ca * x + sb * y) * inch, 0, sa * inch, cb * inch, -(sa * x + cb * y) * inch, 0]);
    }
    drawScreen(lightPass, lightTarget, pixels);
    if (pose.field && flat) drawFlat(matrix, pixels);
    const isClearThere = share > model.flies[0] || pose.things.some(({ part }) => part.endsWith('Clear'));
    if (pose.fade > 0 || isClearThere) drawGlass(matrix, eye, pixels, share);
  };

  gl.useProgram(lightPass.program);
  [['uFlights', 0], ['uMaps', 1], ['uWraps', 2], ['uSurface', 3], ['uDepth', 4]].forEach(([name, unit]) => gl.uniform1i(lightPass.at[name], unit));

  const show = (unit, target, part) => {
    gl.useProgram(copyPass.program);
    gl.uniform1i(copyPass.at.uPicture, unit);
    gl.uniform1f(copyPass.at.uPart, part);
    drawScreen(copyPass, target, side);
  };

  return {
    /** `pixels` is the width and height of the square canvas. */
    resize(pixels) {
      if (pixels === side) return;
      pictures.forEach((old) => gl.deleteTexture(old));
      side = pixels;
      canvas.width = side;
      canvas.height = side;
      pictures = [
        [3, gl.R32UI, gl.NEAREST, partTarget, gl.COLOR_ATTACHMENT0],
        [4, gl.DEPTH_COMPONENT24, gl.NEAREST, partTarget, gl.DEPTH_ATTACHMENT],
        [5, gl.RGBA8, gl.LINEAR, lightTarget, gl.COLOR_ATTACHMENT0],
        ...(canAverage ? [[6, gl.RGBA16F, gl.LINEAR, sumTarget, gl.COLOR_ATTACHMENT0]] : []),
      ].map(([unit, format, filter, target, slotName]) => {
        const made = texture(unit, gl.TEXTURE_2D, filter);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, side, side);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, slotName, gl.TEXTURE_2D, made, 0);
        return made;
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, glassTarget);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pictures[2], 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, pictures[1], 0);
      lastView = '';
    },

    /** Are the shadows of this build there, to show a first picture? If not, call `prepare` once a frame. */
    isReady: (share) => trials > 1 && stale === 0 && Math.abs(share - lastShare) <= SAME_SHARE,
    /** How long one full picture takes here, in ms. */
    get cost() { return cost; },
    prepare(share) {
      if (Math.abs(share - lastShare) > SAME_SHARE) [lastShare, stale] = [share, count];
      if (stale > 0) {
        drawMaps(mapsAtOnce, lastShare);
        return;
      }
      // Nobody sees these two pictures: the first is slow, because the driver finishes its programs, and the
      // second tells how fast this chip is. Reading a pixel waits until the picture is there.
      const start = performance.now();
      drawRobot(homeView(share), share, side);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      cost = performance.now() - start;
      trials += 1;
    },

    /** Adds the blocks, the goals and the loader, a second model whose parts have names. */
    addField(added) {
      field = { mesh: meshOf(added), starts: added.starts, names: added.names, low: added.low, size: added.high.map((high, i) => high - added.low[i]) };
      gl.activeTexture(gl.TEXTURE0);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, lookFrom * 2, 1, added.looks.length / 4, 1, gl.RGBA, gl.FLOAT, added.looks);
    },

    /** For poses with `field`, see robot-field.js. */
    async openField() {
      if (flat) return;
      const [pass] = await createPasses(gl, [[FLAT_VERTEX, FLAT_FRAGMENT]]);
      const meshes = [0, 1].map(() => {
        const [own, buffer] = [gl.createVertexArray(), gl.createBuffer()];
        gl.bindVertexArray(own);
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        [[0, 2, 0], [1, 3, 8]].forEach(([slotAt, amount, from]) => { gl.vertexAttribPointer(slotAt, amount, gl.FLOAT, false, 20, from); gl.enableVertexAttribArray(slotAt); });
        return { mesh: own, buffer };
      });
      flat = { ...pass, meshes };
    },

    /** Draws one frame. `quality` (up to 1) is the share of the full resolution to use while things move. `next` is
        where the moving parts are, see poseOf in robot-scenes.js; without it the robot is at rest.
        Returns true while the picture still gets better. */
    draw(view, share, quality, next) {
      if ((next ?? atRest) !== pose) [pose, stale, lastView] = [next ?? atRest, count, ''];
      const key = [view.az, view.el, view.zoom, view.dist, ...view.target].map((x) => x.toFixed(4)).join();
      if (Math.abs(share - lastShare) > 1e-5) stale = count;
      const isMoving = key !== lastView || stale > 0;
      // At rest there is no hurry: wait for the last picture, or they queue up and the next drag starts late
      if (!isMoving && fence && gl.clientWaitSync(fence, gl.SYNC_FLUSH_COMMANDS_BIT, 0) === gl.TIMEOUT_EXPIRED) return true;
      if (stale > 0 || (!isMoving && canAverage)) drawMaps(mapsAtOnce, share);
      lastView = key;
      lastShare = share;
      if (isMoving) averaged = 0;
      const pixels = isMoving ? Math.round(side * quality) : side;
      drawRobot(view, share, pixels);
      if (isMoving || !canAverage) {
        show(5, null, pixels / side);
      } else {
        gl.enable(gl.BLEND);
        gl.blendColor(0, 0, 0, 1 / (averaged + 1));
        gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA);
        show(5, sumTarget, 1);
        gl.disable(gl.BLEND);
        show(6, null, 1);
        averaged += 1;
      }
      if (fence) gl.deleteSync(fence);
      fence = isMoving ? null : gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      return stale > 0 || (canAverage && averaged < REFINE);
    },

    /** Gives the memory back at once. */
    release() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
  };
}
