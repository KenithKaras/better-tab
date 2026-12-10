// Keeps Chrome's extensions page free of false alarms.
//
// chrome://extensions lists everything an extension logs at warning or error level, and every
// promise that fails without a .catch(), as an "error". Most failures here are expected and
// already handled (a site with no icon, an offline weather check, a retry that then worked), so:
//
//  1. Handled failures are logged with note(), at the console's Verbose level only. Never use
//     console.warn / console.error for something the page already deals with.
//  2. A failed request that slipped past a .catch() (aborted, offline, blocked) is caught here and
//     noted the same way, instead of showing up as "Uncaught (in promise)". Real bugs still show.
//
// Imported first by app.js and engine.js.

import { uiAlert } from './ui-dialog.js';

export const note = (...args) => console.debug('[BetterTab]', ...args);

const EXPECTED = /abort|network|failed to fetch|load failed|timed? ?out|decode|not ?allowed|offline/i;
const expected = (reason) => reason?.name === 'AbortError' || EXPECTED.test(`${reason?.name || ''} ${reason?.message || reason || ''}`);

const QUOTA = /quota/i;
export const isQuotaError = (reason) => (
  reason?.name === 'QuotaExceededError'
  || reason?.name === 'NS_ERROR_DOM_QUOTA_REACHED'
  || QUOTA.test(`${reason?.name || ''} ${reason?.message || reason || ''}`)
);

let quotaAlerted = false;
export function notifyQuotaFull() {
  if (quotaAlerted) return;
  quotaAlerted = true;
  const show = () => uiAlert({ title: 'Storage full', message: "Storage is full, some changes weren't saved" });
  if (document.body) show();
  else addEventListener('DOMContentLoaded', show, { once: true });
}

if (typeof addEventListener === 'function') {
  addEventListener('unhandledrejection', (e) => {
    if (isQuotaError(e.reason)) {
      notifyQuotaFull();
      return;
    }
    if (!expected(e.reason)) return;
    e.preventDefault();
    note('ignored a failed request:', e.reason);
  });
}
