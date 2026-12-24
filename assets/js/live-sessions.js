// live-sessions.js: the calendar of the news test and the number of stored records, read from the file that each check publishes.
// live.js loads this only on the page that has the calendar.
import { comma, longDate } from './live-core.js';

const DAY = 864e5;
const HOLIDAYS = ['2026-09-07', '2026-11-26', '2026-12-25', '2027-01-01'];
const WORDS = 'no one two three four five six seven eight nine ten eleven twelve'.split(' ');
const fail = (why) => { throw new Error(why); };

const FIRST = Date.parse('2026-07-28');
/** The 120 sessions of the test: every weekday from the first to the last one, without the market holidays. */
export const SESSIONS = Array.from({ length: 172 }, (_, day) => new Date(FIRST + day * DAY))
  .filter((date) => date.getUTCDay() % 6).map((date) => date.toISOString().slice(0, 10)).filter((day) => !HOLIDAYS.includes(day));

/** What the page shows, from the collected days. */
export function count({ total, days, silent }) {
  const past = SESSIONS.slice(0, SESSIONS.indexOf(days.at(-1)) + 1);
  return { total, days, silent, last: days.at(-1), past: past.length, missing: past.filter((day) => !days.includes(day)), later: SESSIONS.slice(past.length) };
}

/** `value` is { total, days, silent }. A saved session never changes: collected stays collected, and a gap is never filled. */
export function validate(value, saved) {
  const { total, days, silent } = value;
  if (!Number.isInteger(total) || total < saved.total || total > 1e6) fail('total');
  if (!Array.isArray(days) || !days.length || !Array.isArray(silent)) fail('shape');
  if (days.some((day, index) => !SESSIONS.includes(day) || (index && day <= days[index - 1]))) fail('day');
  if (silent.some((day, index) => !days.includes(day) || (index && day <= silent[index - 1]))) fail('silent day');
  if (days.filter((day) => day <= saved.last).join() !== SESSIONS.filter((day) => day <= saved.last && !saved.missing.includes(day)).join()) fail('saved day changed');
  if (silent.filter((day) => day <= saved.last).join() !== saved.silent.join()) fail('saved answers changed');
  return { total, days, silent };
}

/** The published file as a checked value. `date` is the day of the check that it belongs to. */
export function parse(text, date, saved) {
  const file = JSON.parse(text);
  const time = Date.parse(file.utc_time);
  if (file.schema !== 'c2_snapshot/1' || file.db_class !== 'NON_SYNTHETIC') fail('not a real check');
  if (!(Math.abs(time - Date.parse(date)) <= 2 * DAY)) fail('time');
  const rows = Object.entries(file.collection_rows_by_query_date_state).sort(([a], [b]) => (a < b ? -1 : 1));
  if (rows.some(([, states]) => Object.values(states).some((number) => !Number.isInteger(number) || number < 0))) fail('number');
  const sum = rows.reduce((all, [, states]) => Object.values(states).reduce((one, number) => one + number, all), 0);
  if (rows.length !== file.collection_query_dates || sum !== file.collection_rows_total) fail('sum');
  if (rows.some(([day]) => Date.parse(day) > time)) fail('future day');
  return validate({ total: sum, days: rows.map(([day]) => day), silent: rows.filter(([, states]) => !states.judged).map(([day]) => day) }, saved);
}

const join = (words) => (words.length < 2 ? words.join() : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
/** "5 and 22 October", or "28 August, 15 September and 30 October". */
export function dayList(days) {
  const names = days.map((day) => longDate(day).slice(0, -5).split(' '));
  const month = names.length > 1 && names.every((name) => name[1] === names[0][1]) && names[0][1];
  return month ? `${join(names.map((name) => name[0]))} ${month}` : join(names.map((name) => name.join(' ')));
}
const word = (number) => WORDS[number] ?? String(number);

const num = (value) => String(+value.toFixed(2));
/** Left edge and top edge of a session's square. */
const spot = (day, [left, top, step]) => {
  const passed = Math.round((Date.parse(day) - FIRST) / DAY) + 1; // the first session is a Tuesday
  return [left + step * Math.floor(passed / 7), top + step * (passed % 7)];
};
export const squares = (days, grid, inset = 0) => days.map((day) => {
  const [x, y] = spot(day, grid);
  const size = num(grid[3] - 2 * inset);
  return `M${num(x + inset)} ${num(y + inset)}h${size}v${size}h-${size}Z`;
}).join('');
const cross = (day, grid) => {
  const [x, y] = spot(day, grid);
  const [a, b] = [0.28 * grid[3], 0.72 * grid[3]];
  return `${squares([day], grid, 0.75)}M${num(x + a)} ${num(y + a)}L${num(x + b)} ${num(y + b)}M${num(x + b)} ${num(y + a)}L${num(x + a)} ${num(y + b)}`;
};
/** Left, top, step and size of the squares in the wide and in the narrow drawing. */
export const GRIDS = { m: [46, 46, 25, 20], s: [36, 42, 12.5, 10] };

function draw(svg, grid, now, saved) {
  svg.querySelector('.c-key1').setAttribute('d', squares(now.days, grid));
  const ahead = svg.querySelector('.cal-ahead');
  ahead.setAttribute('d', squares(now.later, grid, 0.5));
  for (const day of now.missing.filter((gap) => !saved.missing.includes(gap))) {
    const mark = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    mark.setAttribute('class', 'cal-missing');
    mark.setAttribute('d', cross(day, grid));
    ahead.after(mark);
  }
  [`${now.days.length} collected`, `${now.missing.length} missing`, `${now.later.length} later`]
    .forEach((text, index) => { svg.querySelectorAll('.c-n')[index].textContent = text; });
}

/** Puts the numbers of the check of `date` into the page. */
export function show(value, saved, date) {
  const now = count(value);
  const words = {
    date: longDate(date), last: longDate(now.last), total: comma(now.total), have: String(now.days.length), past: String(now.past),
    gaps: word(now.missing.length), missed: String(now.missing.length), missing: dayList(now.missing), later: String(now.later.length),
    mute: word(now.silent.length), silent: dayList(now.silent),
  };
  for (const node of document.querySelectorAll('[data-sessions]')) {
    node.textContent = words[node.dataset.sessions];
    if (node.dateTime) node.dateTime = node.dataset.sessions === 'last' ? now.last : date;
  }
  for (const [kind, grid] of Object.entries(GRIDS)) {
    for (const svg of document.querySelectorAll(`#chart-calendar .chart__svg--${kind}`)) draw(svg, grid, now, saved);
  }
}
