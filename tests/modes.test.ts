import { expect, it } from 'vitest';
import type { HintViewModel } from '../src/core/types';
import { renderPanelHtml } from '../src/ui/html';

const view: HintViewModel = {
  sessionId: 'modes', layer: 1, canAdvance: true, status: 'hint', title: '方向', text: '详细解释',
  trialVersion: 2, lesson: { prompt: '换哪一边？', choices: ['rw [h]'] },
  originalDiagnostic: 'rewrite failed',
  checks: [
    { candidate: 'wrong', status: 'rejected', changed: false, closed: false, durationMs: 12, remainingGoals: [], code: 'rw [<bad>]', block: false },
    { candidate: 'right', status: 'accepted', changed: true, closed: true, durationMs: 20, remainingGoals: [], code: 'rw [← h]', block: false }
  ]
};
it('keeps explanations and diagnostics collapsed and experiments private when learning', () => {
  const html = renderPanelHtml(view, 'nonce', '');
  expect(html).toContain('data-pick="rw [h]"');
  expect(html).toContain('data-persist="deep"><summary>');
  expect(html).toContain('data-persist="diagnostic"><summary>');
  expect(html).not.toContain('rw [← h]');
});
it('offers only a progressing result in Debug and lists both checks in engineer mode', () => {
  const debug = renderPanelHtml({...view, mode:'debug'}, 'nonce', '');
  expect(debug).toContain('rw [← h]');
  expect(debug).not.toContain('rw [&lt;bad&gt;]');
  expect(debug).not.toContain('换哪一边？');
  const engineer = renderPanelHtml({...view, mode:'engineer'}, 'nonce', '');
  expect(engineer).toContain('rw [&lt;bad&gt;]');
  expect(engineer).toContain('2 次检查 · 1 次有进展');
  expect(engineer).toContain('20 ms');
});

it('uses the editor theme and one keyboard-accessible source action while analyzing', () => {
  const html = renderPanelHtml({
    ...view, mode: 'debug', status: 'analyzing', title: 'Lean Coach', source: { label: 'Long_Proof_<goal>.lean', line: 74 },
    canRevealSource: true, text: '检查中…'
  }, 'nonce', 'vscode-resource:');
  expect(html).toContain('--vscode-editor-background');
  expect(html).toContain('--vscode-font-family');
  expect(html).toContain('--vscode-button-background');
  expect(html).toContain('id="settings" aria-label="设置"');
  expect(html).not.toMatch(/class="face"|<h1>Lean Coach|linear-gradient/);
  expect(html).toContain('Long_<wbr>Proof_<wbr>&lt;goal&gt;.lean');
  expect(html).toContain('class="source-line">· 第 74 行</span>');
  expect(html).toContain('role="status" aria-live="polite">正在分析');
  expect(html.match(/id="revealSource"/g)).toHaveLength(1);
  expect(html).toMatch(/<button[^>]+id="revealSource"[^>]*>[\s\S]+?Long_<wbr>Proof_/);
  expect(html).toContain('id="cancel"');
  expect(html).not.toContain('<img');
});

it('marks replacements as a diff, never an already executed step or a hidden suggestion', () => {
  const current = { ...view, mode:'debug' as const, currentTactic:'rw [<h>]', canApply:true };
  const html = renderPanelHtml(current, 'nonce', '');
  expect(html).toContain('class="removed" aria-label="原写法"><code>rw [&lt;h&gt;]');
  expect(html).toContain('class="added" aria-label="推荐改法"><code>rw [← h]');
  const continued = renderPanelHtml({...current, trialAfter:3, canApply:false}, 'nonce', '');
  expect(continued).not.toContain('class="removed"');
  expect(continued).toContain('aria-label="已执行"');
  expect(continued).toContain('aria-label="下一步"');
  const hidden = renderPanelHtml({...current,debug:{
    issue:'direction', title:'方向', why:'方向相反',
    prefs:{enabled:true,plain:true,visual:true,recall:true,reveal:false}
  }}, 'nonce', '');
  const visible = hidden.split('<details class="suggestion">')[0];
  expect(visible).toContain('rw [&lt;h&gt;]');
  expect(visible).not.toMatch(/class="removed"|rw \[← h\]|id="applyRepair"/);
});
