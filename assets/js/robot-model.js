// robot-model.js: a worker. Unpacks a model file (robot.bin or field.bin) into one vertex buffer and one index buffer.
const CREASE = Math.cos((38 * Math.PI) / 180); // faces that meet at a sharper angle keep a hard edge
const FLOATS = 16; // for each part: 3 x 4 matrix, the way it flies in, and when
const ID_BITS = 9;
const LINK_STEP = 8;  // the number of the group that a part moves with is packed with the start of its flight

/** Vertex normals, with a vertex split wherever an edge is hard. */
function shade(points, index, isSmooth) {
  const faces = index.length / 3;
  const normal = new Float32Array(faces * 3); // length = twice the area
  const size = new Float32Array(faces);
  const start = new Uint32Array(points.length / 3 + 1);
  for (let f = 0; f < faces; f += 1) {
    const a = index[f * 3] * 3, b = index[f * 3 + 1] * 3, c = index[f * 3 + 2] * 3;
    const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    normal[f * 3] = x; normal[f * 3 + 1] = y; normal[f * 3 + 2] = z;
    size[f] = Math.hypot(x, y, z) || 1e-12;
    for (let k = 0; k < 3; k += 1) start[index[f * 3 + k] + 1] += 1;
  }
  for (let v = 1; v < start.length; v += 1) start[v] += start[v - 1];
  const fill = start.slice();
  const around = new Uint32Array(index.length);
  index.forEach((v, corner) => { around[fill[v]] = corner; fill[v] += 1; });

  const from = [], normals = [], split = new Uint32Array(index.length);
  for (let v = 0; v < start.length - 1; v += 1) {
    const first = from.length;
    for (let i = start[v]; i < start[v + 1]; i += 1) {
      const f = Math.floor(around[i] / 3);
      let x = 0, y = 0, z = 0;
      for (let j = start[v]; j < start[v + 1]; j += 1) {
        const g = Math.floor(around[j] / 3);
        const dot = normal[f * 3] * normal[g * 3] + normal[f * 3 + 1] * normal[g * 3 + 1] + normal[f * 3 + 2] * normal[g * 3 + 2];
        if (!isSmooth && dot < CREASE * size[f] * size[g]) continue;
        x += normal[g * 3]; y += normal[g * 3 + 1]; z += normal[g * 3 + 2];
      }
      const length = Math.hypot(x, y, z) || 1;
      x /= length; y /= length; z /= length;
      let at = first;
      while (at < from.length && normals[at * 3] * x + normals[at * 3 + 1] * y + normals[at * 3 + 2] * z < 0.9999) at += 1;
      if (at === from.length) { from.push(v); normals.push(x, y, z); }
      split[around[i]] = at;
    }
  }
  return { from, normals, split };
}

function decode(raw) {
  const headSize = new DataView(raw).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, headSize)));
  const floats = new Float32Array(raw, 4 + headSize, head.parts.length * FLOATS);
  const bytes = new Uint8Array(raw);
  let low = 4 + headSize + floats.byteLength;
  let high = low + head.sizes[0];
  let code = high + head.sizes[1];
  let at = 0;
  const number = () => { // 7 bits a byte, the top bit says that more follow
    let byte = bytes[at], value = byte & 127, shift = 7;
    at += 1;
    while (byte > 127) { byte = bytes[at]; at += 1; value |= (byte & 127) << shift; shift += 7; }
    return value;
  };

  const meshes = head.meshes.map(([isSmooth, groups]) => groups.map(([look, vertices, triangles]) => {
    const points = new Float32Array(vertices * 3);
    for (let axis = 0; axis < 3; axis += 1) {
      let value = 0;
      at = high;
      for (let v = 0; v < vertices; v += 1) {
        const step = (number() << 8) | bytes[low];
        low += 1;
        value += (step >>> 1) ^ -(step & 1);
        points[v * 3 + axis] = value * head.step;
      }
      high = at;
    }
    const index = new Uint32Array(triangles * 3);
    let next = 0;
    at = code;
    for (let i = 0; i < index.length; i += 1) {
      const back = number();
      index[i] = next - back;
      if (back === 0) next += 1;
    }
    code = at;
    return { look, points, ...shade(points, index, isSmooth) };
  }));
  return { head, floats, meshes };
}

