import { t } from '../i18n';
import { lookup, safeName } from './search';
import type { Binder, LeanSnapshot, LemmaInfo } from './types';

export interface LoogleMatch {
  name: string;
  type?: string;
  purpose: string;
  reason: string;
  source: 'local' | 'project' | 'catalog' | 'loogle';
  kind: 'exact' | 'apply' | 'rewrite' | 'related';
  trials: string[];
  missing: string[];
  score: number;
}
type Context = Pick<LeanSnapshot, 'goals' | 'lemmas'>;
type Hit = {name: string; type: string};
type Entry = Pick<LoogleMatch, 'name' | 'source' | 'type' | 'purpose'> & {lemma?:LemmaInfo; hint?:string; weight:number};
export const usableLoogleName = (s:string) => s.length <= 180 && safeName.test(s) &&
  !/^(?:_|by|sorry|admit|sorryAx|fun|let|have|do|match|if|then|else)$/.test(s);

// Small offline index of patterns. These shapes support finding a candidate,
// never stand in for the actual type in the user's environment.
const shapes = new Map<string,string>([
  ['And.intro','{a b : Prop} : a → b → a ∧ b'],
  ['And.left','{a b : Prop} : a ∧ b → a'],
  ['And.right','{a b : Prop} : a ∧ b → b'],
  ['Or.inl','{a b : Prop} : a → a ∨ b'],
  ['Or.inr','{a b : Prop} : b → a ∨ b'],
  ['Iff.intro','{a b : Prop} : (a → b) → (b → a) → (a ↔ b)'],
  ['Iff.mp','{a b : Prop} : (a ↔ b) → a → b'],
  ['Iff.mpr','{a b : Prop} : (a ↔ b) → b → a'],
  ['Eq.symm','{a b : α} : a = b → b = a'],
  ['Eq.trans','{a b c : α} : a = b → b = c → a = c'],
  ['Nat.ne_of_lt','{a b : Nat} : a < b → a ≠ b'],
  ['Nat.ne_of_gt','{a b : Nat} : b < a → a ≠ b'],
  ['Nat.le_of_lt','{a b : Nat} : a < b → a ≤ b'],
  ['Nat.zero_le','(a : Nat) : 0 ≤ a'],
  ['Nat.lt_succ_self','(a : Nat) : a < a.succ'],
  ['Nat.succ_ne_self','(a : Nat) : a.succ ≠ a'],
  ['Nat.succ_eq_add_one','(a : Nat) : a.succ = a + 1'],
]);
for (const prefix of ['Nat.','']) {
  const domain = prefix ? 'Nat' : 'α';
  for (const [name, body] of Object.entries({
    add_zero:'a + 0 = a', zero_add:'0 + a = a', mul_zero:'a * 0 = 0', zero_mul:'0 * a = 0',
    add_comm:'a + b = b + a', mul_comm:'a * b = b * a',
    add_assoc:'a + b + c = a + (b + c)', mul_assoc:'a * b * c = a * (b * c)',
  })) shapes.set(prefix+name,'('+(body.includes('c')?'a b c':body.includes('b')?'a b':'a')+' : '+domain+') : '+body);
  shapes.set(prefix+'lt_trans','{a b c : '+domain+'} : a < b → b < c → a < c');
  shapes.set(prefix+'le_trans','{a b c : '+domain+'} : a ≤ b → b ≤ c → a ≤ c');
  shapes.set(prefix+'le_antisymm','{a b : '+domain+'} : a ≤ b → b ≤ a → a = b');
}
const extra = new Map<string,[string,string]>([
  ['Nat.ne_of_lt',['严格小于推出不相等','Strict inequality implies inequality']],
  ['Nat.ne_of_gt',['严格大于推出不相等','Greater than implies inequality']],
  ['Nat.le_of_lt',['小于推出小于等于','Less than implies at most']],
  ['Nat.lt_succ_self',['自然数小于自己的后继','Less than the successor']],
  ['Nat.succ_ne_self',['后继不等于原数','Successor differs from the original number']],
  ['Nat.zero_le',['自然数非负','Natural numbers are nonnegative']],
  ['Eq.symm',['等式两边互换','Symmetry of equality']],
  ['Eq.trans',['等式传递','Transitivity of equality']],
]);

