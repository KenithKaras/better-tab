// @ts-check
// URL safety classification for bookmarks and links.

export function classifyUrl(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return null; }
  const proto = u.protocol.toLowerCase();
  if (proto === 'javascript:' || proto === 'data:' || proto === 'vbscript:') return null;
  if (proto === 'http:' || proto === 'https:' || proto === 'ftp:' || proto === 'file:') {
    return { kind: 'web', href: u.href };
  }
  if (proto === 'chrome:') return { kind: 'chrome', href: u.href };
  return null;
}

export function fallbackTitle(href) {
  try {
    const u = new URL(href);
    return u.hostname ? u.hostname.replace(/^www\./, '') : href;
  } catch {
    return href;
  }
}
