import type { EverydayExercise, HintViewModel } from '../core/types';
import { coach, escapeHtml as esc } from './markup';

function question(turn: EverydayExercise['transfer'], first: boolean, reverse: boolean): string {
  const answers = [
    ['right', turn.right], ['wrong', turn.wrong], ['unsure', '没想好'],
  ];
  if (reverse) [answers[0], answers[1]] = [answers[1], answers[0]];
  return `${coach(`<p>${esc(turn.setup)}</p><p class="ask">${esc(turn.question)}</p>`)}
    <div class="replies">${answers.map(([key, text]) =>
      `<button class="reply" type="button" data-answer="${key}" aria-pressed="false">${esc(text)}</button>`).join('')}</div>
    <div class="reply-result" aria-live="polite">
      <div data-feedback="retry" hidden>${coach(`<p>${esc(turn.nudge)}</p><p class="muted">想好后，再选一次。</p>`)}</div>
      <div data-feedback="right" hidden>${coach(`<p>${esc(turn.explanation)}</p>`)}
        ${first ? '<button type="button" id="compose-words">我来拼一句话 →</button>' :
          '<p class="practice-done">思路说通了。回到题目试一步，再看 Lean 的检查结果。</p>'}
      </div>
    </div>`;
}

export function renderOpening(view: HintViewModel): string {
  const opening = view.everyday?.opening;
  if (view.status !== 'hint' || view.layer !== 1 || !opening) return '';
  return `<div id="first-reply" class="first-reply">
    <div class="replies">${(['wrong','right'] as const).map(k =>
      `<button class="reply" type="button" data-answer="${k}" aria-pressed="false">${esc(opening[k])}</button>`).join('')}</div>
    <div aria-live="polite"><p data-tip="right" hidden>${esc(opening.explanation)}</p>
      <p data-tip="wrong" hidden>${esc(opening.nudge)}</p></div>
  </div>`;
}

export function renderEveryday(view: HintViewModel): string {
  const exercise = view.everyday;
  if (!exercise || view.status !== 'hint') return '';
  const request = view.storyRequest;
  const model = exercise.implication && request?.status === 'ready' ? request : undefined;
  const story = model?.story ?? exercise.story;
  const words = story.words;
  const implication = exercise.implication;
  const twist = Array.from(view.sessionId).reduce((n,c) => n + c.charCodeAt(0), 0) % 2 === 0;
  const mapping = implication ? `<div class="word-map">
      <div><span>${esc(words[1])}</span><code>${esc(implication.premise)}</code></div>
      <div><span>${esc(words[3])}</span><code>${esc(implication.conclusion)}</code></div>
      <div><span>如果……那么……</span><code>${esc(implication.premise)} → ${esc(implication.conclusion)}</code></div>
    </div>` : '';
  const modelChoice = implication && view.canAskModel && view.guidanceSource !== 'model' ? `<div class="story-model">
    ${request?.status === 'loading' ? '<span role="status">AI 正在换个例子…</span><button type="button" data-story="cancelStory" class="link">取消</button>'
      : model ? '<span>AI 改编 · 仅供练习</span><button type="button" data-story="useLocalStory" class="link">用回原来的例子</button>'
        : `<button type="button" data-story="askStory" class="link" ${view.modelSuggestion?.status === 'loading' ? 'disabled' : ''}>请 AI 换个例子</button><span>只发送内置例子的条件和结果。</span>`}
    ${request?.status === 'error' ? `<span role="alert">${esc(request.text)}</span>` : ''}
  </div>` : '';
  return `<section id="everyday" data-version="${exercise.version}" data-story-id="${esc(model?.id ?? 'local')}" aria-labelledby="daily-title" hidden>
    <div class="practice-top"><button type="button" class="link" id="leave-everyday">‹ 回看提示</button>
    <span class="muted" id="practice-count"></span></div>
    <h2 id="daily-title" tabindex="-1"></h2>
    <p class="practice-scope">${esc(exercise.scope)}</p>
    <section data-phase="0">${question(story, true, twist)}${modelChoice}</section>
    <section data-phase="1" hidden>
      ${coach(`<p class="ask">${implication ? '回想起初的假设。哪件事放在“如果”后面，哪件事放在“那么”后面？' : '回想刚才的例子。按顺序点四个词块，把话说完整。'}</p>`)}
      <div class="assembled" data-swap="${exercise.allowSwap === true}" role="group" aria-label="拼好的句子，点击词块可取回">
        ${[0,1,2,3].map(i => `<button type="button" class="slot" data-slot="${i}"></button>${i === 1 ? '，' : i === 3 ? '。' : ''}`).join('')}
      </div>
      <div class="bank" role="group" aria-label="可选词块">${(twist ? [3,0,1,2] : [2,1,3,0]).map(i =>
        `<button type="button" class="tile" data-word="${i}">${esc(words[i])}</button>`).join('')}</div>
      <p id="word-feedback" class="muted" role="status"></p>
      <div class="actions"><button type="button" id="clear-words" class="link">重新拼</button><button type="button" id="check-words">检查这句话</button></div>
      <p id="order-help" hidden>${implication ? `这句话把推理方向倒过来了。你把“${esc(words[3])}”当成了条件。开头的约定是从哪件事出发的？` : '想想刚才的例子，前后两件事放反了。'} 点一下标出的两个词块，再把它们对调。</p>
      <button class="link" type="button" data-back="0">‹ 回到生活问题</button>
    </section>
    <section data-phase="2" hidden>
      <div class="mine" id="my-sentence"></div>
      ${mapping}
      ${question(exercise.transfer, false, !twist)}
      <button type="button" class="link" data-back="1">‹ 回看拼句</button>
    </section>
  </section>`;
}

