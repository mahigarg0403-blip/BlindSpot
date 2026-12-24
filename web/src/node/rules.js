// Rule engine. Rules are read top to bottom and the FIRST match wins.
export const SOUNDS = ['construction', 'heavy_engine', 'fireworks'];

// Turn any instant into Indian date and time, whatever the phone's time zone is.
export function istParts(time) {
  const d = new Date(new Date(time).getTime() + 330 * 60 * 1000); // IST = UTC + 5:30
  const iso = d.toISOString(); // e.g. 2026-11-07T21:00:00.000Z
  return { date: iso.slice(0, 10), monthDay: iso.slice(5, 10), hm: iso.slice(11, 16) };
}

// True if value is in [from, to). Works across midnight and across new year.
function inRange(value, from, to, includeEnd) {
  const beforeEnd = includeEnd ? value <= to : value < to;
  return from <= to ? value >= from && beforeEnd : value >= from || beforeEnd;
}

function matches(rule, sound, t, zoneType) {
  if (!rule.sounds.includes(sound)) return false;
  if (rule.dates && !rule.dates.includes(t.date)) return false;
  if (rule.season && !inRange(t.monthDay, rule.season[0], rule.season[1], true)) return false;
  if (rule.times && !rule.times.some(([a, b]) => inRange(t.hm, a, b, false))) return false;
  if (rule.zones && !rule.zones.includes(zoneType)) return false;
  if (rule.exclude_zones && rule.exclude_zones.includes(zoneType)) return false;
  return true;
}

export function evaluateRules(rulebook, sound, time, zoneType) {
  const t = istParts(time);
  const rule = rulebook.rules.find((r) => matches(r, sound, t, zoneType));
  return rule ? { verdict: rule.verdict, ruleId: rule.id } : { verdict: 'ALLOWED', ruleId: null };
}

// The sounds that are banned right now. Empty list = microphone must be off.
export function activeClasses(rulebook, time, zoneType) {
  return SOUNDS.filter((s) => evaluateRules(rulebook, s, time, zoneType).verdict === 'ALERT');
}
