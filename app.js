import { clockAt, dateAt, exposureTimes, savedSessions, duration, weatherLabel, weatherSnapshot, validSession } from './model.js?v=4';

const $ = id => document.getElementById(id);
const pendingKey = 'solar-pending-session-v1';
const weatherLocation = { latitude: '-33.9249', longitude: '18.4241', timezone: 'Africa/Johannesburg' };
const weatherTime = new Intl.DateTimeFormat('en-ZA', { timeZone: weatherLocation.timezone, hour: '2-digit', minute: '2-digit' });
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const sessionTime = new Intl.DateTimeFormat('en-US', { timeZone: localZone, hour: 'numeric', minute: '2-digit' });
let data = {}, weather = null, weatherBusy = false, cloud, saving = false;
let selectedDate, editing;
let changing = false;
let state = { signedIn: false, ready: false, busy: false, online: navigator.onLine, message: 'Connecting…' };
let pending;
try { const saved = JSON.parse(localStorage.getItem(pendingKey)); if (validSession(saved)) pending = saved; } catch { /* Keep the form available if browser storage is blocked. */ }
function canChange() {
  return cloud && state.signedIn && state.ready && state.online && !state.busy && !saving && !pending && !changing;
}
function renderControls() {
  const button = $('save-session');
  button.disabled = changing || saving || state.busy || !cloud || !state.online;
  button.textContent = saving || state.busy ? 'Saving…' : !state.signedIn ? 'Sign in to save' : !state.ready ? 'Reconnect' : pending ? 'Retry session' : 'Save session';
  $('owner-login').textContent = state.signedIn ? 'sign out' : 'I am max';
  $('owner-login').disabled = saving || state.busy || !cloud;
  $('cloud-status').textContent = state.message;
  $('edit-fields').disabled = changing;
  $('save-edit').disabled = !canChange();
  $('cancel-edit').disabled = changing;
  for (const action of $('sessions').querySelectorAll('button')) action.disabled = !canChange();
  for (const input of document.querySelectorAll('#session-form input')) input.disabled = saving || Boolean(pending);
}
function renderData() {
  const today = dateAt(Date.now(), localZone);
  const allSessions = savedSessions(data);
  const latest = allSessions[0];
  const date = selectedDate || (latest ? dateAt(latest.completedAt, localZone) : today);
  const sessions = allSessions.filter(session => dateAt(session.completedAt, localZone) === date);
  $('today-card').hidden = !state.ready;
  $('today-title').textContent = date === today ? 'Today' : 'Sessions';
  $('session-date').value = date;
  $('session-date').max = today;
  $('today-charge').textContent = sessions.reduce((sum, item) => sum + item.percent, 0) + '%';
  $('today-duration').textContent = `${duration(sessions.reduce((sum, item) => sum + item.minutes, 0))} · ${sessions.length} session${sessions.length === 1 ? '' : 's'}`;
  $('sessions').replaceChildren(...sessions.map(session => {
    const li = document.createElement('li'), value = document.createElement('strong'), stamp = document.createElement('span'), detail = document.createElement('small');
    value.textContent = `${session.percent}% · ${duration(session.minutes)}`;
    stamp.textContent = session.startedAt === undefined
      ? sessionTime.format(session.completedAt) : `${sessionTime.format(session.startedAt)}–${sessionTime.format(session.completedAt)}`;
    detail.textContent = session.weather ? `${weatherLabel(session.weather)} · ${session.weather.cloud}% cloud` : 'Weather unavailable';
    li.append(value, stamp);
    if (session.description) {
      const description = document.createElement('p');
      description.textContent = session.description;
      li.append(description);
    }
    li.append(detail);
    if (state.signedIn) {
      const actions = document.createElement('div');
      actions.className = 'session-actions';
      for (const [label, action, handler] of [['Edit', 'edit', openEdit], ['Delete', 'delete', deleteSession]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.dataset.action = action;
        button.disabled = !canChange();
        button.addEventListener('click', () => handler(session));
        actions.append(button);
      }
      li.append(actions);
    }
    return li;
  }));
}
$('session-date').addEventListener('change', event => {
  if (event.target.validity.valid) selectedDate = event.target.value;
  renderData();
});
function openEdit(session) {
  if (!canChange()) return;
  editing = session;
  $('edit-charge').value = session.percent;
  $('edit-date').value = dateAt(session.completedAt, localZone);
  $('edit-date').max = dateAt(Date.now(), localZone);
  $('edit-start').value = clockAt(session.startedAt ?? session.completedAt - session.minutes * 60_000, localZone);
  $('edit-finish').value = clockAt(session.completedAt, localZone);
  $('edit-description').value = session.description ?? '';
  $('edit-finish').setCustomValidity('');
  $('edit-feedback').textContent = '';
  $('edit-session').showModal();
}
$('cancel-edit').addEventListener('click', () => $('edit-session').close());
$('edit-session').addEventListener('cancel', event => { if (changing) event.preventDefault(); });
for (const id of ['edit-date', 'edit-start', 'edit-finish']) {
  $(id).addEventListener('input', () => $('edit-finish').setCustomValidity(''));
}
async function changeSession(original, replacement) {
  changing = true; renderControls();
  try {
    return await cloud.change(original, replacement);
  } finally { changing = false; renderControls(); }
}
$('edit-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!canChange() || !editing) return;
  const original = editing;
  const date = $('edit-date').value;
  const start = $('edit-start').value;
  const finish = $('edit-finish');
  const originalStart = original.startedAt ?? original.completedAt - original.minutes * 60_000;
  const timesUnchanged = date === dateAt(original.completedAt, localZone)
    && start === clockAt(originalStart, localZone) && finish.value === clockAt(original.completedAt, localZone);
  const exposure = timesUnchanged ? {} : exposureTimes(start, finish.value, Date.now(), localZone, date);
  if (!exposure) {
    finish.setCustomValidity('Enter valid times for a completed exposure up to 24 hours.');
    finish.reportValidity();
    return;
  }
  const replacement = { ...original, ...exposure, percent: Number($('edit-charge').value),
    description: $('edit-description').value.trim() };
  if (!await changeSession(original, replacement)) {
    $('edit-feedback').textContent = state.message || 'Could not confirm the edit. Try again.';
    return;
  }
  selectedDate = dateAt(replacement.completedAt, localZone);
  $('edit-session').close();
  renderData();
  $('session-feedback').textContent = 'Session updated.';
});
async function deleteSession(session) {
  if (!canChange() || !window.confirm('Delete this charging session?')) return;
  $('session-feedback').textContent = await changeSession(session, null)
    ? 'Session deleted.' : state.message || 'Could not confirm deletion. Try again.';
}
function restorePending() {
  if (!pending) return;
  $('charge').value = pending.percent;
  $('start-time').value = clockAt(pending.startedAt ?? pending.completedAt - pending.minutes * 60_000, localZone);
  $('finish-time').value = clockAt(pending.completedAt, localZone);
  $('description').value = pending.description ?? '';
  $('save-status').textContent = 'Session awaiting confirmation.';
}
async function savePending() {
  if (!pending || saving || !state.signedIn || !state.ready || !state.online || !cloud) return;
  saving = true; renderControls();
  try {
    if (await cloud.save(pending)) {
      selectedDate = dateAt(pending.completedAt, localZone);
      pending = undefined;
      try { localStorage.removeItem(pendingKey); } catch { /* A server-confirmed session remains idempotent on retry. */ }
      $('session-form').reset();
      renderData();
      $('save-status').textContent = 'Saved to calendar.';
    } else $('save-status').textContent = 'Session kept. Retry to confirm the save.';
  } finally { saving = false; renderControls(); }
}
for (const input of [$('start-time'), $('finish-time')]) {
  input.addEventListener('input', () => $('finish-time').setCustomValidity(''));
}
$('session-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!cloud || saving) return;
  if (!pending) {
    const now = Date.now();
    const finish = $('finish-time');
    const exposure = exposureTimes($('start-time').value, finish.value, now, localZone);
    if (!exposure) {
      finish.setCustomValidity('Enter different, valid start and finish times for an exposure up to 24 hours.');
      finish.reportValidity();
      return;
    }
    const description = $('description').value.trim();
    pending = { id: crypto.randomUUID(), ...exposure, percent: Number($('charge').value),
      ...(description ? { description } : {}),
      weather: weather && Math.abs(now - weather.observedAt) <= 30 * 60000 ? { ...weather } : null };
    try { localStorage.setItem(pendingKey, JSON.stringify(pending)); } catch { /* The open form still retains the pending session. */ }
  }
  renderControls();
  if (!state.signedIn || !state.ready) await cloud.login();
  await savePending();
});
$('owner-login').addEventListener('click', () => state.signedIn ? cloud?.logout() : cloud?.login());
async function refreshWeather() {
  if (weatherBusy) return;
  weatherBusy = true; $('refresh-weather').disabled = true;
  try {
    const params = new URLSearchParams({ ...weatherLocation, current:'temperature_2m,weather_code,cloud_cover,precipitation', timeformat:'unixtime', forecast_days:'1' });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(12000), cache: 'no-store' });
    if (!response.ok) throw new Error('Weather unavailable');
    weather = weatherSnapshot(await response.json());
    $('weather-condition').textContent = weatherLabel(weather);
    $('weather-detail').textContent = `${Math.round(weather.temperature)}°C · ${weather.cloud}% cloud · ${weather.precipitation} mm precipitation`;
    $('weather-time').textContent = `Updated ${weatherTime.format(weather.observedAt)} SAST`;
  } catch {
    weather = null; $('weather-condition').textContent = 'Weather unavailable';
    $('weather-detail').textContent = ''; $('weather-time').textContent = '';
  } finally { weatherBusy = false; $('refresh-weather').disabled = false; }
}
$('refresh-weather').addEventListener('click', refreshWeather);
window.addEventListener('focus', () => { renderData(); if (!weather || Date.now() - weather.observedAt > 10 * 60000) void refreshWeather(); });
window.addEventListener('online', () => void refreshWeather());
setInterval(() => { renderData(); if (!document.hidden) void refreshWeather(); }, 10 * 60000);
restorePending(); renderControls(); void refreshWeather();
async function loadCloud() {
  try {
    const { connectCloud } = await import('./cloud.js?v=4');
    cloud = connectCloud({ onData(value) { data = value; renderData(); }, onStatus(value) {
      state = value; renderControls(); renderData();
      if (pending && state.signedIn && state.ready && state.online && !state.busy) queueMicrotask(savePending);
    } });
    renderControls();
  } catch { $('cloud-status').textContent = 'Could not connect. Reload to retry.'; }
}
void loadCloud();
