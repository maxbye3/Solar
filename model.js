export const TIMEZONE = 'America/New_York';
export function dateAt(at, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = key => parts.find(part => part.type === key).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function dcDate(at = Date.now()) {
  return dateAt(at, TIMEZONE);
}
const minute = 60_000;
const day = 1440 * minute;

export function clockAt(at, timeZone) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(at);
}

function previousDate(date) {
  return new Date(Date.parse(date) - day).toISOString().slice(0, 10);
}

function clockInstants(date, value, timeZone) {
  const wallTime = Date.parse(`${date}T${value}Z`);
  // Check the offsets on both sides of the date to cover DST transitions.
  return [...new Set([wallTime - day, wallTime + day].map(sample => {
    const wallSample = Date.parse(`${dateAt(sample, timeZone)}T${clockAt(sample, timeZone)}Z`);
    return wallTime + sample - wallSample;
  }))].filter(at => dateAt(at, timeZone) === date && clockAt(at, timeZone) === value).sort((a, b) => b - a);
}

export function exposureTimes(start, finish, now = Date.now(), timeZone = TIMEZONE, finishDate) {
  const clockValue = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!clockValue.test(start) || !clockValue.test(finish) || start === finish) return null;
  const today = dateAt(now, timeZone);
  const todayFinishes = clockInstants(finishDate ?? today, finish, timeZone);
  const completedAt = todayFinishes.find(at => at <= now)
    ?? (!finishDate && finish > clockAt(now, timeZone) ? clockInstants(previousDate(today), finish, timeZone)[0] : undefined);
  if (completedAt === undefined) return null;

  const date = dateAt(completedAt, timeZone);
  const startDate = start > finish ? previousDate(date) : date;
  const startedAt = clockInstants(date, start, timeZone).find(at => at < completedAt)
    ?? (startDate !== date ? clockInstants(startDate, start, timeZone)[0] : undefined);
  const minutes = (completedAt - startedAt) / minute;
  return minutes > 0 && minutes <= 1440 ? { startedAt, completedAt, date: dcDate(completedAt), minutes } : null;
}

export function validSession(session) {
  return session && typeof session.id === 'string' && /^[\w-]{1,80}$/.test(session.id) && Number.isSafeInteger(session.completedAt) && session.completedAt > 0
    && session.date === dcDate(session.completedAt)
    && Number.isInteger(session.percent) && session.percent >= 0 && session.percent <= 100
    && Number.isInteger(session.minutes) && session.minutes > 0 && session.minutes <= 1440
    && (session.description === undefined || (typeof session.description === 'string' && session.description.length <= 500))
    && (session.startedAt === undefined || (Number.isSafeInteger(session.startedAt) && session.startedAt > 0
      && session.completedAt - session.startedAt === session.minutes * minute));
}
export function savedSessions(data) {
  return Object.values(data.solarSessions || {}).filter(validSession)
    .sort((a, b) => b.completedAt - a.completedAt);
}
export function sameSession(a, b) {
  return Boolean(a && b && ['id', 'date', 'startedAt', 'completedAt', 'percent', 'minutes', 'description']
    .every(key => a[key] === b[key]));
}

function sessionTotals(sessions) {
  return {
    solarPercent: sessions.reduce((sum, item) => sum + item.percent, 0),
    solarMinutes: sessions.reduce((sum, item) => sum + item.minutes, 0),
    solarSessions: sessions.length,
  };
}

export function sessionPatch(data, session) {
  if (!validSession(session)) throw new Error('Invalid charging session.');
  const existing = data.solarSessions?.[session.id];
  if (existing) {
    if (!sameSession(existing, session)) throw new Error('Session changed.');
    return null;
  }
  const sessions = [...savedSessions(data).filter(item => item.date === session.date), session];
  return {
    solarSessions: { [session.id]: session },
    stamps: { solar: { [session.date]: true } },
    dailyCounts: { [session.date]: sessionTotals(sessions) },
  };
}

export function sessionChangePatch(data, original, replacement, deleted) {
  if (!validSession(original) || (replacement && (!validSession(replacement) || replacement.id !== original.id))) {
    throw new Error('Invalid charging session.');
  }
  const current = data.solarSessions?.[original.id];
  if (replacement ? sameSession(current, replacement) : !current) return null;
  if (!sameSession(current, original)) throw new Error('Session changed.');

  const remaining = savedSessions(data).filter(item => item.id !== original.id);
  if (replacement) remaining.push(replacement);
  const stamps = {}, dailyCounts = {};
  for (const date of new Set([original.date, replacement?.date ?? original.date])) {
    const sessions = remaining.filter(item => item.date === date);
    stamps[date] = sessions.length ? true : deleted;
    dailyCounts[date] = sessionTotals(sessions);
  }
  return {
    solarSessions: { [original.id]: replacement ?? deleted },
    stamps: { solar: stamps },
    dailyCounts,
  };
}
export function duration(minutes) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return [hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ') || '0 min';
}
export function weatherLabel(weather) {
  if (!weather) return 'Weather unavailable';
  const code = weather.code;
  const condition = code >= 95 ? 'Thunderstorm' : code >= 85 ? 'Snow showers' : code >= 80 ? 'Rain showers'
    : code >= 71 ? 'Snow' : code >= 66 ? 'Freezing rain' : code >= 61 ? 'Rain' : code >= 56 ? 'Freezing drizzle'
    : code >= 51 ? 'Drizzle' : code >= 45 ? 'Fog' : code === 3 ? 'Overcast' : code === 2 ? 'Partly cloudy' : code === 1 ? 'Mostly clear' : 'Clear';
  return `${weather.cloud >= 90 && !['Overcast', 'Clear', 'Mostly clear', 'Partly cloudy'].includes(condition) ? 'Overcast · ' : ''}${condition}`;
}
export function weatherSnapshot(response, now = Date.now()) {
  const current = response?.current;
  if (!current || !['time','temperature_2m','weather_code','cloud_cover','precipitation'].every(key => Number.isFinite(current[key]))
    || Math.abs(now - current.time * 1000) > 30 * 60000 || current.cloud_cover < 0 || current.cloud_cover > 100 || current.precipitation < 0) throw new Error('Weather unavailable');
  return { source: 'Open-Meteo', observedAt: current.time * 1000, temperature: current.temperature_2m, code: current.weather_code, cloud: current.cloud_cover, precipitation: current.precipitation, intervalSeconds: current.interval || 900 };
}
