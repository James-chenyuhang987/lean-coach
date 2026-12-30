import { t } from '../i18n';
import type { LoogleResult } from '../lean/loogle';
import { rankLoogle, type LoogleMatch } from './loogle';
import { safeName } from './search';
import { readStatement } from './readStatement';
import type { ExperimentResult, Goal, LeanSnapshot, LemmaInfo } from './types';

// These functions are all bound to the same immutable document and cursor.
// No command, position or file name supplied by the webview is executed.
export interface SearchContext {
  document?: string;
  step?: LeanSnapshot;
  waiting?: boolean;
  limit?: number;
  inspect?: (names: string[]) => Promise<LemmaInfo[]>;
  run?: (code: string) => Promise<ExperimentResult>;
  find?: (query: string, signal: AbortSignal, stdOnly:boolean) => Promise<LoogleResult>;
  live: () => boolean;
}

export function goalPattern(goal: Goal): string | undefined {
  // In a library query there are no free local variables. Preserve repeated
  // variables, e.g. x + 0 = x becomes ⊢ ?a + 0 = ?a.
  const locals = new Map(goal.hypotheses.map(h => [h.name, h.type]));
  const variables = new Map<string,string>();
  const input = goal.type.replace(/\s+/g,' ').trim();
  if (!input || input.length > 350 || /[∀∃λ⟨⟩{\[«?†]/u.test(input)) return;
  const result = input.replace(/[\p{L}_][\p{L}\p{N}_'.]*/gu, name => {
    const [id, ...suffix] = name.split('.');
    if (!locals.has(id)) return name;
    if (!variables.has(id)) variables.set(id,'?x'+(variables.size+1));
    if (!suffix.length) return variables.get(id)!;
    if (suffix.join('.') === 'succ' && /^(Nat|ℕ)$/.test(locals.get(id)!)) return '(Nat.succ '+variables.get(id)!+')';
    return '_';
  });
  if (/^(?:\?x\d+|_)$/.test(result)) return;
  return '⊢ '+result;
}

type Status = 'closed' | 'progress' | 'unchanged' | 'rejected' | 'timeout' | 'error';
interface Check { status: Status; lines: string[] }
export function describeTrial(result: ExperimentResult, before: Goal[]): Check {
  if (result.status !== 'accepted') {
    const text = result.status === 'timeout' ? t('检查超时，可重试。','Check timed out. Try again.')
      : result.status === 'rejected' ? t('这条写法在此处未通过。','This step did not work here.')
      : t('本次无法读取检查结果。','Could not read a check result.');
    const lines = [text];
    if (result.status==='rejected' && result.message) lines.push(result.message.slice(0,400));
    return { status:result.status, lines };
  }
  if (result.closed && !result.remainingGoals.length) return {
    status:'closed', lines:[t('Lean 已验证，这一步能完成当前目标。','Lean verified this step closes the current goal.')]
  };
  if (!result.changed) return {status:'unchanged',lines:[t('指令通过了，目标和条件没有变化。','The step was accepted without changing the goal or hypotheses.')]};
  const lines = [result.closed
    ? t('这一步完成了当前目标，其他目标仍需证明。','This closes the current goal. Other goals remain.')
    : t('Lean 已验证这一步，接下来还要证明','Lean verified this step. Remaining goals')];
  for (const g of result.remainingGoals.slice(0,5)) {
    const old = before.find(b=>b.id===g.id) ?? before[0];
    const changed = g.hypotheses.filter(h=> !old?.hypotheses.some(p=>p.name===h.name && p.type===h.type));
    if (changed.length) lines.push(t('条件变化　','Changed hypotheses　')+changed.map(h=>h.name+' : '+h.type).join(', '));
    lines.push('⊢ '+g.type);
    const ready = g.hypotheses.find(h=>h.type===g.type && safeName.test(h.name));
    if (ready) lines.push(t('已有同类型的条件，可尝试 exact ','A matching hypothesis is available. Try exact ')+ready.name);
  }
  if (result.remainingGoals.length>5) lines.push(t('另有 '+(result.remainingGoals.length-5)+' 个目标。',(result.remainingGoals.length-5)+' more goals.'));
  return {status:result.closed?'closed':'progress',lines};
}

interface Row extends LoogleMatch {
  module?: string;
  doc?: string;
  unavailable?: string;
  checks: (Check | undefined)[];
  readings: string[];
}
export interface SearchBoard {
  type:'loogle';
  id:number;
  contextId:number;
  query:string;
  target?:string;
  pattern?:string;
  hypotheses: {name:string;type:string}[];
  rows:Row[];
  more:boolean;
  compare:number;
  stdOnly:boolean;
  finding:boolean;
  checking:boolean;
  resolving:boolean;
  waiting:boolean;
  notice?:string;
  suggestions?:string[];
  copied?:string;
}

function engineNote(result?:LoogleResult) {
  if (!result) return;
  if (result.status==='ok') {
    const count = result.total ?? result.hits.length;
    const suffix = !result.hits.length ? t(' · 下方保留本地结果',' · Showing local results')
      : count>result.hits.length ? t(' · 从前 '+result.hits.length+' 条中推荐',' · Ranked from the first '+result.hits.length) : '';
    return 'Loogle · '+(result.module || 'Lean')+' · '+count+t(' 条匹配',' matches')+suffix;
  }
  return [result.message, t('已保留本地结果。','Local results are still available.')].filter(Boolean).join(' ');
}

const best = (row:Row) => {
  if (row.checks.some(c=>c?.status==='closed')) return 3;
  if (row.checks.some(c=>c?.status==='progress')) return 2;
  if (row.unavailable) return -1;
  return 1;
};

/** All volatile search state belongs to one reader. Moving to another
 * statement discards every previous Lean check, including late replies.
 * Only explicit library searches are reusable within the same document. */
export class LoogleSession {
  private context:SearchContext={live:()=>true};
  private active=false;
  private query='';
  private stdOnly=true;
  private revision=0;
  private viewId=0;
  private contextId=0;
  private count=6;
  private timer?:ReturnType<typeof setTimeout>;
  private abort?:AbortController;
  private result?:LoogleResult;
  private resolving=false;
  private checking=false;
  private actions:string[][]=[];
  private compare:string[]=[];
  private known=new Map<string,LemmaInfo | undefined>();
  private checks=new Map<string,Check>();
  private copied?:string;
  constructor(private send:(state:SearchBoard)=>void, private copy:(code:string)=>PromiseLike<void>) {}

  private live(revision:number) { return this.active && revision===this.revision && this.context.live(); }
  private reset() {
    ++this.revision;
    clearTimeout(this.timer);
    this.resolving=false;
    this.checking=false;
    this.actions=[];this.compare=[];this.copied=undefined;
  }
  private cancelFind() { this.abort?.abort(); this.abort=undefined; this.result=undefined; }
  setContext(next:SearchContext) {
    ++this.contextId;
    if (this.context.document!==next.document) this.cancelFind();
    this.reset();
    this.known.clear();this.checks.clear();this.count=6;
    this.context=next;
    this.update();
  }
  open(active:boolean) {
    if (active===this.active) return;
    this.reset();
    this.active=active;
    if (active) this.update();
    else if (this.abort) this.cancelFind();
  }
  dispose() { this.open(false); this.cancelFind(); this.context={live:()=>false};this.checks.clear();this.known.clear(); }

  private matches():Row[] {
    const {step,run}=this.context;
    const scope=Object.fromEntries((step?.goals[0]?.hypotheses??[]).map(h=>[h.name,h.type]));
    const lemmas=[...(step?.lemmas??[]),...[...this.known.values()].filter((v):v is LemmaInfo=>!!v)];
    const hits=this.result?.hits ?? [];
    const metadata=new Map(hits.map(hit=>[hit.name,hit]));
    const ranked=rankLoogle(this.query,{goals:step?.goals??[],lemmas},hits,50);
    return ranked.filter(r=>!hits.length||metadata.has(r.name)).map(r=>{
      const hit=metadata.get(r.name);
      const info=this.known.get(r.name) ?? step?.lemmas.find(l=>l.name===r.name);
      const unavailable=info?.hasSorry ? t('依赖未完成的证明，已停用试写。','Uses an unfinished proof. Trial unavailable.')
        : this.known.has(r.name) && !info && r.source!=='local' ? t('当前导入和作用域中未找到。','Not found in the current imports or scope.') : undefined;
      const trials=unavailable||!run||!step?.goals.length ? [] : r.trials;
      return {...r,type:info?.type??r.type,module:hit?.module,doc:hit?.doc,unavailable,trials,
        readings:trials.map(code=>readStatement(code,scope).summary),
        checks:trials.map(code=>this.checks.get(code))};
    }).sort((a,b)=>best(b)-best(a));
  }
  private publish(list=this.matches()) {
    if(!this.live(this.revision))return;
    const {step,waiting,limit}=this.context;
    const goal=step?.goals[0];
    const rows=list.slice(0,this.count);
    this.actions=rows.map(r=>r.trials);
    const options=rows.filter(r=>r.trials.length);
    const first=options.length===1 ? options[0].trials : options.map(r=>r.trials[0]);
    this.compare=first.filter(code=>!this.checks.has(code)).slice(0,Math.min(3,limit??3));
    this.send({type:'loogle',id:++this.viewId,contextId:this.contextId,query:this.query,stdOnly:this.stdOnly,rows,target:goal?.type,pattern:goal&&goalPattern(goal),
      hypotheses:goal?.hypotheses.map(({name,type})=>({name,type}))??[],more:rows.length<list.length,
      compare:this.compare.length,finding:!!this.abort,checking:this.checking,resolving:this.resolving,
      waiting:!!waiting,notice:engineNote(this.result),suggestions:this.result?.suggestions,copied:this.copied});
  }
  private update() {
    const rev=this.revision;
    if (!this.live(rev))return;
    const rows=this.matches();
    const {inspect,waiting}=this.context;
    const names=[...new Set([this.query.trim(),...rows.slice(0,this.count).map(r=>r.name)])]
      .filter(name=>name.length<=150 && safeName.test(name) && !this.known.has(name)).slice(0,20);
    this.resolving=!!inspect && !waiting && !!names.length;
    this.publish(rows);
    if (!inspect||!this.resolving)return;
    this.timer=setTimeout(async()=>{
      if(!this.live(rev))return;
      try{
        const lemmas=await inspect(names);
        if(!this.live(rev))return;
        for(const name of names)this.known.set(name,lemmas.find(l=>l.name===name));
        while(this.known.size>160)this.known.delete(this.known.keys().next().value!);
      }catch{ /* Retain the offline suggestions, without claiming they were checked. */ }
      if(!this.live(rev))return;
      this.resolving=false;
      this.publish();
    },180);
  }
  private async find() {
    if(!this.query.trim()||this.abort)return;
    const controller=this.abort=new AbortController();
    const {find}=this.context;
    this.publish();
    let result:LoogleResult;
    try {
      result=find?await find(this.query.trim(),controller.signal,this.stdOnly)
        : {status:'unavailable',hits:[],message:t('请先打开受信任的本地 Lake 项目。','Open a trusted local Lake project first.')};
    } catch {result={status:'error',hits:[],message:t('本机 Loogle 运行失败。','Local Loogle could not run.')};}
    if(controller.signal.aborted||controller!==this.abort)return;
    this.abort=undefined;
    this.result=result;
    this.reset();this.count=6;this.update();
  }
  private async check(codes:string[]) {
    const {run,step}=this.context;
    if(!run||!step?.goals.length||this.checking||this.resolving||!codes.length)return;
    const rev=this.revision;
    this.checking=true;this.publish();
    for(const code of codes) {
      if(!this.live(rev))return;
      try{
        const result=await run(code);
        if(!this.live(rev))return;
        this.checks.set(code,describeTrial(result,step.goals));
      }catch{
        if(!this.live(rev))return;
        this.checks.set(code,{status:'error',lines:[t('无法检查这一步，请稍后重试。','Could not check this step. Try again later.')]});
      }
    }
    this.checking=false;this.publish();
  }

  async receive(message:{type:string;query?:unknown;stdOnly?:boolean;id?:number;row?:number;action?:number}) {
    if(!this.live(this.revision))return;
    if(message.type==='loogleQuery'||message.type==='loogleFind'){
      if(typeof message.query!=='string'||message.query.length>512)return;
      const stdOnly=message.stdOnly??this.stdOnly;
      // Selecting a hypothesis is a local lookup even if the library was
      // previously searched for the exact same name.
      if(message.query!==this.query||stdOnly!==this.stdOnly||
          (message.type==='loogleQuery'&&(this.result||this.abort))){
        this.stdOnly=stdOnly;
        this.reset();this.cancelFind();this.query=message.query;this.count=6;this.update();
      }
      if(message.type==='loogleFind')await this.find();
      return;
    }
    if(message.id!==this.viewId)return;
    if(message.type==='loogleCancel'){this.cancelFind();this.reset();this.update();return;}
    if(message.type==='loogleMore'){this.reset();this.count+=6;this.update();return;}
    if(message.type==='loogleCompare')return this.check(this.compare);
    const {row,action}=message;
    if(row===undefined||action===undefined||!Number.isInteger(row)||!Number.isInteger(action))return;
    const code=this.actions[row]?.[action];
    if(!code)return;
    if(message.type==='loogleTrial')return this.check([code]);
    if(message.type==='loogleCopy'){
      const rev=this.revision;
      try{await this.copy(code);}catch{return;}
      if(this.live(rev)){this.copied=code;this.publish();}
    }
  }
}
