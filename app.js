import { dcDate, daySessions, duration, weatherLabel, weatherSnapshot, validSession, TIMEZONE } from './model.js';

const $ = id => document.getElementById(id);
const pendingKey = 'solar-pending-session-v1';
let data = {}, weather = null, weatherBusy = false, cloud, saving = false;
let state = { signedIn: false, ready: false, busy: false, online: navigator.onLine, message: 'Connecting…' };
let pending;
try { const saved = JSON.parse(localStorage.getItem(pendingKey)); if (validSession(saved)) pending = saved; } catch { /* Keep the form available if browser storage is blocked. */ }
const time = at => new Intl.DateTimeFormat('en-US', { timeZone: TIMEZONE, hour: 'numeric', minute: '2-digit' }).format(at);
function renderControls() {
  const button = $('save-session');
  button.disabled = saving || state.busy || !cloud || !state.online;
  button.textContent = saving || state.busy ? 'Saving…' : !state.signedIn ? 'Sign in to save' : !state.ready ? 'Reconnect' : pending ? 'Retry session' : 'Save session';
  $('owner-login').textContent = state.signedIn ? 'sign out' : 'I am max';
  $('owner-login').disabled = saving || state.busy || !cloud;
  $('cloud-status').textContent = state.message;
  for (const input of document.querySelectorAll('#session-form input, [data-minutes]')) input.disabled = saving || Boolean(pending);
}
function renderData() {
  const today = dcDate(), sessions = daySessions(data, today);
  $('today-card').hidden = !state.ready;
  $('today-date').textContent = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, day: 'numeric', month: 'short' }).format(Date.now());
  $('today-charge').textContent = sessions.reduce((sum, item) => sum + item.percent, 0) + '%';
  $('today-duration').textContent = `${duration(sessions.reduce((sum, item) => sum + item.minutes, 0))} · ${sessions.length} session${sessions.length === 1 ? '' : 's'}`;
  $('sessions').replaceChildren(...sessions.map(session => {
    const li = document.createElement('li'), value = document.createElement('strong'), stamp = document.createElement('span'), detail = document.createElement('small');
    value.textContent = `${session.percent}% · ${duration(session.minutes)}`;
    stamp.textContent = time(session.completedAt);
    detail.textContent = session.weather ? `${weatherLabel(session.weather)} · ${session.weather.cloud}% cloud` : 'Weather unavailable';
    li.append(value, stamp, detail); return li;
  }));
}
function restorePending() {
  if (!pending) return;
  $('charge').value = pending.percent;
  $('hours').value = Math.floor(pending.minutes / 60);
  $('minutes').value = pending.minutes % 60;
  $('save-status').textContent = 'Session awaiting confirmation.';
}
async function savePending() {
  if (!pending || saving || !state.signedIn || !state.ready || !state.online || !cloud) return;
  saving = true; renderControls();
  try {
    if (await cloud.save(pending)) {
      pending = undefined;
      try { localStorage.removeItem(pendingKey); } catch { /* A server-confirmed session remains idempotent on retry. */ }
      $('session-form').reset(); updatePresets();
      $('save-status').textContent = 'Saved to calendar.';
    } else $('save-status').textContent = 'Session kept. Retry to confirm the save.';
  } finally { saving = false; renderControls(); }
}
function updatePresets() {
  const minutes = Number($('hours').value) * 60 + Number($('minutes').value);
  for (const button of document.querySelectorAll('[data-minutes]')) button.setAttribute('aria-pressed', String(Number(button.dataset.minutes) === minutes));
  $('minutes').setCustomValidity('');
}
for (const button of document.querySelectorAll('[data-minutes]')) button.addEventListener('click', () => {
  const minutes = Number(button.dataset.minutes);
  $('hours').value = Math.floor(minutes / 60); $('minutes').value = minutes % 60; updatePresets();
});
for (const input of [$('hours'), $('minutes')]) input.addEventListener('input', updatePresets);
$('session-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!cloud || saving) return;
  if (!pending) {
    const minutes = Number($('hours').value) * 60 + Number($('minutes').value);
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) { $('minutes').setCustomValidity('Enter an exposure from 1 minute to 24 hours.'); $('minutes').reportValidity(); return; }
    const completedAt = Date.now();
    pending = { id: crypto.randomUUID(), completedAt, date: dcDate(completedAt), percent: Number($('charge').value), minutes,
      weather: weather && Math.abs(completedAt - weather.observedAt) <= 30 * 60000 ? { ...weather } : null };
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
    const params = new URLSearchParams({ latitude:'38.9072', longitude:'-77.0369', current:'temperature_2m,weather_code,cloud_cover,precipitation', timezone:TIMEZONE, timeformat:'unixtime', forecast_days:'1' });
    const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal: AbortSignal.timeout(12000), cache: 'no-store' });
    if (!response.ok) throw new Error('Weather unavailable');
    weather = weatherSnapshot(await response.json());
    $('weather-condition').textContent = weatherLabel(weather);
    $('weather-detail').textContent = `${Math.round(weather.temperature)}°C · ${weather.cloud}% cloud · ${weather.precipitation} mm precipitation`;
    $('weather-time').textContent = `Updated ${time(weather.observedAt)} DC`;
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
    const { connectCloud } = await import('./cloud.js');
    cloud = connectCloud({ onData(value) { data = value; renderData(); }, onStatus(value) {
      state = value; renderControls(); renderData();
      if (pending && state.signedIn && state.ready && state.online && !state.busy) queueMicrotask(savePending);
    } });
    renderControls();
  } catch { $('cloud-status').textContent = 'Could not connect. Reload to retry.'; }
}
void loadCloud();