// A bounded structural approximation for ranking, not a parser for Lean.
// Only fixed templates and simple names may become trial code.
interface Expr { op:string; args:Expr[]; text:string }
type Bindings = Map<string,Expr>;
const atom = (op:string):Expr=>({op,args:[],text:op});
function tokens(s:string):string[] {
  const input=s.replaceAll('<->','↔').replaceAll('->','→').replaceAll('!=','≠').replaceAll('<=','≤').replaceAll('>=','≥');
  return input.match(/"(?:[^"\\]|\\.)*"|«[^»]*»|\??[\p{L}\p{N}\p{M}_'.]+|:=|\S/gu) ?? [];
}
function topLevel(ts:string[], select:(token:string)=>boolean) {
  const indices:number[]=[];
  let depth=0;
  for(let i=0;i<ts.length;i++){
    const c=ts[i];
    if('([{⟨'.includes(c))depth++;
    else if(')]}⟩'.includes(c))depth--;
    else if(!depth && select(c)) indices.push(i);
  }
  return indices;
}
function split(ts:string[], delim:string) {
  const out:string[][]=[];
  let start=0;
  for(const pos of topLevel(ts,x=>x===delim)){out.push(ts.slice(start,pos));start=pos+1;}
  return [...out,ts.slice(start)];
}
const precedence=['→','↔','∨','∧','= ≠ ≤ ≥ < > ∈ ∉ ⊆ ∣','+ - ∪','* / ∩','^'];
function expression(ts:string[], depth=0):Expr {
  if(ts.length>180||depth>20||ts[0]==='∀'||ts[0]==='∃')return atom(ts.join(' '));
  if(ts.length===1){
    if(ts[0].endsWith('.succ')) return {op:'Nat.succ',args:[atom(ts[0].slice(0,-5))],text:ts[0]};
    return atom(ts[0]);
  }
  const text=ts.join(' ');
  const free=topLevel(ts,()=>true);
  if(!free.length&&ts[0]==='('&&ts.at(-1)===')')return expression(ts.slice(1,-1),depth+1);
  const sub=(arr:string[])=>expression(arr,depth+1);
  for(const ops of precedence){
    const indices=free.filter(i=>i>0 && i<ts.length-1 && ops.split(' ').includes(ts[i]));
    const pos=['→','∧','∨','^'].includes(ops)?indices[0]:indices.at(-1);
    if(pos!==undefined)return {op:ts[pos],args:[sub(ts.slice(0,pos)),sub(ts.slice(pos+1))],text};
  }
  if(free[0]===0 && ts.length>1) {
    if(free.length===ts.length)return {op:ts[0],args:ts.slice(1).map(x=>sub([x])),text};
    return {op:ts[0],args:[sub(ts.slice(1))],text};
  }
  return atom(text);
}
function same(p:Expr,q:Expr):boolean {
  return p.op===q.op && p.args.length===q.args.length && p.args.every((a,i)=>same(a,q.args[i]));
}
function matches(pattern:Expr, target:Expr, vars:Set<string>, bind:Bindings):boolean {
  if(!pattern.args.length && pattern.op==='_')return true;
  if(!pattern.args.length && (vars.has(pattern.op)||pattern.op.startsWith('?'))){
    const value=bind.get(pattern.op);
    if(value)return same(value,target);
    bind.set(pattern.op,target);return true;
  }
  return pattern.op===target.op && pattern.args.length===target.args.length &&
    pattern.args.every((a,i)=>matches(a,target.args[i],vars,bind));
}
function contains(tree:Expr,pat:Expr):boolean{
  return matches(pat,tree,new Set(),new Map()) || tree.args.some(x=>contains(x,pat));
}
function mentions(tree:Expr,name:string):boolean{
  return tree.op===name || tree.args.some(a=>mentions(a,name));
}
function substitute(p:Expr, map:Bindings):Expr {
  if(!p.args.length)return map.get(p.op)??p;
  return {...p,args:p.args.map(x=>substitute(x,map))};
}
interface Rule {
  vars:Set<string>; conclusion:Expr; premises:Expr[]; arguments:(string|number)[];
  domains:Map<string,string>;
}
// Handle both #check-like ∀ types and Loogle's ppSignature binder prefix.
// Prefer Lean's telescope whenever the project has supplied one.
function ruleFor(entry:Entry):Rule|undefined {
  const type=entry.type||entry.hint;
  if(!type||type.length>1800)return;
  let body=tokens(type);
  const binders:Binder[]=[];
  const info=entry.lemma;
  if(info?.conclusion && info.binders.length){
    binders.push(...info.binders);body=tokens(info.conclusion);
  }else{
    const universal=body[0]==='∀';
    const colon=topLevel(body,x=>x===(universal?',':':'))[0];
    if(colon!==undefined){
      const params=body.slice(universal?1:0,colon);
      body=body.slice(colon+1);
      for(let i=0;i<params.length;){
        const open=params[i];
        const close=open==='('?')':open==='{'?'}':open==='['?']':undefined;
        const end=close?params.indexOf(close,i+1):params.length;
        if(end<0)return;
        const chunk=params.slice(i+Number(end<params.length),end);
        const k=chunk.indexOf(':');
        if(open!=='[')for(const name of chunk.slice(0,k<0?chunk.length:k)){
          binders.push({name,kind:open==='{'?'implicit':'explicit',type:k<0?'':chunk.slice(k+1).join(' ')});
        }
        i=end+1;
      }
    }
  }
  if(!body.length || body.length>180 || binders.length>40)return;
  const vars=new Set<string>(), premises:Expr[]=[], args:(string|number)[]=[];
  for(const [i,b] of binders.entries()){
    if(b.kind==='instance')continue;
    if(body.includes(b.name)||body.includes(b.name+'.succ')||binders.slice(i+1).some(p=>tokens(p.type).includes(b.name))){
      vars.add(b.name);
      if(b.kind==='explicit')args.push(b.name);
    }else if(b.kind==='explicit')args.push(premises.push(expression(tokens(b.type)))-1);
  }
  const chain=split(body,'→');
  const conclusion=expression(chain.pop()!);
  for(const premise of chain)args.push(premises.push(expression(premise))-1);
  // Type parameters that occur only in the types of other binders are
  // inferred by Lean. Do not make α in {α : Type} (x : α) a visible hole.
  for(const name of vars)if(!mentions(conclusion,name)&&!premises.some(p=>mentions(p,name)))vars.delete(name);
  const domains=new Map(binders.filter(b=>vars.has(b.name)).map(b=>[b.name,b.type]));
  return {vars,conclusion,premises,arguments:args,domains};
}

