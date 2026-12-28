export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export const logo = '<svg class="logo" viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect width="32" height="32" rx="9" fill="currentColor"/><path d="M8 7v17h13M8 15h6m1 0 3 3 7-9" stroke="var(--on-brand)" stroke-width="2.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const face = `<svg aria-hidden="true" viewBox="0 0 52 52" class="face">
<path fill="#ffad64" stroke="#572b1c" stroke-width="1.65" stroke-linejoin="round" d="M24 8C29-1 37 3 37 13c9-4 14 4 7 12 10 3 8 13-3 13 3 10-6 14-14 6-6 9-15 5-14-5C1 41-2 31 8 25 0 18 6 11 16 13c-1-9 6-12 8-5Z"/>
<g fill="none" stroke="#512817" stroke-width="2.4" stroke-linecap="round" transform="rotate(-8 26 26)">
<path d="M19 22v4m14-4v4m-12 5q5 5 10 0"/><path stroke="#dd5a30" d="M14 29h2m20 0h2"/>
</g></svg>`;

export function coach(content: string): string {
  return `<div class="coach-line">${face}<div class="bubble">${content}</div></div>`;
}
