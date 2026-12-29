export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

// Match the activity bar mark. All panel icons inherit the editor foreground.
export const logo = `<svg class="logo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
<path d="m12 2 9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5v5l-4.5 2.6L7.5 14.5v-5l4.5-2.6"/>
</svg>`;

const symbols = {
  profile: '<circle cx="8" cy="5" r="3"/><path d="M2.5 14c0-5.7 11-5.7 11 0"/>',
  settings: '<circle cx="8" cy="8" r="2.3"/><path d="M6.6 1.3h2.8l.4 1.8 1.6.9 1.8-.5 1.4 2.4-1.4 1.3v1.6l1.4 1.3-1.4 2.4-1.8-.5-1.6.9-.4 1.8H6.6l-.4-1.8-1.6-.9-1.8.5-1.4-2.4 1.4-1.3V7.2L1.4 5.9l1.4-2.4 1.8.5 1.6-.9Z"/>',
  file: '<path d="M3 1.5h6l4 4v9H3zM9 2v4h3.5"/>',
  error: '<circle cx="8" cy="8" r="6.5"/><path d="m5.6 5.6 4.8 4.8m0-4.8-4.8 4.8"/>',
  check: '<path d="m2 8 4 4 8-9"/>',
  down: '<path d="m4 6 4 4 4-4"/>',
};
export function icon(name: keyof typeof symbols): string {
  return `<svg class="icon ${name}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${symbols[name]}</svg>`;
}

export function coach(content: string): string {
  return `<div class="coach-line"><div class="bubble">${content}</div></div>`;
}
