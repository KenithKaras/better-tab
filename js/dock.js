// @ts-check
// Dock helpers, popular app catalog, and width-glide / arrow-overflow helpers.

export const POP_KEY = 'popicons';
export const POP_TTL = 1000 * 60 * 60 * 24 * 14;

/** @param {string} u */
export const hostOf = (u) => {
  try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; }
};

/** @param {any} v */
export const popFresh = (v) => !!v && Date.now() - (v.at || 0) < POP_TTL && (v.icon?.kind === 'remote' || !!v.bare);

/** @param {any} ic */
export const popSrc = (ic) => (ic?.kind === 'remote' ? ic.url : ic?.dataUrl || '');

export const POPULAR = {
  chill: [
    ['YouTube', 'https://www.youtube.com/'], ['Netflix', 'https://www.netflix.com/'], ['Prime Video', 'https://www.primevideo.com/'],
    ['Spotify', 'https://open.spotify.com/'], ['Instagram', 'https://www.instagram.com/'], ['WhatsApp', 'https://web.whatsapp.com/'],
    ['YouTube Music', 'https://music.youtube.com/'], ['X', 'https://x.com/'], ['Reddit', 'https://www.reddit.com/'],
    ['Twitch', 'https://www.twitch.tv/'], ['Disney+', 'https://www.disneyplus.com/'], ['JioHotstar', 'https://www.hotstar.com/'],
    ['Crunchyroll', 'https://www.crunchyroll.com/'], ['Apple TV', 'https://tv.apple.com/'], ['Pinterest', 'https://www.pinterest.com/'],
  ],
  work: [
    ['Gmail', 'https://mail.google.com/'], ['Calendar', 'https://calendar.google.com/'], ['Drive', 'https://drive.google.com/'],
    ['Docs', 'https://docs.google.com/'], ['Sheets', 'https://sheets.google.com/'], ['Notion', 'https://www.notion.so/'],
    ['Slack', 'https://app.slack.com/'], ['GitHub', 'https://github.com/'], ['Figma', 'https://www.figma.com/'],
    ['Claude', 'https://claude.ai/'], ['ChatGPT', 'https://chatgpt.com/'], ['LinkedIn', 'https://www.linkedin.com/'],
    ['Outlook', 'https://outlook.office.com/'], ['Teams', 'https://teams.microsoft.com/'], ['Zoom', 'https://app.zoom.us/'],
    ['Canva', 'https://www.canva.com/'], ['Trello', 'https://trello.com/'],
    ['Google Meet', 'https://meet.google.com/'], ['Gemini', 'https://gemini.google.com/'], ['Perplexity', 'https://www.perplexity.ai/'],
    ['Jira', 'https://www.atlassian.com/software/jira'], ['Asana', 'https://app.asana.com/'], ['Linear', 'https://linear.app/'],
    ['Miro', 'https://miro.com/'], ['Dropbox', 'https://www.dropbox.com/'], ['Airtable', 'https://airtable.com/'],
    ['ClickUp', 'https://app.clickup.com/'], ['Google Keep', 'https://keep.google.com/'], ['Microsoft 365', 'https://www.office.com/'],
    ['Stack Overflow', 'https://stackoverflow.com/'], ['Discord', 'https://discord.com/app'], ['Todoist', 'https://app.todoist.com/'],
  ],
};

/**
 * Update horizontal overflow masks on the dock.
 * @param {HTMLElement} dock
 * @param {HTMLElement} track
 */
export function updateDockArrows(dock, track) {
  const max = track.scrollWidth - track.clientWidth;
  dock.classList.toggle('overflow-l', track.scrollLeft > 4);
  dock.classList.toggle('overflow-r', track.scrollLeft < max - 4);
}