function filters(query:string) {
  return split(tokens(query),',').map(parts=>{
    if(parts[0]?.startsWith('"')){
      const term=parts[0].replace(/^"|"$/g,'').toLowerCase();
      return (e:Entry)=>parts.length===1 && !!term && e.name.toLowerCase().includes(term);
    }
    const goal=parts[0]==='⊢';
    const pattern=expression(parts.slice(goal?1:0));
    return (e:Entry,r?:Rule)=>{
      if(!r)return false;
      if(goal)return matches(pattern,r.conclusion,new Set(),new Map());
      if(parts.length===1 && usableLoogleName(parts[0]))return tokens(e.type??e.hint??'').includes(parts[0])
        || [r.conclusion,...r.premises].some(expr=>mentions(expr,parts[0]));
      return [r.conclusion,...r.premises].some(expr=>contains(expr,pattern));
    };
  });
}
type Local={name:string;expr:Expr};
type Plan=Pick<LoogleMatch,'kind'|'score'|'reason'|'trials'|'missing'>;

// Similar notation need not indicate the same domain. Only compare known
// concrete types, leaving type variables, coercions and instances to Lean.
function domainMismatch(rule:Rule, bind:Bindings, locals:Local[]) {
  const base=(name:string)=>{
    const expanded=name==='ℕ'?'Nat':name==='ℤ'?'Int':name==='ℚ'?'Rat':name==='ℝ'?'Real':name;
    if(expanded.includes('.') && safeName.test(expanded))return expanded;
    return /^(?:Nat|Int|Rat|Real|Bool|String|Char|Fin|BitVec|UInt\d+|Int\d+|USize|ISize|List|Array|Option)$/.test(expanded)?expanded:undefined;
  };
  for(const [key,expr] of bind){
    const expected=base(rule.domains.get(key)?.split(' ')[0]??'');
    if(!expected)continue;
    const actual=expr.op==='Nat.succ'?'Nat':!expr.args.length&&base(locals.find(l=>l.name===expr.op)?.expr.op??'');
    if(actual&&actual!==expected)return t(`这条规则要求 ${expected}，这里的 ${expr.text} 是 ${actual}。`,
      `This rule expects ${expected}, but ${expr.text} has type ${actual} here.`);
  }
}