function build(raw) {
  const { head, floats, meshes } = decode(raw);
  const sum = (key) => head.parts.reduce((all, mesh) => all + meshes[mesh].reduce((n, group) => n + group[key].length, 0), 0);
  const place = new Float32Array(sum('from') * 3);
  const vertices = new DataView(new ArrayBuffer(sum('from') * 12));
  const index = new Uint32Array(sum('split'));
  const boxes = new Float32Array(head.parts.length * 6);
  const starts = new Uint32Array(head.parts.length + 1); // where each part begins in the index
  let v = 0, i = 0;
  head.parts.forEach((mesh, part) => {
    const m = floats.subarray(part * FLOATS, part * FLOATS + 12);
    starts[part] = i;
    const box = boxes.subarray(part * 6, part * 6 + 6).fill(Infinity, 0, 3).fill(-Infinity, 3);
    for (const { look, points, from, normals, split } of meshes[mesh]) {
      for (let k = 0; k < split.length; k += 1) index[i + k] = split[k] + v;
      i += split.length;
      for (let k = 0; k < from.length; k += 1, v += 1) {
        const p = from[k] * 3;
        let packed = 0;
        for (let row = 0; row < 3; row += 1) {
          const a = m[row * 4], b = m[row * 4 + 1], c = m[row * 4 + 2];
          const x = a * points[p] + b * points[p + 1] + c * points[p + 2] + m[row * 4 + 3];
          const n = a * normals[k * 3] + b * normals[k * 3 + 1] + c * normals[k * 3 + 2];
          place[v * 3 + row] = x;
          box[row] = Math.min(box[row], x);
          box[row + 3] = Math.max(box[row + 3], x);
          packed |= (Math.round(Math.max(-1, Math.min(1, n)) * 511) & 1023) << (row * 10);
        }
        vertices.setUint16(v * 12 + 6, part | (look << ID_BITS), true);
        vertices.setInt32(v * 12 + 8, packed, true);
      }
    }
  });
  starts[head.parts.length] = i;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  boxes.forEach((x, k) => { const row = k % 3; if (k % 6 < 3) low[row] = Math.min(low[row], x); else high[row] = Math.max(high[row], x); });
  for (let row = 0; row < 3; row += 1) {
    const scale = 65535 / (high[row] - low[row]);
    for (let k = 0; k < v; k += 1) vertices.setUint16(k * 12 + row * 2, Math.round((place[k * 3 + row] - low[row]) * scale), true);
  }
  // One row of the data texture for the flight of each part, one for the looks
  const flights = new Float32Array(head.parts.length * 4);
  head.parts.forEach((_, part) => {
    flights.set(floats.subarray(part * FLOATS + 12, part * FLOATS + 16), part * 4);
    flights[part * 4 + 3] += head.links[part] * LINK_STEP;
  });
  const looks = new Float32Array(head.looks.length * 8);
  head.looks.forEach((look, k) => looks.set(look, k * 8)); // red, green, blue, roughness, metal, which can wrap
  return { vertices: vertices.buffer, index: index.buffer, boxes, flights, looks, flies: head.parts.map((_, part) => floats[part * FLOATS + 15]), starts, low, high, fly: head.fly, wraps: head.wraps, clear: head.clear, clearNear: head.clearNear ?? 0, near: head.near, names: head.names, marks: head.marks, links: Math.max(...head.links) + 1 };
}

self.addEventListener('message', async ({ data }) => {
  try {
    const response = await fetch(data);
    if (!response.ok) throw new Error(`the model: HTTP ${response.status}`);
    const raw = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const model = build(raw);
    model.wraps = await Promise.all(model.wraps.map(async (wrap) => {
      const picture = await fetch(new URL(`${wrap.file}.webp`, data));
      if (!picture.ok) throw new Error(`${wrap.file}: HTTP ${picture.status}`);
      return { ...wrap, bitmap: await createImageBitmap(await picture.blob()) };
    }));
    self.postMessage({ model }, [model.vertices, model.index, ...model.wraps.map((wrap) => wrap.bitmap)]);
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
});
