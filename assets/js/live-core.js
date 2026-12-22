// live-core.js: pure functions for the public check log. No DOM, no network.
// A check is [date, usable, required, sessions, passed].

export const MAX_BYTES = 262144;
const MAX_ROWS = 200;
const MAX_COUNT = 200000;
const DAY = 864e5;
const MONTHS = 'January February March April May June July August September October November December'.split(' ');

const fail = (why) => { throw new Error(why); };
const whole = (value, low, high) => Number.isInteger(value) && value >= low && value <= high;
const utc = (value) => (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value) ? Date.parse(value) : NaN);

/** Midnight UTC of a real calendar date, or NaN. */
const dayOf = (iso) => {
  const time = typeof iso === 'string' && /^\d{4}-\d\d-\d\d$/.test(iso) ? Date.parse(iso) : NaN;
  return time && new Date(time).toISOString().startsWith(iso) ? time : NaN;
};

/** Checks against the saved ones: every value sane, dates in order, and the saved checks unchanged at the start. */
export function validate(checks, saved, now) {
  if (!Array.isArray(checks) || checks.length < saved.length || checks.length > MAX_ROWS) fail('row count');
  let before = 0;
  let last = [0, 0];
  return checks.map((check, index) => {
    if (!Array.isArray(check) || check.length !== 5) fail('shape');
    const [date, usable, required, sessions, passed] = check;
    const time = dayOf(date);
    if (!(time >= before && time <= now + DAY)) fail('date');
    before = time;
    if (!whole(usable, 0, MAX_COUNT) || !whole(required, 1, MAX_COUNT) || !whole(sessions, 1, 1000)) fail('number');
    // Both counts are running totals.
    if (usable < last[0] || sessions < last[1]) fail('total went down');
    last = [usable, sessions];
    // The registered rule: 60 sessions, 1,000 headlines, and at least the required number.
    if (passed !== (sessions >= 60 && usable >= 1000 && usable >= required)) fail('passed');
    if (index < saved.length && check.join() !== saved[index].join()) fail('changed row');
    return [date, usable, required, sessions, passed];
  });
}

/** The log text as validated checks. Throws on anything unexpected. */
export function parse(text, saved, now) {
  if (text.length > MAX_BYTES) fail('size');
  let before = 0;
  const checks = text.trimEnd().split('\n').map((line) => {
    const row = JSON.parse(line);
    const time = utc(row.utc_time);
    if (!(time > before && time <= now + DAY)) fail('time');
    before = time;
    if (row.db_class !== 'NON_SYNTHETIC' || row.test_mode !== false) fail('not a real check');
    const name = /\/snap_(\d{4})(\d\d)(\d\d)\//.exec(row.db_path) || fail('snapshot');
    const date = name.slice(1).join('-');
    // The snapshot's day and the check's day may differ by one.
    if (!(Math.abs(dayOf(date) - Math.floor(time / DAY) * DAY) <= DAY)) fail('snapshot date');
    if (typeof row.required !== 'number' || typeof row.M !== 'number' || typeof row.C !== 'number') fail('type');
    return [date, row.M, Math.ceil(row.required), row.C, row.pass];
  });
  return validate(checks, saved, now);
}

/** The date of the newest commit in GitHub's answer, not before the saved date. */
export function commitDate(text, saved, now) {
  const time = utc(JSON.parse(text)[0].commit.committer.date);
  if (!(time >= Date.parse(saved) && time <= now + DAY)) fail('commit date');
  return new Date(time).toISOString().slice(0, 10);
}

export const comma = (value) => value.toLocaleString('en-US');
export const longDate = (iso) => `${+iso.slice(8)} ${MONTHS[iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}`;
export const shortDate = (iso) => longDate(iso).slice(0, -5).replace(/(\w{3})\w*$/, '$1');

// ---------- Drawing: [tag, attributes, ...children]. The same shapes as at_1() in chart_draw.py ----------

const num = (value) => String(+value.toFixed(2) || 0);
const trace = (points) => points.map(([x, y]) => `${num(x)} ${num(y)}`).join('L');
const text = (x, y, kind, anchor, ...words) =>
  ['text', { ...(kind && { class: kind }), x: num(x), y: num(y), ...(anchor && { 'text-anchor': anchor }) }, ...words];
const rule = (kind, x0, x1, y) => ['path', { class: kind, d: `M${num(x0)} ${num(y)}L${num(x1)} ${num(y)}` }];
const mark = (kind, r) => ([x, y]) => ['circle', { class: kind, cx: num(x), cy: num(y), r }];