function applyPlan(name:string, rule:Rule, target:Expr, locals:Local[]):Plan|undefined{
  const {vars,conclusion,premises}=rule;
  const initial:Bindings=new Map();
  if(!matches(conclusion,target,vars,initial) || premises.length>12)return;
  // Keep several possible intermediate terms. For transitivity, both
  // a = b and a = d may fit the first premise but only b = c is known.
  type Path={bind:Bindings;used:(string|undefined)[];count:number};
  let paths:Path[]=[{bind:initial,used:[],count:0}];
  for(const p of premises){
    const next:Path[]=[];
    for(const path of paths){
      let found=0;
      for(const h of locals){
        const bind=new Map(path.bind);
        if(h.name===name || same(h.expr,target) || !matches(p,h.expr,vars,bind))continue;
        next.push({bind,used:[...path.used,h.name],count:path.count+1});
        if(++found===8 || bind.size===path.bind.size)break;
      }
      if(!found)next.push({...path,used:[...path.used,undefined]});
    }
    paths=next.sort((a,b)=>b.count-a.count).slice(0,8);
  }
  const {bind,used}=paths[0];
  if(domainMismatch(rule,bind,locals))return;
  const given=used.filter(Boolean);
  // A bare variable as the conclusion of e.g. Iff.mp alone is not a
  // meaningful match. Require evidence for the actual equivalence.
  if((vars.has(conclusion.op)&&!used[0]) || (!given.length&&vars.size>bind.size))return;
  if(premises.some(p=>same(substitute(p,bind),target)))return;
  const missing=premises.flatMap((p,i)=>used[i]?[]:
    [tokens(p.text).map(x=>bind.get(x)?.text??(vars.has(x)?'?'+x:x)).join(' ')]);
  const args=rule.arguments.map(x=>typeof x==='number'?used[x]:bind.get(x)?.text);
  const canFill=args.length<=12 && args.every(arg=>arg && locals.some(h=>h.name===arg));
  const trials=['apply '+name];
  if(canFill)trials.unshift('exact '+[name,...args].join(' '));
  const evidence=given.join(t('、',', '));
  const how=given.length?t('可尝试用 '+evidence+' 提供前提。','Try using '+evidence+' for the premises.')
    :t('结论与目标的结构匹配。','The conclusion has the shape of the goal.');
  return {kind:'apply',score:missing.length? (given.length?695:570)-Math.min(10,missing.length) : given.length?855:810,
    reason:how,missing,trials};
}

