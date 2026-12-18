// Pure time/statistics helpers shared by /leaderboard, /stats, /champions and
// the monthly champion announcement. Nothing here talks to Discord.
//
// Data notes:
// - "All time" totals use each user's `duration`, which includes time from
//   before per-session history began and manual /timemanipulation edits.
// - Any other period is computed from `sessions[]`, which only exists from
//   Nov 2024 onward. Older sessions have no start_time, so sessions are placed
//   in a period by their end_time.
// - Day/week/month boundaries use the server's timezone, not the host's
//   (Discloud runs in UTC), so "this month" means the same thing to everyone.

const TIMEZONE = process.env.TIMEZONE || 'America/New_York';
const DAY_MS = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const partsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: TIMEZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  weekday: 'short', hourCycle: 'h23',
});

// ---------- timezone helpers ----------

// Calendar fields of `date` as seen in TIMEZONE. weekday: 0 = Monday.
function zonedParts(date) {
  const p = {};
  for (const { type, value } of partsFormatter.formatToParts(date)) p[type] = value;
  return {
    year: +p.year, month: +p.month, day: +p.day,
    hour: +p.hour, minute: +p.minute, second: +p.second,
    weekday: SHORT_WEEKDAYS.indexOf(p.weekday),
  };
}

function tzOffsetMs(timestamp) {
  const p = zonedParts(new Date(timestamp));
  const wallAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wallAsUtc - Math.floor(timestamp / 1000) * 1000;
}

// The instant of local midnight at the start of year-month-day in TIMEZONE.
// Out-of-range values roll over (month 13 = January next year, day 0 = last
// day of the previous month), which makes "next month" / "yesterday" easy.
function zonedMidnight(year, month, day) {
  const guess = Date.UTC(year, month - 1, day);
  const offset = tzOffsetMs(guess);
  let result = guess - offset;
  const corrected = tzOffsetMs(result); // re-check in case a DST change sits in between
  if (corrected !== offset) result = guess - corrected;
  return new Date(result);
}

const pad = n => String(n).padStart(2, '0');

function dayKey(date) {
  const p = zonedParts(date);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

function monthKey(date) {
  const p = zonedParts(date);
  return `${p.year}-${pad(p.month)}`;
}

function previousMonthKey(now = new Date()) {
  const p = zonedParts(now);
  return monthKey(new Date(zonedMidnight(p.year, p.month, 1).getTime() - 1));
}

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

// ---------- periods ----------

const PERIOD_CHOICES = [
  { name: 'This week', value: 'week' },
  { name: 'This month', value: 'month' },
  { name: 'Last month', value: 'lastmonth' },
  { name: 'This year', value: 'year' },
  { name: 'All time', value: 'all' },
];

// Adds the shared period / from / to options to a SlashCommandBuilder.
function addPeriodOptions(builder) {
  return builder
    .addStringOption(option => option.setName('period')
      .setDescription('Time frame (default: all time)')
      .addChoices(...PERIOD_CHOICES))
    .addStringOption(option => option.setName('from')
      .setDescription('Custom start date, YYYY-MM-DD (overrides period)'))
    .addStringOption(option => option.setName('to')
      .setDescription('Custom end date, YYYY-MM-DD, inclusive (overrides period)'));
}

function parseDateOption(text, name) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text.trim());
  if (match) {
    const [y, m, d] = match.slice(1).map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    if (check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d) {
      return { y, m, d };
    }
  }
  throw new PeriodError(`\`${name}\` must be a real date written as YYYY-MM-DD, e.g. 2025-03-01.`);
}

class PeriodError extends Error {}

// Returns { start, end, label, isAllTime }. start is inclusive, end exclusive;
// either may be null (open-ended). Throws PeriodError for bad input.
function resolvePeriod(preset, from, to, now = new Date()) {
  if (from || to) {
    const start = from ? (({ y, m, d }) => zonedMidnight(y, m, d))(parseDateOption(from, 'from')) : null;
    const end = to ? (({ y, m, d }) => zonedMidnight(y, m, d + 1))(parseDateOption(to, 'to')) : null;
    if (start && end && start >= end) throw new PeriodError('`from` must be on or before `to`.');
    return { start, end, label: `${from || 'Beginning'} → ${to || 'today'}`, isAllTime: false };
  }

  const p = zonedParts(now);
  switch (preset) {
    case 'week':
      return { start: zonedMidnight(p.year, p.month, p.day - p.weekday), end: null, label: 'This week', isAllTime: false };
    case 'month':
      return { start: zonedMidnight(p.year, p.month, 1), end: null, label: 'This month', isAllTime: false };
    case 'lastmonth': {
      const start = zonedMidnight(p.year, p.month - 1, 1);
      return { start, end: zonedMidnight(p.year, p.month, 1), label: monthLabel(monthKey(start)), isAllTime: false };
    }
    case 'year':
      return { start: zonedMidnight(p.year, 1, 1), end: null, label: `${p.year}`, isAllTime: false };
    default:
      return { start: null, end: null, label: 'All time', isAllTime: true };
  }
}

function periodFromInteraction(interaction) {
  return resolvePeriod(
    interaction.options.getString('period'),
    interaction.options.getString('from'),
    interaction.options.getString('to'),
  );
}

// ---------- session queries ----------

function sessionEnd(session) {
  if (!session || !session.end_time) return null;
  const date = new Date(session.end_time);
  return isNaN(date) ? null : date;
}

