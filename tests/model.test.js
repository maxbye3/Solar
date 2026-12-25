import test from 'node:test';
import assert from 'node:assert/strict';
import { dcDate, exposureTimes, sessionPatch, validSession, weatherSnapshot, weatherLabel } from '../model.js';
const session = (id = 'one', percent = 20, minutes = 120) => ({ id, percent, minutes, date:'2026-12-15', completedAt:Date.parse('2026-12-15T18:00:00Z'), weather:null });
function merge(target, patch) {
  for (const [key, value] of Object.entries(patch || {})) {
    if (value && typeof value === 'object' && !Array.isArray(value)) target[key] = merge(target[key] || {}, value);
    else target[key] = value;
  }
  return target;
}
test('cumulative sessions deduplicate retries and preserve calendar fields', () => {
  const data = { stamps:{kanji:{'2026-12-15':true}}, dailyCounts:{'2026-12-15':{kanji:8}}, capsules:{bestStreak:14}, journalEntries:{'2026-12-14':'Keep'} };
  const described = { ...session(), description: 'Panel flat on the patio' };
  merge(data, sessionPatch(data, described));
  assert.equal(data.solarSessions.one.description, described.description);
  assert.equal(sessionPatch(data, described), null);
  assert.throws(() => sessionPatch(data, { ...described, description: 'Panel on the roof' }), /changed/);
  merge(data, sessionPatch(data, session('two', 95, 30)));
  assert.deepEqual(data.dailyCounts['2026-12-15'], { kanji:8, solarPercent:115, solarMinutes:150, solarSessions:2 });
  assert.equal(data.stamps.solar['2026-12-15'], true);
  assert.equal(data.stamps.kanji['2026-12-15'], true);
  assert.equal(data.capsules.bestStreak, 14);
  assert.equal(data.journalEntries['2026-12-14'], 'Keep');
  assert.throws(() => sessionPatch(data, { ...described, percent: 30 }), /changed/);
});
test('zero gain is valid, invalid values are rejected, and days stay separate', () => {
  assert.equal(validSession(session('zero', 0)), true);
  for (const patch of [{percent:-1},{percent:101},{percent:20.5},{minutes:0},{minutes:1441},{minutes:1.5},{date:'2026-12-16'},{id:'bad.id'},{id:undefined},{completedAt:NaN}]) {
    assert.throws(() => sessionPatch({}, {...session(), ...patch}), /Invalid/);
  }
  const data = merge({}, sessionPatch({}, session()));
  const next = {...session('next'), date:'2026-12-16', completedAt:Date.parse('2026-12-16T18:00:00Z')};
  merge(data, sessionPatch(data, next));
  assert.equal(data.dailyCounts['2026-12-15'].solarPercent,20);
  assert.equal(data.dailyCounts['2026-12-16'].solarMinutes,120);
});
test('DC dates use Eastern time through midnight and DST', () => {
  assert.equal(dcDate(Date.parse('2026-12-16T04:59:00Z')), '2026-12-15');
  assert.equal(dcDate(Date.parse('2026-12-16T05:00:00Z')), '2026-12-16');
  assert.equal(dcDate(Date.parse('2026-07-16T03:59:00Z')), '2026-07-15');
  assert.equal(dcDate(Date.parse('2026-07-16T04:00:00Z')), '2026-07-16');
});
test('weather retains the actual observation, labels overcast rain, and rejects stale or incomplete data', () => {
  const now = Date.parse('2026-12-15T18:00:00Z');
  const response = {current:{time:now/1000,interval:900,temperature_2m:15.5,weather_code:63,cloud_cover:100,precipitation:.9}};
  const weather = weatherSnapshot(response, now);
  assert.equal(weatherLabel(weather), 'Overcast · Rain');
  assert.equal(weather.observedAt,now); assert.equal(weather.precipitation,.9);
  assert.throws(() => weatherSnapshot(response,now+31*60000));
  assert.throws(() => weatherSnapshot({current:{...response.current,cloud_cover:null}},now));
  assert.equal(weatherLabel(null),'Weather unavailable');
});

test('clock times preserve exact minutes and use the DC finish date for overnight sessions', () => {
  const now = Date.parse('2026-12-16T06:00:00Z');
  assert.deepEqual(exposureTimes('23:47', '00:13', now), {
    startedAt: Date.parse('2026-12-16T04:47:00Z'),
    completedAt: Date.parse('2026-12-16T05:13:00Z'),
    date: '2026-12-16',
    minutes: 26,
  });
  assert.equal(exposureTimes('16:12', '16:45', now).date, '2026-12-15');
  assert.equal(exposureTimes('00:10', '00:10', now), null);
  assert.equal(exposureTimes('', '00:10', now), null);
});

test('elapsed minutes account for DC daylight saving transitions', () => {
  const spring = Date.parse('2026-03-08T09:00:00Z');
  assert.equal(exposureTimes('01:45', '03:15', spring).minutes, 30);
  assert.equal(exposureTimes('02:30', '03:15', spring), null);
  const fall = Date.parse('2026-11-01T09:00:00Z');
  assert.equal(exposureTimes('00:45', '01:15', fall).minutes, 90);
});

test('Cape Town times cross local midnight while calendar totals use the DC finish date', () => {
  const now = Date.parse('2026-12-16T00:00:00Z');
  assert.deepEqual(exposureTimes('23:30', '00:30', now, 'Africa/Johannesburg'), {
    startedAt: Date.parse('2026-12-15T21:30:00Z'),
    completedAt: Date.parse('2026-12-15T22:30:00Z'),
    date: '2026-12-15',
    minutes: 60,
  });
});
