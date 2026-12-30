import { expect, it, vi } from 'vitest';
import { defaults, month, type Memory } from '../src/core/debug';
import { memoryHtml } from '../src/ui/memory';
import { Sidebar } from '../src/ui/sidebar';
import { setLanguage } from '../src/i18n';
import manifest from '../package.json';

const mock = vi.hoisted(() => ({
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  pick: vi.fn(), run: vi.fn(), notice: vi.fn(),
}));
vi.mock('vscode', () => {
  const event = () => ({dispose() {}});
  return {
    ExtensionMode: {Production:1,Test:3},
    EventEmitter: class { event=event; fire() {} },
    TreeItem: class { constructor(public label: string) {} },
    ThemeIcon: class {}, TreeItemCollapsibleState:{Collapsed:1,Expanded:2},
    commands: {
      registerCommand(id: string, fn: (...args:unknown[])=>unknown) { mock.commands.set(id,fn); return event(); },
      executeCommand:mock.run,
    },
    workspace:{onDidChangeTextDocument:event,onDidCloseTextDocument:event},
    languages:{registerInlayHintsProvider:event,onDidChangeDiagnostics:event,registerCodeActionsProvider:event}, CodeActionKind:{QuickFix:'quickfix'},
    window:{
      createTreeView:()=>({onDidChangeVisibility:event}), onDidChangeActiveTextEditor:event,
      onDidChangeVisibleTextEditors:event, showQuickPick:mock.pick, showInformationMessage:mock.notice,
    },
  };
});

function setup() {
  const memory:Memory={prefs:{...defaults},rows:[]};
  const review=vi.fn();
  const side=new Sidebar({subscriptions:[],extensionMode:3,extension:{packageJSON:manifest}} as unknown as import('vscode').ExtensionContext,
    {mode:()=>'engineer',explain:vi.fn(),memory,review});
  return {side,memory,review};
}

it('exposes navigation even without an active file, including both kinds of settings', async()=>{
  const {side}=setup();
  const items=side.getChildren();
  expect(items.map(r=>r.label)).toEqual(['Debug 模式','工程师模式','初学者模式（预览）','查引理','我的学习记忆','历史诊断','设置','打开 Lean 文件']);
  expect(items[2].command?.arguments).toEqual(['beginner']);
  expect(items[1].description).toBe('当前');
  expect(items[0].command?.arguments).toEqual(['debug']);
  const settings = side.getChildren(items[6]);
  expect(settings.map(c=>c.command?.command)).toEqual(['leanCoach.settings','leanCoach.language','leanCoach.configureAutoUpdate','leanCoach.checkForUpdates','workbench.action.openSettings']);
  expect(settings[2].label).toBe('自动更新');
  expect(settings[3]).toMatchObject({label:'检查更新',description:'v'+manifest.version});
  try {
    setLanguage('en');
    expect(side.getChildren(items[6]).slice(2,4).map(item=>item.label)).toEqual(['Auto Update','Check for Updates']);
  } finally { setLanguage('zh-CN'); }
  await mock.commands.get('leanCoach.open')!();
  expect(mock.run).toHaveBeenCalledWith(manifest.contributes.views.leanCoach[0].id+'.focus');
  expect(manifest.contributes.menus['editor/title'][0].command).toBe('leanCoach.open');
});
it('shows recent records newest first and reviews the selected occurrence, even for repeated issues',async()=>{
  const {memory,review}=setup();
  const old = {key:'same',at:Date.now()-5000,fixed:true,topic:'rw',issue:'direction'} as const;
  const latest = {...old,at:Date.now(),fixed:false};
  memory.rows=[{...old,at:Date.now()-month-1000},old,latest];
  mock.pick.mockImplementationOnce(async items=>items[1]);
  await mock.commands.get('leanCoach.history')!();
  const items=mock.pick.mock.calls[0][0];
  expect(items.map((i:{entry:unknown})=>i.entry)).toEqual([latest,old]);
  expect(review).toHaveBeenCalledWith(old);
  const html=memoryHtml(memory,'nonce','0.6.2',old);
  const selected=html.split('<template id="selected">')[1].split('</template>')[0];
  expect(selected).toContain('已修复');
  expect(selected).toContain('data-at="'+old.at+'"');
  expect(selected).not.toContain('未确认');
  expect(memoryHtml(memory,'nonce','0.6.2')).not.toContain('id="selected"');
});
it('does not open forgotten records from a stale picker',async()=>{
  const {memory,review}=setup();
  memory.rows=[{key:'recent',at:Date.now(),fixed:true,issue:'pair',topic:'exact'}];
  mock.pick.mockImplementationOnce(async items=>{memory.rows=[]; return items[0];});
  await mock.commands.get('leanCoach.history')!();
  expect(review).not.toHaveBeenCalled();
  await mock.commands.get('leanCoach.history')!();
  expect(mock.notice).toHaveBeenCalled();
});
