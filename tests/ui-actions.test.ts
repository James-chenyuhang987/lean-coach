import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { renderPanelHtml } from '../src/ui/html';
import type { HintViewModel } from '../src/core/types';

const view: HintViewModel = {
  sessionId: 'guided', status: 'hint', layer: 2,
  title: '比较两种形状', text: '零的位置不同。',
  question: '哪一段与等式左边完全相同？',
  nextStep: '对照目标和模式，分别指出零在哪一侧。',
  why: '因为 rw 需要两种形状先对齐。',
  verification: '观察改写报错是否消失。',
  canAdvance: true, canRevealSource: true,
  evidence: [{ label: '对照实验', result: '通过' }],
  history: [{ layer: 1, title: '先看目标', text: '观察加法。', nextStep: '先找到目标里的零。' }]
};

describe('actionable hint presentation', () => {
  it('puts the current learning action before past hints and technical evidence', () => {
    const html = renderPanelHtml(view, 'nonce', 'vscode-resource:');
    expect(html).toContain('aria-labelledby="next-step-title"');
    expect(html).toContain(view.nextStep);
    expect(html).toContain('先回答一个问题');
    expect(html).toContain(view.question!);
    expect(html).toContain('现在怎么做');
    expect(html).toContain('为什么这样做');
    expect(html).toContain(view.why!);
    expect(html).toContain('修改后如何验证');
    expect(html).toContain(view.verification!);
    expect(html.indexOf('id="question-step-title"')).toBeLessThan(html.indexOf('id="next-step-title"'));
    expect(html.indexOf('id="why-step-title"')).toBeLessThan(html.indexOf('id="verification-step-title"'));
    expect(html.indexOf('id="next-step-title"')).toBeLessThan(html.indexOf('id="hint-history"'));
    expect(html.indexOf('id="next-step-title"')).toBeLessThan(html.indexOf('id="evidence"'));
    expect(html).toContain('把指令粘贴回左侧编辑器');
    expect(html).toContain('定位到报错行');
  });

  it('shows the specific target fragment and escapes code typed in the trial', () => {
    const code = 'skip -- </textarea>';
    const html = renderPanelHtml({ ...view, trialVersion: 2, trial: { id: 'current', code, status: 'done', message: 'Lean 已检查。', nextStep: '再试一步。', canCopy: false }, box: {
      usage: 'goal', inputs: [], assigned: {}, target: 'a + 0 = a', focus: 'a + 0', output: ''
    } }, 'nonce', 'vscode-resource:');
    expect(html).toContain('<mark class="subterm">a + 0</mark> = a');
    expect(html).toContain('skip -- &lt;/textarea&gt;</textarea>');
  });

  it('keeps distinct trial results visible and exposes copy only for an eligible result', () => {
    const html = renderPanelHtml({
      ...view, trialVersion: 2,
      previousTrial: { id: 'older', status: 'done', code: 'apply h', message: '这一步推进了证明。', nextStep: '继续处理前提。', canCopy: true },
      trial: { id: 'latest', status: 'done', code: 'exact h', message: 'Lean 拒绝了这次尝试。', nextStep: '只调整报错的表达式。', canCopy: false },
    }, 'nonce', 'vscode-resource:');
    expect(html).toContain('id="open-trial"');
    expect(html).toContain('对照上一次尝试');
    expect(html).toContain('<pre><code>apply h</code></pre>');
    expect(html).toContain('<pre><code>exact h</code></pre>');
    expect(html).toContain('只调整报错的表达式。');
    expect(html).toContain('data-copy-trial="older"');
    expect(html).not.toContain('data-copy-trial="latest"');
  });

  it('restores a draft after loading the next hint and discards it after a source edit', () => {
    let saved: Record<string, unknown> = { sessionId: view.sessionId, trialDraft: { version: 2, code: 'apply h' } };
    const render = (current: HintViewModel) => {
      const input = { value: '', addEventListener: vi.fn() };
      const panel = { open: false };
      const html = renderPanelHtml(current, 'nonce', 'vscode-resource:');
      const script = html.match(/<script nonce="nonce">([\s\S]*?)<\/script>/)![1];
      runInNewContext(script, {
        document: {
          querySelectorAll: () => [], querySelector: () => null,
          getElementById: (id: string) => current.trialVersion === undefined ? null
            : id === 'trial-code' ? input : id === 'trial' ? panel : null,
        },
        acquireVsCodeApi: () => ({ getState: () => saved, setState: (state: Record<string, unknown>) => { saved = state; } }),
      });
      return input.value;
    };
    render({ ...view, status: 'analyzing' });
    expect(render({ ...view, layer: 3, trialVersion: 2 })).toBe('apply h');
    expect(render({ ...view, layer: 3, trialVersion: 3, lessonVersion: 2 })).toBe('apply h');
    render({ ...view, status: 'analyzing' });
    expect(render({ ...view, trialVersion: 3 })).toBe('');
    expect(saved.trialDraft).toBeUndefined();
  });

  it('pins Lean facts above AI advice and labels a continuation trial', () => {
    const html = renderPanelHtml({ ...view, guidanceSource: 'model', leanObservation: '已有条件 <hp>。',
      trialAfter: 3, trialVersion: 1 }, 'nonce', 'vscode-resource:');
    expect(html).toContain('已有条件 &lt;hp&gt;。');
    expect(html.indexOf('已有条件')).toBeLessThan(html.indexOf(view.question!));
    expect(html).toContain('第 3 行已经执行。只输入下一步。');
  });

  it('keeps released actions in history without exposing current or future actions twice', () => {
    const html = renderPanelHtml({ ...view, history: [
      ...view.history!,
      { layer: 2, title: '当前层', text: '', nextStep: '不要重复显示的动作' },
      { layer: 3, title: '下一层', text: '', nextStep: '尚未释放的动作' }
    ] }, 'nonce', 'vscode-resource:');
    expect(html).toContain('当时的动作：');
    expect(html).toContain('先找到目标里的零。');
    expect(html).not.toContain('不要重复显示的动作');
    expect(html).not.toContain('尚未释放的动作');
  });

  it('escapes both current and historical actions instead of treating source text as markup', () => {
    const unsafe = '<img src=x onerror="alert(1)">';
    const html = renderPanelHtml({ ...view, nextStep: unsafe, history: [{ layer: 1, title: '', text: '', nextStep: unsafe }] }, 'nonce', 'vscode-resource:');
    expect(html).not.toContain(unsafe);
    expect(html.match(/&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/g)).toHaveLength(2);
  });

  it.each(['analyzing', 'cancelled', 'resolved', 'unknown', 'error', 'idle'] as const)(
    'does not present an old next action as current during %s', status => {
      const html = renderPanelHtml({ ...view, status, history: [] }, 'nonce', 'vscode-resource:');
      expect(html).not.toContain('id="next-step-title"');
      expect(html).not.toContain(view.nextStep);
      expect(html).not.toContain('id="next"');
    }
  );

  it('reveals each new hint layer once, retaining disclosure state and other saved fields', () => {
    const scrollTo = vi.fn();
    let saved: Record<string, unknown> = { sessionId: 'guided', shownLayer: 1, expanded: { 'hint-history': true }, marker: 'keep' };
    let toggle: (() => void) | undefined;
    const details = { dataset: { persist: 'hint-history' }, open: false, addEventListener: (_: string, listener: () => void) => { toggle = listener; } };
    const render = (current: HintViewModel) => {
      const html = renderPanelHtml(current, 'nonce', 'vscode-resource:');
      const script = html.match(/<script nonce="nonce">([\s\S]*?)<\/script>/)![1];
      runInNewContext(script, {
        window: { scrollTo },
        document: { querySelectorAll: (selector: string) => selector === 'details[data-persist]' ? [details] : [], getElementById: () => null, querySelector: () => null },
        acquireVsCodeApi: () => ({ getState: () => saved, setState: (state: Record<string, unknown>) => { saved = state; } })
      });
    };
    render(view);
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith(0, 0);
    expect(details.open).toBe(true);
    expect(saved).toMatchObject({ sessionId: 'guided', shownLayer: 2, marker: 'keep' });
    details.open = false; toggle!();
    expect(saved.expanded).toEqual({ 'hint-history': false });
    render(view);
    render({ ...view, status: 'analyzing' });
    render(view);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    render({ ...view, layer: 3 });
    expect(scrollTo).toHaveBeenCalledTimes(2);
    render({ ...view, sessionId: 'new-problem', layer: 3 });
    expect(scrollTo).toHaveBeenCalledTimes(3);
    expect(details.open).toBe(false);
    expect(saved.marker).toBeUndefined();
  });
});

