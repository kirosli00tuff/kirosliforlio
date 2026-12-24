// live.js: reads the public check log and commit dates from GitHub, once a tab, after the first paint.
// Any failure leaves the saved copy in the page as it is. Remote text reaches the page only as text nodes and checked numbers.
import { MAX_BYTES, comma, commitDate, draw, drawSmall, longDate, parse, shortDate, validate } from './live-core.js';

const OWNER = 'kirosli00tuff';
const LOG = `https://raw.githubusercontent.com/${OWNER}/AiTrader/main/reports/c2/gate_log.jsonl`;
const REPOS = ['AiTrader', 'PropExperiment', 'prop-firm-backtester'];
const KEEP_MS = 600000;
const TIMEOUT_MS = 4000;
const all = (selector) => [...document.querySelectorAll(selector)];

async function read(url) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    const answer = await fetch(url, { signal: stop.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    if (!answer.ok) throw new Error(`status ${answer.status}`);
    const decoder = new TextDecoder();
    let text = '';
    let size = 0;
    for (let reader = answer.body.getReader(), part; !(part = await reader.read()).done;) {
      size += part.value.length;
      if (size > MAX_BYTES) throw new Error('size');
      text += decoder.decode(part.value, { stream: true });
    }
    return text;
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
}

/** One request per tab for ten minutes, failures included. `check` runs on a fresh answer, `recheck` on a stored one. */
async function once(key, url, check, recheck) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(key));
    const age = Date.now() - kept.at;
    if (age >= 0 && age < KEEP_MS) return kept.value === null ? null : recheck(kept.value);
  } catch { /* nothing usable is stored: ask GitHub */ }
  let value = null;
  try { value = check(await read(url)); } catch { /* the saved copy stays */ }
  try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), value })); } catch { /* storage is off */ }
  return value;
}

function build([tag, attributes, ...children]) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.append(...children.map((child) => (typeof child === 'string' ? child : build(child))));
  return node;
}

/** Puts an element's other wording in place. live.css has kept room for the longer one. */
function swap(kind) {
  for (const node of all(`.live-swap[data-${kind}]`)) {
    const words = node.firstElementChild;
    [words.textContent, node.dataset[kind]] = [node.dataset[kind], words.textContent];
  }
}

function show(checks, saved) {
  const [date, usable, required, , passed] = checks.at(-1);
  const words = {
    usable: comma(usable), required: comma(required), date: longDate(date), day: shortDate(date), count: String(checks.length),
    highest: comma(Math.max(...checks.map((check) => check[2]))),
  };
  for (const node of all('[data-live]')) {
    node.textContent = words[node.dataset.live];
    if (node.dateTime) node.dateTime = date;
  }
  swap('log');
  if (passed) swap('enough');
  if (checks.length === saved.length) return;
  for (const svg of all('[data-checks-small]')) svg.replaceChildren(...drawSmall(checks).map(build));
  for (const svg of all('#chart-at-1-lead .chart__svg')) svg.replaceChildren(...draw(checks, svg.classList[1].slice(-1)).map(build));
  for (const table of all('tbody[data-checks-table]')) {
    for (const [day, ...counts] of checks.slice(saved.length)) {
      const row = table.rows[0].cloneNode(true);
      [longDate(day), comma(counts[0]), comma(counts[1]), counts[3] ? 'yes' : 'no'].forEach((word, index) => { row.cells[index].textContent = word; });
      table.append(row);
    }
  }
}

/** The calendar and the number of records, from the file that belongs to the last check. */
async function readSessions(date) {
  const holder = document.querySelector('[data-saved-sessions]');
  if (!holder) return;
  const saved = JSON.parse(holder.textContent);
  if (date <= saved.date) return;
  const { parse: check, show: fill, validate: recheck } = await import('./live-sessions.js');
  const url = LOG.replace('gate_log.jsonl', `snap_${date.replaceAll('-', '')}/snapshot.json`);
  const value = await once(`sessions ${date}`, url, (text) => check(text, date, saved), (kept) => recheck(kept, saved));
  if (value) fill(value, saved, date);
}

async function readLog() {
  const holder = document.querySelector('[data-saved-checks]');
  if (!holder) return;
  const saved = JSON.parse(holder.textContent);
  const checks = await once('checks', LOG, (text) => parse(text, saved, Date.now()), (value) => validate(value, saved, Date.now()));
  if (!checks) return;
  show(checks, saved);
  await readSessions(checks.at(-1)[0]);
}

function readDates() {
  for (const repo of REPOS) {
    const times = all(`time[data-repo="${repo}"]`);
    if (times.length === 0) continue;
    const kept = times[0].dateTime;
    const check = (text) => commitDate(text, kept, Date.now());
    once(`updated ${repo}`, `https://api.github.com/repos/${OWNER}/${repo}/commits?per_page=1`, check,
      (day) => check(JSON.stringify([{ commit: { committer: { date: `${day}T00:00:00Z` } } }])))
      .then((day) => day && times.forEach((time) => { time.dateTime = day; time.textContent = longDate(day); }));
  }
}

requestAnimationFrame(() => setTimeout(() => { readLog(); readDates(); }));
