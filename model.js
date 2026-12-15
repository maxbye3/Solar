export const TIMEZONE = 'America/New_York';
export function dcDate(at = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(at);
  const get = key => parts.find(part => part.type === key).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function validSession(session) {
  return session && typeof session.id === 'string' && /^[\w-]{1,80}$/.test(session.id) && Number.isSafeInteger(session.completedAt) && session.completedAt > 0
    && session.date === dcDate(session.completedAt)
    && Number.isInteger(session.percent) && session.percent >= 0 && session.percent <= 100
    && Number.isInteger(session.minutes) && session.minutes > 0 && session.minutes <= 1440;
}
export function daySessions(data, date) {
  return Object.values(data.solarSessions || {}).filter(session => validSession(session) && session.date === date)
    .sort((a, b) => b.completedAt - a.completedAt);
}
export function sessionPatch(data, session) {
  if (!validSession(session)) throw new Error('Invalid charging session.');
  const existing = data.solarSessions?.[session.id];
  if (existing) {
    if (['date', 'completedAt', 'percent', 'minutes'].some(key => existing[key] !== session[key])) throw new Error('Session changed.');
    return null;
  }
  const sessions = [...daySessions(data, session.date), session];
  return {
    solarSessions: { [session.id]: session },
    stamps: { solar: { [session.date]: true } },
    dailyCounts: { [session.date]: {
      solarPercent: sessions.reduce((sum, item) => sum + item.percent, 0),
      solarMinutes: sessions.reduce((sum, item) => sum + item.minutes, 0),
      solarSessions: sessions.length,
    } },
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
