export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}

export const logo = `<svg class="logo" viewBox="0 0 64 64" aria-hidden="true">
<path d="M7 18 30 5q2-1 4 0l23 13q2 1 2 4v23q0 2-2 3L34 61q-2 1-4 0L7 48q-2-1-2-3V22q0-3 2-4" fill="#3c3ca3"/>
<path d="M5 20 32 35v26L7 48q-2-1-2-3Z" fill="#6168ec"/>
<path d="M6 19 30 5q2-1 4 0l24 14-26 15Z" fill="#b2bbff"/>
<path d="M47 25v14l-15 9-12-7V27L6 19v27l26 15 26-15V19Z" fill="#f87545"/>
<path d="M6 19v27l26 15V48l-12-7V27Z" fill="#ffac6d"/>
<path d="M20 27 34 19l13 6-15 9Z" fill="#fff6dd"/>
<path d="M20 27v14l12 7V34Z" fill="#6469df"/>
<path d="M32 34v14l15-9V25Z" fill="#373998"/>
<path d="M7 19 20 12 33 19 20 27Z" fill="#ffdc70"/>
</svg>`;

// Outline the turnstile and lambda so they stay legible without a math font.
const face = `<svg aria-hidden="true" class="face" viewBox="0 0 56 56" fill="none">
<path d="M28 6v9" stroke="#9399ff" stroke-width="3.5"/>
<circle cx="28" cy="5" r="3.6" fill="#ffce69" stroke="#a95628" stroke-width="1"/>
<path d="M8 24H5q-4 0-4 5v6q0 5 4 5h3m40-16h3q4 0 4 5v6q0 5-4 5h-3" fill="#8686f9" stroke="#454196" stroke-width="1.5"/>
<rect x="6" y="13" width="44" height="38" rx="13" fill="#e27644" stroke="#723d31" stroke-width="1.2"/>
<rect x="6" y="11" width="44" height="36" rx="13" fill="#ffb576"/>
<path d="M10 18q3-5 10-5h16q7 0 10 5" stroke="#ffe3ad" stroke-width="2" stroke-linecap="round"/>
<rect x="9" y="18" width="38" height="26" rx="9" fill="#24223f" stroke="#ffde9d" stroke-width="1.4"/>
<path d="M15.5 24v10m0-5H24" stroke="#aabfff" stroke-width="2.9" stroke-linecap="round"/>
<path d="M33 23q2-1 3 2l4.5 9M36.5 27 32 34" stroke="#ffdd97" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M23.5 36.5q4.5 4.2 9 0" stroke="#ffb89b" stroke-width="2.1" stroke-linecap="round"/>
</svg>`;

export function coach(content: string): string {
  return `<div class="coach-line">${face}<div class="bubble">${content}</div></div>`;
}
