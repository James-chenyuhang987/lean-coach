import { recent, type Entry, type Memory } from './debug';

export const intervals = [1,3,7,14];
const day = 86400000;
export function reviewQueue(memory:Memory, now=Date.now()) {
  if (!memory.prefs.enabled) return [];
  const groups=new Map<string,{entry:Entry;count:number}>();
  for (const entry of recent(memory.rows,now)) {
    if (entry.issue==='other' || now+day>=entry.at+30*day) continue;
    const key=entry.issue+'/'+(entry.variant ?? '');
    groups.set(key,{entry,count:1+(groups.get(key)?.count ?? 0)});
  }
  return [...groups.values()].map(({entry,count})=>({
    entry,count,due:entry.review?.due ?? entry.at,
    days:intervals[entry.review?.stage ?? 0] ?? 1,
  })).sort((a,b)=>{
    if (a.due>now || b.due>now) return a.due-b.due;
    return b.count-a.count || Number(a.entry.fixed)-Number(b.entry.fixed) || a.due-b.due;
  });
}

// Scheduling is explicit. No response, raw goal or source text is stored.
export function schedule(memory:Memory,key:string,at:number,again:boolean,now=Date.now()) {
  const item=reviewQueue(memory,now).find(i=>i.entry.key===key && i.entry.at===at);
  if(!item || item.due>now) return false;
  const days=again?1:item.days;
  const due=now+days*day;
  if(due>=at+30*day) return false;
  item.entry.review={due,stage:again?0:Math.min(intervals.length-1,(item.entry.review?.stage ?? 0)+1)};
  return true;
}