describe('optional model assistance', () => {
  it('shows settings before there is a model request context and offers cancellation only while waiting', () => {
    const unavailable = renderPanelHtml(view, 'nonce', 'vscode-resource:');
    expect(unavailable).toContain('id="settings"');
    expect(unavailable).not.toContain('id="askModel"');
    const waiting = renderPanelHtml({ ...view, canAskModel: true, modelSuggestion: { status: 'loading' } }, 'nonce', 'vscode-resource:');
    expect(waiting).toContain('id="cancelModel"');
    expect(waiting).not.toContain('id="askModel"');
    const failed = renderPanelHtml({ ...view, canAskModel: true, modelSuggestion: { status: 'error', text: '连接失败' } }, 'nonce', 'vscode-resource:');
    expect(failed).toContain('重试模型请求');
    expect(failed).toContain('连接失败');
    expect(failed).not.toContain('id="cancelModel"');
  });

  it('renders model prose and Lean snippets as escaped text and keeps the webview offline', () => {
    const text = ['考虑 <script>bad()</script>', '```lean', '  rw [← h] -- </code><img src="x">', '```'].join('\n');
    const html = renderPanelHtml({ ...view, canAskModel: true, modelSuggestion: { status: 'ready', text } }, 'nonce', 'vscode-resource:');
    expect(html).toContain('&lt;script&gt;bad()&lt;/script&gt;');
    expect(html).toContain('<pre><code>  rw [← h] -- &lt;/code&gt;&lt;img src=&quot;x&quot;&gt;</code></pre>');
    expect(html).not.toContain('<img src="x">');
    expect(html).toContain("default-src 'none'");
    expect(html).not.toContain('connect-src');
  });

  it('separates a structured Aristotelian model reply into four readable sections', () => {
    const text = ['问题：目标中哪一段要匹配？', '现在怎么做：对照目标和等式左边。', '为什么这样做：rw 需要形状一致。', '验证：重新检查报错是否消失。'].join('\n');
    const html = renderPanelHtml({ ...view, canAskModel: true, modelSuggestion: { status: 'ready', text } }, 'nonce', 'vscode-resource:');
    expect(html.match(/class="model-section"/g)).toHaveLength(4);
    expect(html).toContain('<h3>问题</h3>');
    expect(html).toContain('<h3>现在怎么做</h3>');
    expect(html).toContain('<h3>为什么这样做</h3>');
    expect(html).toContain('<h3>验证</h3>');
  });
});
