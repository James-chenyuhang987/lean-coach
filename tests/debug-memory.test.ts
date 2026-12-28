import { expect, it } from 'vitest';
import { defaults, debugInfo, month, recent, record, type Memory } from '../src/core/debug';
import type { AnalysisSnapshot } from '../src/core/types';
import { memoryHtml } from '../src/ui/memory';
import { renderPanelHtml } from '../src/ui/html';
const snap = { source:'-- private proof', diagnostic:{severity:1,message:'private error'},
  facts:{diagnosticKind:'rw_pattern_not_found',tacticKind:'rw',rwPattern:'0 + x'},
  goals:[{ type:'x + 0 = x', hypotheses:[] }] } as unknown as AnalysisSnapshot;
const create = ():Memory=>({prefs:{...defaults},rows:[]});
it('deduplicates a pending diagnosis, tracks a recurrence, and excludes the current record',()=>{
  const m=create();
  const row=record(m,'id',snap)!;
  expect(record(m,'id',snap)).toBe(row);
  expect(debugInfo(snap,undefined,m,row).recall).toBeUndefined();
  row.fixed=true;
  const next=record(m,'id',snap);
  expect(debugInfo(snap,undefined,m,next).recall).toContain('1 次已确认修复');
  expect(JSON.stringify(m)).not.toContain('private');
  m.prefs.enabled=false;
  expect(debugInfo(snap,undefined,m,next).recall).toBeUndefined();
  expect(record(m,'other',snap)).toBeUndefined();
  expect(m.rows).toHaveLength(2);
});
it('limits local retention and respects the preference to hide previous mistakes',()=>{
  const m=create();
  for (let i=0;i<305;i++) record(m,String(i),snap,undefined,100+i);
  expect(m.rows).toHaveLength(300);
  expect(recent(m.rows,month+404)).toHaveLength(0);
  m.prefs.visual=false;
  expect(debugInfo(snap,undefined,m).compare).toBeUndefined();
});
it('keeps the map honest on first use and separates the Debug UI from lessons',()=>{
  const m=create();
  expect(memoryHtml(m,'abc')).toContain('等待首次诊断');
  expect(memoryHtml(m,'abc','0.6.1')).toContain('我的 · v0.6.1');
  record(m,'id',snap);
  expect(memoryHtml(m,'abc')).toContain('data-select="error-pattern"');
  const html=renderPanelHtml({mode:'debug',debug:debugInfo(snap,undefined,m,m.rows[0]),status:'hint',sessionId:'id',
    layer:1,title:'原提示',text:'原解释',canAdvance:true,canAskModel:true},'abc','');
  expect(html).toContain('id="mine"');
  expect(html).toContain('为什么会报错？');
  expect(html).not.toContain('给个提示');
  expect(html).not.toContain('原解释');
});
