// Draws the README's GitHub stats cards (commits, streaks, top languages) as SVG files in this repo, so the
// README never depends on an outside stats service. Run daily by .github/workflows/github-stats.yml.
//
// Token: STATS_TOKEN (a read-only token of the account owner) counts private repositories and private
// contributions too; without it, GITHUB_TOKEN gives public data plus whatever private activity the profile shows.
// Only totals and language percentages are written — never the name of a private repository.
import { mkdir, writeFile } from 'node:fs/promises';

const LOGIN = process.env.STATS_LOGIN || 'mina-y-khalil';
const TOKEN = process.env.STATS_TOKEN || process.env.GITHUB_TOKEN;
const OUT = 'assets/img/stats';
// languages left out of the chart: build files and one-off experiments, not what I write; HTML is mostly generated
// pages (Redeem Service's content) and PHP is old WordPress work, both of which would bury the code I actually write
const HIDE = new Set(['objective-c', 'makefile', 'c++', 'cmake', 'c', 'dockerfile', 'shell', 'procfile', 'mako', 'html', 'php']);
const TOP_LANGS = 5;

if (!TOKEN) { console.error('No STATS_TOKEN or GITHUB_TOKEN'); process.exit(1); }

async function gql(query, variables = {}) {
  const r = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${TOKEN}`, 'Content-Type': 'application/json', 'User-Agent': 'readme-stats' },
    body: JSON.stringify({ query, variables }),
  });
  const j = await r.json();
  if (!r.ok || j.errors) throw new Error(JSON.stringify(j.errors || j));
  return j.data;
}

// ── contributions, year by year since the account was made ──
const { user } = await gql(`query($login:String!){ user(login:$login){ createdAt } }`, { login: LOGIN });
const firstYear = new Date(user.createdAt).getUTCFullYear();
const now = new Date();
const thisYear = now.getUTCFullYear();
let commits = 0, commitsThisYear = 0;
const days = [];
for (let y = firstYear; y <= thisYear; y++) {
  const from = new Date(Date.UTC(y, 0, 1)).toISOString();
  const to = y === thisYear ? now.toISOString() : new Date(Date.UTC(y, 11, 31, 23, 59, 59)).toISOString();
  const d = await gql(`query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){
    contributionsCollection(from:$from,to:$to){
      totalCommitContributions restrictedContributionsCount
      contributionCalendar{ weeks{ contributionDays{ date contributionCount } } } } } }`,
    { login: LOGIN, from, to });
  const c = d.user.contributionsCollection;
  // restricted = private activity the token can't see in detail (0 when the token is the owner's own)
  const yearCommits = c.totalCommitContributions + c.restrictedContributionsCount;
  commits += yearCommits;
  if (y === thisYear) commitsThisYear = yearCommits;
  for (const w of c.contributionCalendar.weeks) for (const day of w.contributionDays) days.push(day);
}

// ── streaks (a day counts if it has any contribution; today doesn't break the streak until it's over) ──
days.sort((a, b) => a.date.localeCompare(b.date));
const today = now.toISOString().slice(0, 10);
const activeDaysThisYear = days.filter((d) => d.date.startsWith(String(thisYear)) && d.contributionCount > 0).length;
let longest = 0, run = 0;
for (const d of days) { run = d.contributionCount > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
let current = 0;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].contributionCount > 0) current++;
  else if (days[i].date === today && current === 0) continue;
  else break;
}

// ── languages across the repositories I own (not forks) ──
const langs = new Map();
let repoCount = 0, cursor = null;
do {
  const d = await gql(`query($login:String!,$cursor:String){ user(login:$login){
    repositories(first:100, after:$cursor, ownerAffiliations:OWNER, isFork:false){
      pageInfo{ hasNextPage endCursor }
      nodes{ languages(first:20, orderBy:{field:SIZE, direction:DESC}){ edges{ size node{ name color } } } } } } }`,
    { login: LOGIN, cursor });
  const repos = d.user.repositories;
  repoCount += repos.nodes.length;
  for (const r of repos.nodes) for (const e of r.languages.edges) {
    if (HIDE.has(e.node.name.toLowerCase())) continue;
    const cur = langs.get(e.node.name) || { size: 0, color: e.node.color || '#9d95ff' };
    cur.size += e.size; langs.set(e.node.name, cur);
  }
  cursor = repos.pageInfo.hasNextPage ? repos.pageInfo.endCursor : null;
} while (cursor);
const total = [...langs.values()].reduce((s, l) => s + l.size, 0) || 1;
const top = [...langs.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, TOP_LANGS)
  .map(([name, l]) => ({ name, color: l.color, pct: (l.size / total) * 100 }));

// ── drawing ──
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const fmt = (n) => n.toLocaleString('en-US');
const updated = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const FONT = `'Segoe UI','Helvetica Neue',Helvetica,Arial,sans-serif`;
const W = 495, H = 210;
const frame = (title, body, label) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">
  <title>${esc(label)}</title>
  <style>
    text { font-family: ${FONT}; }
    .in { animation: in .7s cubic-bezier(.16,1,.3,1) both; }
    @keyframes in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
    .grow { animation: grow 1.1s cubic-bezier(.16,1,.3,1) .2s both; transform-origin: left; transform-box: fill-box; }
    @keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
    @media (prefers-reduced-motion: reduce) { .in, .grow { animation: none; } }
  </style>
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#050050"/><stop offset=".7" stop-color="#0a0a1a"/><stop offset="1" stop-color="#0d0d30"/></linearGradient></defs>
  <rect x=".5" y=".5" width="${W - 1}" height="${H - 1}" rx="16" fill="url(#bg)" stroke="#2d2a6e"/>
  <text x="24" y="38" font-size="17" font-weight="700" fill="#9d95ff">${esc(title)}</text>
  ${body}
  <text x="${W - 24}" y="${H - 14}" text-anchor="end" font-size="10.5" fill="#6b6b8d">Updated ${esc(updated)}</text>
</svg>
`;

