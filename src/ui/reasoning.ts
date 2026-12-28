import type { ReasoningBoard } from '../core/types';
import { escapeHtml as esc } from './markup';

export function renderReasoning(board: ReasoningBoard, defaultBoard: boolean, sessionId: string): string {
  const node = ({label,value}: ReasoningBoard['left']) =>
    `<div class="board-node"><span>${esc(label)}</span><code>${esc(value)}</code></div>`;
  const {check} = board;
  const reference = board.pattern ? `<p class="board-pattern">当前规则要找 <code>${esc(board.pattern)}</code></p>` : '';
  const note = [board.left.value, board.right.value, board.pattern].some(value => value?.includes('?'))
    ? '<p class="caption board-note">带 ? 的字母是待填的位置，Lean 会尝试用原式中的项填入。</p>' : '';
  const order = ['right','wrong'] as const;
  const choices = Array.from(sessionId).reduce((sum,s) => sum + s.charCodeAt(0),0) % 2 ? [...order].reverse() : order;
  return `<div class="teaching-switch" role="group" aria-label="选择讲解方式">
    <button type="button" class="quiet" data-mode="chat" aria-pressed="${!defaultBoard}" aria-controls="coach-chat">同桌对话</button>
    <button type="button" class="quiet" data-mode="board" aria-pressed="${defaultBoard}" aria-controls="board">推理白板</button>
  </div>
  <section id="board" aria-labelledby="board-title"${defaultBoard ? '' : ' hidden'}>
    <h2 id="board-title">${esc(board.title)}</h2>
    <div class="board-pair">${node(board.left)}<span class="board-relation${board.relation === '→' ? ' arrow' : ''}">${esc(board.relation)}</span>${node(board.right)}</div>
    ${reference}${note}
    <p id="board-question" class="ask">${esc(check.question)}</p>
    <div role="group" aria-labelledby="board-question" class="board-choices">${choices.map(key =>
      `<button type="button" class="reply" aria-pressed="false" data-choice="${key}">${esc(check[key])}</button>`).join('')}</div>
    <div aria-live="polite"><p data-result="wrong" hidden><strong>再看一眼</strong> ${esc(check.nudge)}</p>
      <p data-result="right" hidden><strong>思路对了</strong> ${esc(check.explanation)}</p></div>
  </section>`;
}

// The Webview keeps just the selected mode and answer for this lesson, never
// any of the formula text. A revalidated comment edit retains lessonVersion.
export const reasoningScript = String.raw`
{
  const board = document.getElementById('board');
  const chat = document.getElementById('coach-chat');
  const modes = document.querySelectorAll('button[data-mode]');
  const answers = board.querySelectorAll('button[data-choice]');
  if (!state.board || state.board.version !== draftVersion) {
    state.board = { version:draftVersion, mode:board.hidden?'chat':'board', choice:'' };
  }
  const progress = state.board;
  function paintBoard() {
    board.hidden = progress.mode !== 'board';
    chat.hidden = !board.hidden;
    for (const button of modes) button.setAttribute('aria-pressed',String(button.dataset.mode === progress.mode));
    for (const button of answers) button.setAttribute('aria-pressed',String(button.dataset.choice === progress.choice));
    for (const item of board.querySelectorAll('[data-result]')) item.hidden = item.dataset.result !== progress.choice;
    vscode.setState(state);
  }
  for (const button of modes) button.addEventListener('click',()=>{
    progress.mode = button.dataset.mode;
    paintBoard();
  });
  for (const button of answers) button.addEventListener('click',()=>{
    progress.choice = button.dataset.choice;
    paintBoard();
    board.querySelector('[data-result]:not([hidden])')?.scrollIntoView({block:'nearest'});
  });
  paintBoard();
}
`;
