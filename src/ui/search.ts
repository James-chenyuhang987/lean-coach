import * as vscode from 'vscode';
import { lookup, safeName, trialsFor } from '../core/search';
import type { AnalysisSnapshot, LemmaInfo } from '../core/types';

interface Context {
  snapshot: AnalysisSnapshot;
  live(): boolean;
  inspect(name:string):Promise<LemmaInfo|undefined>;
  check(code:string):Promise<void>;
}
export async function searchLemmas(context?:Context) {
  const snapshot=context?.snapshot;
  const picker=vscode.window.createQuickPick<vscode.QuickPickItem>();
  picker.title=snapshot?'按当前目标查引理 · '+snapshot.goals[0].type:'引理速查 · 打开报错诊断后可在目标中试用';
  picker.placeholder='输入中文用途或名称，如 加法交换律、平方非负、Nat.add_zero';
  const update=(q:string)=>{
    const items:vscode.QuickPickItem[]=lookup(q,snapshot).map(r=>({label:r.name,description:r.purpose,alwaysShow:true}));
    const name=q.trim();
    if(context && name.length<=150 && safeName.test(name) && /^[A-Za-z]/.test(name) && !items.some(i=>i.label===name))
      items.push({label:name,description:'在当前环境中查完整名称',alwaysShow:true});
    picker.items=items;
  };
  update('');
  const chosen=await new Promise<vscode.QuickPickItem|undefined>(resolve=>{
    picker.onDidChangeValue(update);
    picker.onDidAccept(()=>{const item=picker.activeItems[0];if(item){resolve(item);picker.hide();}});
    picker.onDidHide(()=>resolve(undefined));
    picker.show();
  });
  picker.dispose();
  if (!chosen) return;
  const stale=()=>vscode.window.showInformationMessage('目标已变化，请重新打开引理搜索。');
  const name=chosen.label;
  if (!context) {
    void vscode.window.showInformationMessage(name+' · '+chosen.description+'。尚未在项目中检查。');
    return;
  }
  if (!context.live()) { void stale(); return; }
  try {
    const lemma=await context.inspect(name);
    if (!context.live()) { void stale(); return; }
    if (!lemma) { void vscode.window.showInformationMessage('此处未找到 '+name+'，请核对导入和命名空间。'); return; }
    const choices=trialsFor(name,lemma);
    if (!choices.length) { void vscode.window.showInformationMessage('无法安全试用这条引理，请检查名称或占位证明。'); return; }
    const action=await vscode.window.showQuickPick(choices.map(code=>({label:code,detail:lemma.type})),{
      title:lemma.name+' · 已查到类型，选择一步用 Lean 检查',placeHolder:'只在内存里尝试，不修改源文件'
    });
    if (!action) return;
    if (!context.live()) { void stale(); return; }
    await context.check(action.label);
  } catch {
    if(context.live()) void vscode.window.showWarningMessage('引理类型查询失败，可稍后重试。');
  }
}