const stat = (x, y, value, label, delay) => `<g class="in" style="animation-delay:${delay}s">
    <text x="${x}" y="${y}" font-size="30" font-weight="800" fill="#ffffff">${esc(value)}</text>
    <text x="${x}" y="${y + 20}" font-size="12.5" fill="#a0a0c0">${esc(label)}</text></g>`;
const overview = frame('GitHub activity', [
  stat(24, 92, fmt(commits), 'Total commits', 0.05),
  stat(180, 92, `${fmt(current)} ${current === 1 ? 'day' : 'days'}`, 'Current streak', 0.15),
  stat(336, 92, `${fmt(longest)} ${longest === 1 ? 'day' : 'days'}`, 'Longest streak', 0.25),
  stat(24, 160, fmt(commitsThisYear), `Commits in ${thisYear}`, 0.35),
  stat(180, 160, fmt(activeDaysThisYear), `Active days in ${thisYear}`, 0.45),
  stat(336, 160, fmt(repoCount), 'Repositories', 0.55),
].join('\n  '), `GitHub activity: ${commits} total commits, ${current}-day current streak, ${longest}-day longest streak`);

let x = 24;
const bar = top.map((l) => { const w = (l.pct / 100) * (W - 48); const r = `<rect x="${x.toFixed(2)}" y="56" width="${w.toFixed(2)}" height="10" fill="${l.color}"/>`; x += w; return r; }).join('');
const legend = top.map((l, i) => {
  const col = i % 2, row = Math.floor(i / 2), lx = 24 + col * 230, ly = 96 + row * 24;
  return `<g class="in" style="animation-delay:${0.3 + i * 0.06}s"><circle cx="${lx + 5}" cy="${ly - 4}" r="5" fill="${l.color}"/><text x="${lx + 18}" y="${ly}" font-size="13" fill="#e8e8f0">${esc(l.name)}</text><text x="${lx + 205}" y="${ly}" text-anchor="end" font-size="13" fill="#a0a0c0">${l.pct.toFixed(1)}%</text></g>`;
}).join('\n  ');
const languages = frame('Top languages', `<clipPath id="bar"><rect x="24" y="56" width="${W - 48}" height="10" rx="5"/></clipPath>
  <g clip-path="url(#bar)"><g class="grow">${bar}</g></g>
  ${legend}`, `Top languages: ${top.map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ')}`);