function rewritePlan(name:string, rule:Rule, target:Expr, locals:Local[]):Plan|undefined{
  const {conclusion,vars}=rule;
  if(rule.premises.length || !['=','↔'].includes(conclusion.op)||conclusion.args.length!==2)return;
  let best:Plan|undefined;
  for(const reverse of [false,true]){
    const [from,to]=reverse?[...conclusion.args].reverse():conclusion.args;
    if(vars.has(from.op)||same(from,to))continue;
    const code='rw ['+(reverse?'← ':'')+name+']';
    const direction=reverse?t('从右往左','right to left'):t('从左往右','left to right');
    const replace=(e:Expr):Expr|undefined=>{
      const bind:Bindings=new Map();
      if(matches(from,e,vars,bind) && bind.size===vars.size && !domainMismatch(rule,bind,locals))return substitute(to,bind);
      for(let i=0;i<e.args.length;i++){
        const sub=replace(e.args[i]);
        if(sub){const args=e.args.slice();args[i]=sub;return {...e,args};}
      }
    };
    const changed=replace(target);
    const offer=(score:number,reason:string,trial:string)=>{
      const prev=best?.trials??[];
      if(!best||best.score<score)best={kind:'rewrite',score,reason,trials:[trial,...prev],missing:[]};
      else best.trials.push(trial);
    };
    if(changed&&!same(changed,target)){
      const closed=['=','↔'].includes(changed.op)&&same(changed.args[0],changed.args[1]);
      const known=locals.find(l=>l.name!==name&&same(l.expr,changed));
      const reason=closed?t(`${direction}改写，尝试让目标两边相同。`,`Rewrite ${direction} to align the two sides.`)
        :known?t(`${direction}改写目标，尝试对上条件 ${known.name}。`,`Rewrite the goal ${direction} to match ${known.name}.`)
        :t(`目标中有「${from.text}」这样的部分，可尝试${direction}改写。`,`The goal contains a match for ${from.text}. Try rewriting ${direction}.`);
      offer(closed?873:known?762:475,reason,code);
    }
    for(const h of locals){
      if(h.name===name || same(target,h.expr))continue;
      const next=replace(h.expr);
      if(next&&same(next,target)){
        offer(759,t(`${direction}改写条件 ${h.name}，尝试让它与目标一致。`,`Rewrite ${h.name} ${direction} to match the goal.`),code+' at '+h.name);
        break;
      }
    }
  }
  return best;
}

const descriptions = new Map<string,string>();
function description(name:string) {
  const key=t('zh','en')+name;
  if(!descriptions.has(key)){
    const base=name.replace(/^Nat\./,'');
    const row=lookup(name).find(x=>x.name===name)??lookup(base).find(x=>x.name===base);
    descriptions.set(key,row?.purpose??'');
  }
  return descriptions.get(key)!;
}

/** Rank candidates heuristically and leave verification to the active Lean
 * project. hits must come from this exact Loogle query. A local declaration
 * shadows equally named imported declarations, as it does in Lean. */
