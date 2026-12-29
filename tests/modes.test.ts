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

it('keeps the local brand and math avatar accessible in the loading panel', () => {
  const html = renderPanelHtml({
    ...view, mode: 'debug', status: 'analyzing', source: { label: 'Long_Proof_<goal>.lean', line: 74 },
    canRevealSource: true, text: '检查中…'
  }, 'nonce', 'vscode-resource:');
  expect(html).toContain('<svg class="logo" viewBox="0 0 64 64" aria-hidden="true">');
  expect(html).toContain('<svg aria-hidden="true" class="face"');
  expect(html).toContain('Long_<wbr>Proof_<wbr>&lt;goal&gt;.lean');
  expect(html).toContain('class="source-line">· 第 74 行</span>');
  expect(html).toContain('role="status" aria-live="polite">正在分析');
  expect(html).toContain('id="revealSource"');
  expect(html).toContain('id="cancel"');
  expect(html).not.toContain('<img');
});
