// @ts-check
import { normalizeBlockedHost, stopFocus } from './focus.js';
import { note } from './quiet-errors.js';

const siteMsg = document.getElementById('siteMsg');
const timeLeft = document.getElementById('timeLeft');
const timeSub = document.getElementById('timeSub');
const endBtn = document.getElementById('endBtn');

const params = new URLSearchParams(location.search);
const site = normalizeBlockedHost(params.get('site'));

if (siteMsg) {
  siteMsg.textContent = '';
  if (site) {
    const strong = document.createElement('strong');
    strong.textContent = site;
    siteMsg.append(strong, document.createTextNode(' is paused until your focus session finishes.'));
  } else {
    siteMsg.textContent = 'This site is paused until your focus session finishes.';
  }
}

let endsAt = 0;
let timerId = null;

function formatLeft(ms) {
  const secs = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function renderTimer() {
  if (!timeLeft || !timeSub) return;
  const rem = endsAt - Date.now();
  if (!endsAt || rem <= 0) {
    timeLeft.textContent = '00:00';
    timeSub.textContent = 'Focus session ended — you can visit this site now.';
    if (endBtn) endBtn.setAttribute('hidden', '');
    if (timerId) { clearInterval(timerId); timerId = null; }
    return;
  }
  timeLeft.textContent = formatLeft(rem);
}

async function pauseRunningPomodoro() {
  try {
    const { state } = await chrome.storage.local.get(['state']);
    if (!state?.profiles) return;
    let changed = false;
    const now = Date.now();
    for (const p of state.profiles) {
      for (const w of p.widgets || []) {
        if (w.type !== 'pomodoro') continue;
        const run = w.data?.run;
        if (run?.running && run.phase === 'focus') {
          run.left = Math.max(0, Math.round((run.endsAt - now) / 1000));
          run.running = false;
          changed = true;
        }
      }
    }
    if (changed) await chrome.storage.local.set({ state });
  } catch (err) {
    note('pauseRunningPomodoro failed', err);
  }
}

async function loadState() {
  try {
    const data = await chrome.storage.local.get(['focusEndsAt']);
    endsAt = typeof data.focusEndsAt === 'number' ? data.focusEndsAt : 0;
    if (!endsAt || endsAt <= Date.now()) {
      await stopFocus();
      endsAt = 0;
    }
    renderTimer();
    if (endsAt > Date.now() && !timerId) {
      timerId = setInterval(renderTimer, 1000);
    }
  } catch (err) {
    note('focus-blocked loadState failed', err);
  }
}

endBtn?.addEventListener('click', async () => {
  await stopFocus();
  await pauseRunningPomodoro();
  endsAt = 0;
  renderTimer();
});

loadState();