function place(checks, [left, right, top, bottom], most) {
  const first = dayOf(checks[0][0]);
  const span = dayOf(checks.at(-1)[0]) - first || 1;
  const spot = (value) => ([date, ...counts]) =>
    [left + ((right - left) * (dayOf(date) - first)) / span, bottom - ((bottom - top) * counts[value]) / most];
  return [checks.map(spot(1)), checks.map(spot(0))];
}

const highest = (checks) => Math.max(...checks.flatMap(([, usable, required]) => [usable, required]));
const area = (need, have) => `M${trace(need)}L${trace([...have].reverse())}Z`;

/** The small drawing in the Home panel: both lines from zero, no text. */
export function drawSmall(checks) {
  const [need, have] = place(checks, [6, 314, 8, 88], highest(checks));
  return [
    rule('c-axis', 6, 314, 88),
    ['path', { class: 'c-gap', d: area(need, have) }],
    ['path', { class: 'c-line2', d: `M${trace(need)}` }],
    ['path', { class: 'c-line1', d: `M${trace(have)}` }],
    mark('c-pt2', '4.5')(need.at(-1)),
    mark('c-pt1', '5')(have.at(-1)),
  ];
}

const BOX = { l: [64, 1030, 26, 420], m: [62, 540, 20, 330], s: [58, 336, 18, 262] };
const ROOM = 60; // between two date labels, and between the highest point's label and the ends

/** The chart on the AiTrader page, for one size. */
export function draw(checks, size) {
  const box = BOX[size];
  const [left, right, , bottom] = box;
  const small = size === 's';
  const large = size === 'l';
  const step = [5000, 10000, 20000, 50000].find((width) => highest(checks) / width <= 5);
  const most = Math.ceil(highest(checks) / step) * step;
  const [need, have] = place(checks, box, most);
  const body = [];
  for (let value = 0; value <= most; value += step) {
    const y = bottom - ((bottom - box[2]) * value) / most;
    body.push(rule(value ? 'c-grid' : 'c-axis', left, right, y), text(left - 10, y + 5, 'c-m c-num', 'end', comma(value)));
  }
  const last = checks.length - 1;
  let kept = -Infinity;
  checks.forEach(([date], index) => {
    const x = need[index][0];
    if (index !== last && (x - kept < ROOM || (index && right - x < ROOM))) return;
    kept = x;
    const end = small && index === last;
    body.push(text(x + (end ? 14 : 0), bottom + 26, 'c-m', end ? 'end' : 'middle', shortDate(date)));
  });
  body.push(
    ['path', { class: 'c-gap c-fade c-d2', d: area(need, have) }],
    ['path', { class: 'c-line2 c-draw', pathLength: '1', d: `M${trace(need)}` }],
    ['path', { class: 'c-line1 c-draw c-d1', pathLength: '1', d: `M${trace(have)}` }],
    ['g', { class: 'c-fade c-d3' }, ...need.map(mark('c-pt2', '5')), ...have.map(mark('c-pt1', '5.5'))],
  );
  const peak = checks.reduce((top, check, index) => (check[2] > checks[top][2] ? index : top), 0);
  const [px, py] = need[peak];
  const labels = [];
  if (px - left >= ROOM && right - px >= ROOM) {
    labels.push(text(px, py + (large || have[peak][1] - py < 44 ? -14 : 26), 'c-n c-num', 'middle', comma(checks[peak][2])));
  }
  labels.push(text(left + 6, need[0][1] + 28, 'c-n c-num', '', comma(checks[0][2])), text(left + 6, have[0][1] + 28, 'c-n c-num', '', comma(checks[0][1])));
  // The two end labels keep their distance when the lines come close.
  const ends = [[need[last][1], checks[last][2], 'required'], [have[last][1], checks[last][1], 'usable headlines']];
  const apart = Math.abs(ends[0][0] - ends[1][0]);
  for (const [index, [y, value, name]] of ends.entries()) {
    const upper = index ? y < ends[0][0] : y <= ends[1][0];
    if (small) {
      labels.push(text(right + 14, y + (upper ? (apart < ROOM ? -16 : 37) : 44), 'c-n', 'end', ['tspan', { class: 'c-b c-num' }, comma(value)], ` ${name}`));
    } else {
      const push = (Math.max(0, 52 - apart) / 2) * (upper ? -1 : 1);
      labels.push(text(right + 20, y + push + (large ? 2 : 0), 'c-big c-num', '', comma(value)), text(right + 20, y + push + (large ? 25 : 21), '', '', name));
    }
  }
  return [...body, ['g', { class: 'c-fade c-d4' }, ...labels]];
}