export function rankLoogle(query:string,snapshot?:Context,hits:readonly Hit[]=[],limit=30):LoogleMatch[]{
  const q=query.trim();
  const goal=snapshot?.goals[0];
  if(!q&&!goal&&!hits.length || q.length>512 || limit<=0)return [];
  const structured=/[",⊢?=+*≤≥≠<>∧∨↔→∈∣∩∪]|(?:^|\s)_(?:$|\s)/.test(q);
  const predicates=structured?filters(q):[];
  const entries=new Map<string,Entry>();
  const put=(entry:Entry)=>{if(usableLoogleName(entry.name))entries.set(entry.name,entry);};
  const words=new Set<string>();
  // A quoted substring must search the entire built-in glossary, even
  // when its matching names are outside lookup('')'s first thirty rows.
  const quoted=q.match(/"([^"]+)"/)?.[1]??'';
  const rows=lookup(structured?quoted:q,snapshot);
  const strong=q&&!structured&&rows.some(m=>m.score>=100);
  for(const m of rows){
    if(strong&&m.score<100)continue;
    if(q&&!structured)words.add(m.name);
    if(!q&&m.score<=2)continue;
    put({name:m.name,purpose:m.purpose,source:'catalog',weight:m.score});
  }
  for(const [name,hint] of shapes){
    const label=extra.get(name);
    const purpose=label?t(...label):description(name);
    if(q&&!structured&&label&&label.some(s=>s.toLowerCase().includes(q.toLowerCase())))words.add(name);
    put({name,purpose,hint,source:'catalog',weight:entries.get(name)?.weight??0});
  }
  const names=new Set(hits.map(h=>h.name));
  for(const hit of hits)put({name:hit.name,type:hit.type,purpose:entries.get(hit.name)?.purpose??'',source:'loogle',weight:25});
  for(const lemma of snapshot?.lemmas??[])put({name:lemma.name,type:lemma.type,lemma,
    purpose:entries.get(lemma.name)?.purpose??'',source:lemma.local?'local':'project',weight:30});
  const seen=new Set<string>(), locals:Local[]=[];
  for(const h of [...goal?.hypotheses??[]].reverse()){
    if(!usableLoogleName(h.name)||seen.has(h.name))continue;
    seen.add(h.name);
    const lemma=entries.get(h.name)?.lemma;
    const localInfo=lemma?.local?lemma:undefined;
    put({name:h.name,type:h.type,source:'local',purpose:t('当前条件','Local hypothesis'),weight:40,lemma:localInfo});
    if(!localInfo?.hasSorry)locals.push({name:h.name,expr:expression(tokens(h.type))});
  }
  const target=goal&&expression(tokens(goal.type));
  const natural=!!target && (mentions(target,'Nat.succ') ||
    goal?.hypotheses.some(h=>/^(Nat|ℕ)$/.test(h.type)&&mentions(target,h.name)));
  const results:LoogleMatch[]=[];
  for(const entry of entries.values()){
    const {name,source,type,lemma}=entry;
    const hit=source!=='local'&&names.has(name);
    const queryBoost=q===name?2500:q.toLowerCase()===name.toLowerCase()?1200:0;
    const rule=ruleFor(entry);
    if(q&&!hit){
      if(structured){
        if(!predicates.every(p=>p(entry,rule)))continue;
      }else if(!words.has(name)&&!name.toLowerCase().includes(q.toLowerCase())&&
        !entry.purpose.toLowerCase().includes(q.toLowerCase())&&
        !(q.includes('.')&&rule&&[rule.conclusion,...rule.premises].some(expr=>mentions(expr,q))))continue;
    }
    const nat=name.startsWith('Nat.');
    if(!q&&nat&&!natural&&source==='catalog')continue;
    let plan:Plan|undefined;
    if(target&&!lemma?.hasSorry){
      const direct=type && same(expression(tokens(type.replace(/^\s*:/,''))),target);
      if(direct)plan={kind:'exact',score:950,trials:['exact '+name],missing:[],
        reason:t('类型与当前目标相同，可以直接尝试。','Its type matches the goal. Try using it directly.')};
      if(rule){
        const rw=rewritePlan(name,rule,target,locals);
        const app=applyPlan(name,rule,target,locals);
        for(const p of [rw,app])if(p){
          if(!plan||p.score>plan.score)plan={...p,trials:[...p.trials,...plan?.trials??[]]};
          else plan.trials.push(...p.trials);
        }
      }
    }
    if(!plan){
      if(!q&&!hit&&!(entry.weight>=10&&source==='catalog'&&!entry.hint))continue;
      const bindings:Bindings=new Map();
      const mismatch=target&&rule&&matches(rule.conclusion,target,rule.vars,bindings)
        ?domainMismatch(rule,bindings,locals):undefined;
      const reason=lemma?.hasSorry?t('这条声明依赖占位证明，不能用于试写。','This declaration relies on a placeholder proof. Trial disabled.')
        :mismatch?mismatch
        :!q&&!hit?t('目标中有相关的符号。','The goal uses a related symbol.')
        :hit?t('符合本次 Loogle 查询。','Matches the Loogle query.')
        :structured?t('符合本地名称或类型模式。','Matches the local name or type pattern.')
        :t('名称或用途与查询相关。','The name or purpose matches your query.');
      const trials=target&&!lemma?.hasSorry?[...(rule&&['=','↔'].includes(rule.conclusion.op)?['rw ['+name+']','rw [← '+name+']']:[]),'apply '+name]:[];
      plan={kind:'related',reason,trials,missing:[],score:mismatch?50:150};
    }
    const boost=source==='catalog'?(nat&&natural?14:0)+Math.min(10,entry.weight):entry.weight;
    const purpose=entry.purpose===type?'':entry.purpose;
    results.push({name,type,purpose,source,...plan,trials:[...new Set(plan.trials)].filter(code=>code.length<=500).slice(0,5),
      score:plan.score+boost+queryBoost+(hit?4000:0)});
  }
  // Empty searches should not pad useful one-step suggestions with loose
  // symbol matches, or with generic rules that introduce extra work.
  const confident=!q&&results.some(r=>r.score>=750);
  return results.filter(r=>!confident||r.score>=750||names.has(r.name))
    .sort((a,b)=>b.score-a.score).slice(0,limit);
}