// ── the year at a glance: a contribution grid whose weeks light up left to right ──
const DAY = 86400000;
const todayMs = Date.parse(today + 'T00:00:00Z');
const startMs = todayMs - 364 * DAY - new Date(todayMs - 364 * DAY).getUTCDay() * DAY; // the Sunday that opens the first week
const byDate = new Map(days.map((d) => [d.date, d.contributionCount]));
const weeks = [];
for (let t = startMs; t <= todayMs; t += DAY) {
  const wi = Math.floor((t - startMs) / (7 * DAY));
  (weeks[wi] ||= []).push({ date: new Date(t).toISOString().slice(0, 10), count: byDate.get(new Date(t).toISOString().slice(0, 10)) || 0 });
}
const yearTotal = weeks.flat().reduce((s, d) => s + d.count, 0);
// four shades, split by the quartiles of the busy days so one huge day doesn't wash out the rest
const busy = weeks.flat().map((d) => d.count).filter((c) => c > 0).sort((a, b) => a - b);
const q = (p) => busy.length ? busy[Math.min(busy.length - 1, Math.floor(p * busy.length))] : 1;
const cuts = [q(0.25), q(0.5), q(0.75)];
const SHADES = ['#1a1a3d', '#3b3494', '#5a52d6', '#8a83ff', '#c4bfff'];
const shade = (c) => (c === 0 ? SHADES[0] : c <= cuts[0] ? SHADES[1] : c <= cuts[1] ? SHADES[2] : c <= cuts[2] ? SHADES[3] : SHADES[4]);
const CELL = 14, GAP = 3, GX = 58, GY = 72;
const GW = 960, GH = 236;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let lastMonth = -1;
const monthLabels = weeks.map((w, wi) => {
  const m = new Date(w[0].date + 'T00:00:00Z').getUTCMonth();
  if (m === lastMonth || wi > weeks.length - 3) return '';
  lastMonth = m;
  return `<text x="${GX + wi * (CELL + GAP)}" y="${GY - 10}" font-size="11" fill="#a0a0c0">${MONTHS[m]}</text>`;
}).join('');
const dayLabels = [[1, 'Mon'], [3, 'Wed'], [5, 'Fri']].map(([i, n]) => `<text x="${GX - 10}" y="${GY + i * (CELL + GAP) + 11}" text-anchor="end" font-size="11" fill="#a0a0c0">${n}</text>`).join('');
const columns = weeks.map((w, wi) => `<g class="col" style="animation-delay:${(wi * 0.025).toFixed(3)}s">${w.map((d) => {
  const di = new Date(d.date + 'T00:00:00Z').getUTCDay();
  return `<rect x="${GX + wi * (CELL + GAP)}" y="${GY + di * (CELL + GAP)}" width="${CELL}" height="${CELL}" rx="3" fill="${shade(d.count)}"><title>${d.count} on ${d.date}</title></rect>`;
}).join('')}</g>`).join('\n  ');
const legendX = GW - 24 - 5 * (CELL + GAP) - 70;
const scale = `<text x="${legendX}" y="${GH - 18}" font-size="11" fill="#a0a0c0">Less</text>${SHADES.map((c, i) => `<rect x="${legendX + 30 + i * (CELL + GAP)}" y="${GH - 29}" width="${CELL}" height="${CELL}" rx="3" fill="${c}"/>`).join('')}<text x="${legendX + 30 + 5 * (CELL + GAP) + 4}" y="${GH - 18}" font-size="11" fill="#a0a0c0">More</text>`;
const yearGrid = `<svg xmlns="http://www.w3.org/2000/svg" width="${GW}" height="${GH}" viewBox="0 0 ${GW} ${GH}" role="img" aria-label="${esc(`${fmt(yearTotal)} contributions in the last year`)}">
  <title>${esc(`${fmt(yearTotal)} contributions in the last year`)}</title>
  <style>
    text { font-family: ${FONT}; }
    .col { animation: pop .5s cubic-bezier(.16,1,.3,1) both; }
    @keyframes pop { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) { .col { animation: none; } }
  </style>
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#050050"/><stop offset=".7" stop-color="#0a0a1a"/><stop offset="1" stop-color="#0d0d30"/></linearGradient></defs>
  <rect x=".5" y=".5" width="${GW - 1}" height="${GH - 1}" rx="16" fill="url(#bg)" stroke="#2d2a6e"/>
  <text x="24" y="38" font-size="17" font-weight="700" fill="#9d95ff">${esc(`${fmt(yearTotal)} contributions in the last year`)}</text>
  ${monthLabels}${dayLabels}
  ${columns}
  <text x="24" y="${GH - 18}" font-size="10.5" fill="#6b6b8d">Updated ${esc(updated)}</text>
  ${scale}
</svg>
`;

await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}/overview.svg`, overview);
await writeFile(`${OUT}/languages.svg`, languages);
await writeFile(`${OUT}/year.svg`, yearGrid);

// ── the same numbers as data, for the website to draw in its own colors (light / dark) ──
const level = (c) => (c === 0 ? 0 : c <= cuts[0] ? 1 : c <= cuts[1] ? 2 : c <= cuts[2] ? 3 : 4);
await mkdir('assets/data', { recursive: true });
await writeFile('assets/data/github-stats.json', JSON.stringify({
  updated: now.toISOString().slice(0, 10),
  year: thisYear,
  commits,
  commitsThisYear,
  activeDaysThisYear,
  yearTotal,
  // one array per week (Sunday first): [count, level 0–4] per day, the first week starting on `firstDay`
  firstDay: weeks[0][0].date,
  weeks: weeks.map((w) => w.map((d) => [d.count, level(d.count)])),
}) + '\n');
console.log({ commits, commitsThisYear, activeDaysThisYear, current, longest, repoCount, top: top.map((l) => `${l.name} ${l.pct.toFixed(1)}%`) });