function sessionsInPeriod(entry, period) {
  return (entry.sessions || []).filter(session => {
    const end = sessionEnd(session);
    return end && (!period.start || end >= period.start) && (!period.end || end < period.end);
  });
}

function sumDurations(sessions) {
  return sessions.reduce((total, s) => total + (s.duration || 0), 0);
}

function userTotal(entry, period) {
  return period.isAllTime ? (entry.duration || 0) : sumDurations(sessionsInPeriod(entry, period));
}

// [{ userId, total }] with total > 0, highest first. `excluded` = Set of IDs (bots).
function getLeaderboard(data, period, excluded = new Set()) {
  return Object.entries(data)
    .filter(([userId]) => !excluded.has(userId))
    .map(([userId, entry]) => ({ userId, total: userTotal(entry, period) }))
    .filter(row => row.total > 0)
    .sort((a, b) => b.total - a.total);
}

// Every completed month that has sessions, oldest first:
// [{ month: '2025-03', top: [{ userId, total }, ...up to 3] }]
function getMonthlyChampions(data, excluded = new Set(), now = new Date()) {
  const months = new Map();
  for (const [userId, entry] of Object.entries(data)) {
    if (excluded.has(userId)) continue;
    for (const session of entry.sessions || []) {
      const end = sessionEnd(session);
      if (!end || !session.duration) continue;
      const key = monthKey(end);
      if (!months.has(key)) months.set(key, new Map());
      const totals = months.get(key);
      totals.set(userId, (totals.get(userId) || 0) + session.duration);
    }
  }

  const currentMonth = monthKey(now);
  return [...months.keys()]
    .filter(key => key < currentMonth)
    .sort()
    .map(key => ({
      month: key,
      top: [...months.get(key).entries()]
        .map(([userId, total]) => ({ userId, total }))
        .sort((a, b) => b.total - a.total)
        .slice(0, 3),
    }));
}

const keyToUtc = key => Date.UTC(...key.split('-').map((n, i) => (i === 1 ? n - 1 : +n)));

function longestStreak(dayKeys) {
  const days = [...new Set(dayKeys)].map(keyToUtc).sort((a, b) => a - b);
  let best = 0, run = 0, previous = null;
  for (const day of days) {
    run = previous !== null && day - previous === DAY_MS ? run + 1 : 1;
    best = Math.max(best, run);
    previous = day;
  }
  return best;
}

// Consecutive days with a session ending today, or ending yesterday if there
// hasn't been a session yet today (the streak is still alive).
function currentStreak(dayKeys, now = new Date()) {
  const days = new Set(dayKeys.map(keyToUtc));
  let day = keyToUtc(dayKey(now));
  if (!days.has(day)) day -= DAY_MS;
  let streak = 0;
  while (days.has(day)) {
    streak++;
    day -= DAY_MS;
  }
  return streak;
}

function getUserStats(data, userId, period, excluded = new Set(), now = new Date()) {
  const entry = data[userId];
  if (!entry) return null;

  const sessions = sessionsInPeriod(entry, period);
  const board = getLeaderboard(data, period, excluded);
  const rankIndex = board.findIndex(row => row.userId === userId);

  const sessionTime = sumDurations(sessions);
  const afkTime = sessions.reduce((total, s) => total + (s.afk_time || 0), 0);
  const longest = sessions.reduce((best, s) => (!best || s.duration > best.duration ? s : best), null);

  const weekdayTotals = new Array(7).fill(0);
  for (const s of sessions) weekdayTotals[zonedParts(sessionEnd(s)).weekday] += s.duration || 0;
  const topWeekday = weekdayTotals.some(t => t > 0) ? weekdayTotals.indexOf(Math.max(...weekdayTotals)) : -1;

  const allDayKeys = sessionsInPeriod(entry, { start: null, end: null }).map(s => dayKey(sessionEnd(s)));

  return {
    total: userTotal(entry, period),
    rank: rankIndex === -1 ? null : rankIndex + 1,
    rankedUsers: board.length,
    sessionCount: sessions.length,
    averageSession: sessions.length ? sessionTime / sessions.length : 0,
    longestSession: longest ? { duration: longest.duration, end: sessionEnd(longest) } : null,
    afkPercent: sessionTime + afkTime > 0 ? (afkTime / (sessionTime + afkTime)) * 100 : 0,
    topWeekday: topWeekday === -1 ? null : WEEKDAYS[topWeekday],
    currentStreak: currentStreak(allDayKeys, now),
    longestStreakInPeriod: longestStreak(sessions.map(s => dayKey(sessionEnd(s)))),
    championships: getMonthlyChampions(data, excluded, now)
      .filter(m => m.top[0] && m.top[0].userId === userId)
      .map(m => m.month),
  };
}

// ---------- formatting ----------

function formatHours(ms) {
  const totalMinutes = Math.floor(ms / 60000);
  if (totalMinutes < 1) return `${Math.floor(ms / 1000)}s`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours ? `${hours.toLocaleString('en-US')}h ${minutes}m` : `${minutes}m`;
}

function formatDate(date) {
  return date.toLocaleDateString('en-US', { timeZone: TIMEZONE, month: 'short', day: 'numeric', year: 'numeric' });
}

module.exports = {
  TIMEZONE,
  PeriodError,
  addPeriodOptions,
  periodFromInteraction,
  resolvePeriod,
  getLeaderboard,
  getUserStats,
  getMonthlyChampions,
  monthKey,
  previousMonthKey,
  monthLabel,
  formatHours,
  formatDate,
};