// Only fixed controls and indices are kept in Webview state. All user-visible
// data is escaped into the DOM above, never interpolated into executable JS.
export const everydayScript = String.raw`
const practice = document.getElementById('everyday');
if (practice) {
  const find = id => document.getElementById(id);
  const opener = find('open-everyday');
  const version = Number(practice.dataset.version);
  const storyId = practice.dataset.storyId;
  const saved = state.practice;
  const fresh = () => ({phase:0, replies:['',''], picks:[null,null,null,null], checked:false});
  const practiceVersion = lessonVersion ?? version;
  if (!saved || saved.version !== practiceVersion) state.practice = {version:practiceVersion, open:false, local:fresh()};
  const memory = state.practice;
  if (memory.aiId !== storyId) {
    memory.aiId = storyId;
    memory.ai = fresh();
  }
  const progress = storyId === 'local' ? memory.local : memory.ai;
  const phases = [...practice.querySelectorAll('[data-phase]')];
  const tiles = [...practice.querySelectorAll('[data-word]')];
  const slots = [...practice.querySelectorAll('[data-slot]')];
  const title = find('daily-title');
  const intro = find('first-reply');
  if (intro) {
    const buttons = intro.querySelectorAll('[data-answer]');
    function updateIntro() {
      for (const btn of buttons) btn.setAttribute('aria-pressed',String(btn.dataset.answer === memory.intro));
      for (const note of intro.querySelectorAll('[data-tip]')) note.hidden = note.dataset.tip !== memory.intro;
    }
    for (const btn of buttons) btn.addEventListener('click',()=>{
      memory.intro = btn.dataset.answer;
      updateIntro();
      vscode.setState(state);
    });
    updateIntro();
  }
  const check = find('check-words');
  const clear = find('clear-words');
  function updatePractice() {
    const phase = progress.phase;
    practice.hidden = !memory.open;
    find('teaching-turn').hidden = memory.open;
    opener.setAttribute('aria-expanded',String(memory.open));
    opener.hidden = memory.open;
    title.textContent = ['想个生活里的例子','用自己的话拼一句','再看这道 Lean 题'][phase];
    find('practice-count').textContent = ['生活练习 · 想一想','生活练习 · 拼一句','生活练习 · 回到 Lean'][phase];
    for (const [index,section] of phases.entries()) {
      section.hidden = index !== phase;
      if (index === 1) continue;
      const reply = progress.replies[index / 2];
      for (const option of section.querySelectorAll('[data-answer]'))
        option.setAttribute('aria-pressed',String(option.dataset.answer === reply));
      section.querySelector('[data-feedback="retry"]').hidden = !reply || reply === 'right';
      section.querySelector('[data-feedback="right"]').hidden = reply !== 'right';
    }
    const picks = progress.picks;
    if (phase === 2) {
      const text = picks.map(x=>tiles.find(t=>Number(t.dataset.word) === x)?.textContent || '');
      find('my-sentence').textContent = text[0]+text[1]+'，'+text[2]+text[3]+'。';
    }
    const open = picks.indexOf(null);
    check.disabled = open !== -1;
    clear.disabled = picks.every(x => x === null);
    tiles.forEach(tile => tile.disabled = picks.includes(Number(tile.dataset.word)));
    slots.forEach((slot,i) => {
      const selected = tiles.find(t => Number(t.dataset.word) === picks[i]);
      slot.disabled = !selected;
      slot.textContent = selected ? selected.textContent : String(i+1);
      slot.classList.toggle('empty', !selected);
      slot.classList.toggle('needs-edit', progress.checked && picks[i] !== i);
      slot.setAttribute('aria-label',selected ? '取回第 '+(i+1)+' 块，'+selected.textContent : '待填第 '+(i+1)+' 块');
    });
    const feedback = find('word-feedback');
    feedback.classList.toggle('wrong',progress.checked);
    if (progress.checked) {
      feedback.textContent = picks[0] === 0 && picks[2] === 2
        ? find('order-help').textContent
        : '先读一遍连接词。把标出来的词点回去，试着先拼前半句。';
    } else {
      feedback.textContent = open === -1 ? '读一遍，看看方向对不对。点已选的词可以取回。' : '下一块会放在第 '+(open+1)+' 个位置。点已选的词可以取回。';
    }
    vscode.setState(state);
  }
  function showPhase(phase) {
    progress.phase = phase;
    memory.open = true;
    updatePractice();
    title.focus();
    title.scrollIntoView({block:'nearest'});
  }
  opener.addEventListener('click',() => showPhase(progress.phase));
  find('leave-everyday').addEventListener('click',() => {
    memory.open = false;
    updatePractice();
    opener.focus();
  });
  find('next')?.addEventListener('click',()=>{ memory.open = false; vscode.setState(state); });
  for (const section of phases) {
    for (const btn of section.querySelectorAll('[data-answer]')) {
      btn.addEventListener('click',()=>{
        progress.replies[progress.phase/2] = btn.dataset.answer;
        updatePractice();
        section.querySelector('[data-feedback]:not([hidden])').scrollIntoView({block:'nearest'});
      });
    }
  }
  find('compose-words').addEventListener('click',()=>{
    if (practice.querySelector('[data-story="cancelStory"]')) vscode.postMessage({type:'cancelStory',sessionId,version});
    showPhase(1);
  });
  for (const back of practice.querySelectorAll('[data-back]')) {
    back.addEventListener('click',()=>showPhase(Number(back.dataset.back)));
  }
  function changeWord(i, value) {
    progress.picks[i] = value;
    progress.checked = false;
    progress.replies[1] = '';
    updatePractice();
  }
  for (const tile of tiles) tile.addEventListener('click',()=>{
    const i = progress.picks.indexOf(null);
    if (i < 0 || tile.disabled) return;
    changeWord(i,Number(tile.dataset.word));
    (tiles.find(t => !t.disabled) || check).focus({preventScroll:true});
  });
  slots.forEach((slot,i)=>slot.addEventListener('click',()=>{
    const old = progress.picks[i];
    changeWord(i,null);
    tiles.find(t => Number(t.dataset.word)===old)?.focus({preventScroll:true});
  }));
  clear.addEventListener('click',()=>{
    progress.picks = [null,null,null,null];
    changeWord(0,null);
    tiles[0].focus();
  });
  check.addEventListener('click',()=>{
    if (check.disabled) return;
    const both = practice.querySelector('.assembled').dataset.swap === 'true' && progress.picks.join() === '0,3,2,1';
    if (both || progress.picks.every((word,i)=>word === i)) showPhase(2);
    else {
      progress.checked = true;
      updatePractice();
      slots.find(slot=>slot.classList.contains('needs-edit'))?.focus();
    }
  });
  for (const button of practice.querySelectorAll('[data-story]')) {
    button.addEventListener('click',()=>{
      button.disabled = true;
      vscode.postMessage({type:button.dataset.story,sessionId,version});
    });
  }
  updatePractice();
}
`;
