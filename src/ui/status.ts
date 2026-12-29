import { english } from '../i18n';
import type { BoxSpec, HintViewModel } from '../core/types';

// Only translate messages owned by Coach. Never translate a rendered document,
// the original Lean diagnostic, a model response or a user's Lean source.
const messages = new Map<string,string>([
  ['正在读取目标并用 Lean 验证候选。首次加载课程环境可能需要一些时间。','Reading the goal and checking possible fixes with Lean. Loading the project for the first time may take a moment.'],
  ['正在检查你的修改。','Checking your changes.'],
  ['正在检查下一层提示。','Checking the next hint.'],
  ['代码已修改，正在等待 Lean 重新检查。','Code changed. Waiting for Lean to recheck it.'],
  ['正在复查当前代码。','Rechecking the current code.'],
  ['目标已变化，已重新检查。','The goal changed. Lean has checked it again.'],
  ['代码或环境已经变化。请在当前报错处重新打开 Coach。','The code or environment changed. Reopen Coach at the current error.'],
  ['这一步已通过 Lean 检查','Lean accepted this step'],
  ['当前卡点已解决，这条证明也已完成。','The issue is fixed and the proof is complete.'],
  ['当前卡点已消除。证明还有其他目标，请继续尝试。','This issue is fixed. Continue with the remaining goals.'],
  ['分析已停止','Analysis stopped'],
  ['可以在新的报错处再次打开 Lean Coach。','Open Lean Coach on another error to start again.'],
  ['此处没有待诊断的错误','No error at this location'],
  ['Lean 已经检查了当前版本。可以继续证明，或在其他报错处打开 Coach。','Lean has checked the current file. Keep working or open Coach at another error.'],
  ['先从报错处下手','Inspect the error'],
  ['展开下方的 Lean 原始报错。先读第一句，再回到红线处，只检查它点名的那一项。','Expand the original Lean error. Read the first line and inspect the term it names.'],
  ['把光标放到 Lean 标出的红线处重新分析，先确认是哪一行报错。','Move the cursor to the underlined code and run the diagnosis again.'],
  ['编辑器诊断','Editor diagnostic'],
  ['Lean 检查未完成','Lean check incomplete'],
  ['Lean 检查超时，暂时无法确认原因。可以稍后重新分析。','Lean timed out. Try again later.'],
  ['未找到有效的 Lean 工具链名称。','No valid Lean toolchain name was found.'],
  ['此工具链使用编辑器诊断模式。','This toolchain uses editor diagnostics.'],
  ['本地缺少项目指定的 Lean 工具链，请先安装对应版本。','Install the Lean toolchain specified by the project.'],
  ['Mathlib 编译缓存缺失，请先准备项目依赖。','The Mathlib cache is missing. Prepare the project dependencies first.'],
  ['未找到 Lean 旧版快照适配入口。','Could not load the compatibility layer for this Lean version.'],
  ['无法取得此处的可靠 Lean tactic 状态。','Could not read a reliable tactic state here.'],
  ['暂时未能取得可靠的 Lean 检查结果。可以重新分析；详细信息保存在本机的 Lean Coach 输出窗口。','No reliable result from Lean. Retry or open the Lean Coach output channel for details.'],
  ['请在受信任的课程工作区中使用 Lean Coach。','Open the project in a trusted workspace.'],
  ['未找到 lakefile 和 lean-toolchain，请在完整 Lean 项目中打开此文件。','Open the file in a Lean project with a lakefile and lean-toolchain.'],
  ['无法打开这个 Lean 文件。请确认文件仍在原位置，或从新的文件中重新打开 Coach。','Cannot open this file. Check its location or reopen Coach at the new file.'],
  ['Lean Coach 需要本地 Lean 项目中的 .lean 文件。','Open a .lean file in a local Lean project.']
]);

function statusText(text: string): string {
  const prefix = '仅使用编辑器报错，未运行证明验证。';
  if (text.startsWith(prefix)) return 'Editor diagnostic only. No proof check was run. '+statusText(text.slice(prefix.length));
  const progress = /^正在用 Lean 检查第 (\d+) \/ (\d+) 项对照实验。$/.exec(text);
  if (progress) return `Checking candidate ${progress[1]} of ${progress[2]} with Lean.`;
  const dependency = /^本地依赖 (.+) 缺失，请先完成课程环境安装。$/.exec(text);
  if (dependency) return 'Missing local dependency '+dependency[1]+'. Install the project dependencies first.';
  return messages.get(text) ?? text;
}

export function panelContent(view: HintViewModel): HintViewModel {
  if (!english()) return view;
  const content = view.status === 'hint' ? {} : { title:statusText(view.title), text:statusText(view.text) };
  return {...view, ...content, notice:view.notice && statusText(view.notice), box:view.box && diagramContent(view.box)};
}

// Translate labels around the pretty-printed expressions, keeping their values intact.
function diagramContent(box: BoxSpec): BoxSpec {
  const targetLabel = box.targetLabel?.replace(/^正在改写的局部假设$/, 'Hypothesis being rewritten')
    .replace(/^正在改写的假设 /,'Rewriting hypothesis ');
  const occurrence = box.occurrenceNote?.match(/^本次只选择第 ([\d、]+) 处/);
  const occurrenceNote = occurrence ? 'Selected matches · '+occurrence[1].replaceAll('、',', ')+'. Lean counts matches, not text positions.' : box.occurrenceNote;
  const labels:Record<string,string> = {'第一个加数':'First summand','第二个加数':'Second summand','第一个因子':'First factor','第二个因子':'Second factor','被减数':'Minuend','减数':'Subtrahend','底数':'Base','指数':'Exponent','第一部分':'First part','第二部分':'Second part'};
  const comparison = box.comparison?.replace(/^需要关注的形状：/, 'Look for ')
    .replace(/^([^：]+)：引理模式是 ([\s\S]+)，目标中是 ([\s\S]+)。$/,(_,part,p,g)=>`${labels[part] ?? 'Term'} · pattern ${p}, goal ${g}.`);
  let modelLimitNote = box.modelLimitNote;
  if (modelLimitNote) {
    if (modelLimitNote.startsWith('本次改写涉及')) modelLimitNote = 'This rewrite targets several locations. The diagram only shows the current goal.';
    else if (modelLimitNote.startsWith('当前操作作用')) modelLimitNote = 'This tactic acts on the whole proof state. The diagram shows the goal structure.';
    else if (modelLimitNote.startsWith('暂时未取得')) modelLimitNote = 'The full type is unavailable. Only the goal is shown.';
    else if (modelLimitNote.startsWith('这里只对照')) modelLimitNote = 'Only the left side of the equality is compared. Lean may find matches elsewhere.';
    else if (modelLimitNote.startsWith('Lean 未能')) modelLimitNote = 'Lean could not match these types. The diagram cannot pinpoint a failure in inference or unfolding.';
    else if (modelLimitNote.startsWith('无法可靠提取')) modelLimitNote = 'Only the goal and actual type are shown. Argument matching was unavailable.';
    else if (modelLimitNote.startsWith('这是 Lean')) modelLimitNote = 'These types come from Lean. The diagram omits some unfolding, dependencies and instance search.';
  }
  return {...box, targetLabel, occurrenceNote, comparison, modelLimitNote};
}
