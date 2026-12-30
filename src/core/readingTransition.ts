import { maskSource } from '../lean/mask';
import { usableLoogleName } from './loogle';
import type { Goal, Hypothesis, LeanSnapshot } from './types';

interface Change { name:string; before?:string; after?:string }

function named(hypotheses:Hypothesis[]) {
  const entries=new Map<string,string|null>();
  for(const h of hypotheses) {
    const description=h.value===undefined ? h.type : h.type+' := '+h.value;
    entries.set(h.name,entries.has(h.name) ? null : description);
  }
  return entries;
}

function compareHypotheses(left:ReturnType<typeof named>, right:ReturnType<typeof named>) {
  const changes:Change[]=[];
  // A shadowed name is ambiguous. Both complete contexts are still available.
  for(const name of new Set([...left.keys(),...right.keys()])) {
    const before=left.get(name),after=right.get(name);
    if(before===after || before===null || after===null)continue;
    changes.push({name,before,after});
  }
  return changes;
}

function effect(before:Goal[], after:Goal[], locals:ReturnType<typeof named>) {
  if(!after.length)return {kind:'closed'} as const;
  let results=after;
  if(before.length>1){
    // A tactic may remove the current goal and expose an unrelated sibling.
    // Require a complete, unchanged tail before attributing any changes.
    const siblings=before.slice(1);
    const rest=after.slice(-siblings.length);
    if(!before[0].id || siblings.some((g,i)=>!g.id || g.id!==rest[i]?.id || g.type!==rest[i].type) ||
        new Set(before.map(g=>g.id)).size!==before.length || new Set(after.map(g=>g.id)).size!==after.length)
      return {kind:'list'} as const;
    results=after.slice(0,-siblings.length);
    if(!results.length)return {kind:'next'} as const;
  }
  if(results.length>1)return {kind:'split',count:results.length} as const;
  return {kind:'single',changes:compareHypotheses(locals,named(results[0].hypotheses))} as const;
}

/** Only compare states observed for this tactic. In particular, a placeholder
 * may produce an empty array even though no proof was supplied. */
export function readingTransition(step?:LeanSnapshot) {
  if(!step?.goals.length || !step.goalsAfter || step.facts.readingError ||
      !step.tactic.trim() || /^(?:;|<;>)$/.test(step.tactic.trim()) ||
      /\b(?:sorry|admit|sorryAx)\b/.test(maskSource(step.tactic)))return;
  const before=step.goals, after=step.goalsAfter;
  const locals=named(before[0].hypotheses);
  const lookup=[...locals.keys()].filter(name=>locals.get(name)!==null && usableLoogleName(name));
  return {before,after,lookup,...effect(before,after,locals)};
}
