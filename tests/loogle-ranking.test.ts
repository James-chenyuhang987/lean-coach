import { afterEach, describe, expect, it } from 'vitest';
import { rankLoogle } from '../src/core/loogle';
import type { LemmaInfo } from '../src/core/types';
import { setLanguage } from '../src/i18n';

afterEach(()=>setLanguage('zh-CN'));

function context(type:string, locals:Record<string,string>={}, lemmas:LemmaInfo[]=[]) {
  return {goals:[{id:'g',type,hypotheses:Object.entries(locals).map(([name,type])=>({name,type}))}],lemmas};
}
function info(name:string,type:string,options:Partial<LemmaInfo>={}):LemmaInfo {
  return {name,type,conclusion:type,local:false,binders:[],...options};
}

describe('rankLoogle recommendations at the cursor',()=>{
  it('uses the active goal only, prefers exact evidence and avoids unrelated suggestions',()=>{
    const ctx=context('Conclusion',{P:'Prop',step:'Input → Conclusion',hp:'Input',proof:'Conclusion'});
    ctx.goals.push(...context('Other',{later:'Conclusion'}).goals);
    const ranked=rankLoogle('',ctx);
    expect(ranked.map(m=>m.name)).toEqual(['proof','step']);
    expect(ranked[0]).toMatchObject({kind:'exact',source:'local',type:'Conclusion'});
    expect(ranked[0].trials[0]).toBe('exact proof');
    expect(ranked[1].trials).toEqual(['exact step hp','apply step']);
    expect(ranked[1].reason).toContain('hp');
    expect(rankLoogle('',context('Unrelated',{n:'Nat',hp:'P'}))).toEqual([]);
    expect(rankLoogle('',context('x ≠ y',{n:'Nat',x:'Int',y:'Int',h:'x < y'}))
      .some(r=>r.name.startsWith('Nat.'))).toBe(false);
    expect(rankLoogle('')).toEqual([]);
  });
  it('indicates outstanding premises and keeps them aligned with inputs',()=>{
    const partial=context('R',{combine:'P → Q → R',q:'Q'});
    expect(rankLoogle('',partial)[0]).toMatchObject({name:'combine',missing:['P'],kind:'apply',trials:['apply combine']});
    const complete=context('R',{combine:'P → Q → R',q:'Q',p:'P'});
    expect(rankLoogle('',complete)[0].trials[0]).toBe('exact combine p q');
    const conjunction=context('P ∧ Q',{hp:'P'});
    expect(rankLoogle('',conjunction)[0]).toMatchObject({name:'And.intro',missing:['Q']});
  });
  it('uses the right rewrite direction and can transform a condition instead of the goal',()=>{
    const ranked=rankLoogle('',context('y = z',{rename:'x = y',known:'x = z'}));
    expect(ranked[0]).toMatchObject({name:'rename',kind:'rewrite',missing:[]});
    expect(ranked[0].trials).toEqual(['rw [← rename]','rw [rename] at known']);
    expect(ranked[0].reason).toContain('known');
    const equivalent=context('Q',{equiv:'P ↔ Q',h:'P'});
    expect(rankLoogle('equiv',equivalent)[0].trials).toContain('rw [← equiv]');
    expect(rankLoogle('h',context('x₁ = z',{h:'x = y'}))[0].kind).toBe('related');
  });
  it('matches renamed variables, explicit arguments and transitive steps',()=>{
    const ctx=context('r ≠ t',{r:'Nat',t:'Nat',smaller:'r < t'});
    expect(rankLoogle('',ctx)[0].trials[0]).toBe('exact Nat.ne_of_lt smaller');
    const trans=context('A = C',{ab:'A = B',bc:'B = C',decoy:'A = D'});
    expect(rankLoogle('',trans)[0].trials[0]).toBe('exact Eq.trans ab bc');
    const unrelated=context('A = C',{ab:'A = B',dc:'D = C'});
    expect(rankLoogle('Eq.trans',unrelated)[0].trials).not.toContain('exact Eq.trans ab dc');
    const add=rankLoogle('',context('x + 0 = x',{x:'Nat'}))[0];
    expect(add.name).toBe('Nat.add_zero');
    expect(add.type).toBeUndefined();
    expect(add.trials).toContain('exact Nat.add_zero x');
  });
  it('excludes unsafe names and does not propose using admitted hypotheses or lemmas',()=>{
    const ctx=context('B',{'h; exact p':'B',sorry:'B',bad:'A',f:'A → B'},
      [info('bad','A',{local:true,hasSorry:true}),info('Project.fake','B',{hasSorry:true})]);
    expect(rankLoogle('',ctx).map(r=>r.name)).toEqual(['f']);
    expect(rankLoogle('f',ctx)[0].trials).toEqual(['apply f']);
    expect(rankLoogle('Project.fake',ctx)[0].trials).toEqual([]);
    expect(rankLoogle('bad',ctx)[0].trials).toEqual([]);
    expect(rankLoogle('unknown',ctx,[{name:'unsafe\nexact h',type:'B'}])).toEqual([]);
    expect(rankLoogle('Not.In.The.Index',ctx)).toEqual([]);
  });
});

describe('rankLoogle filters and merged data',()=>{
  it('combines quoted names, subexpressions and conclusion filters without promoting unrelated hits',()=>{
    const ctx=context('P',{p:'P',h:'a ≠ b → P',mixed:'P → a ≠ b',no:'X'});
    expect(rankLoogle('"mix", ⊢ _ ≠ _',ctx).map(m=>m.name)).toEqual(['mixed']);
    expect(rankLoogle('⊢ _ ≠ _',ctx).map(m=>m.name)).not.toContain('h');
    expect(rankLoogle('_ ≠ _',ctx).map(m=>m.name)).toContain('h');
    expect(rankLoogle('"add_zero", _ + 0',ctx).map(m=>m.name).sort()).toEqual(['Nat.add_zero','add_zero']);
    expect(rankLoogle('"ne_of_lt", ⊢ _ ≠ _',ctx).map(m=>m.name)).toEqual(['Nat.ne_of_lt']);
    expect(rankLoogle('"mem_union"',ctx).map(m=>m.name)).toContain('Set.mem_union');
    expect(rankLoogle('Nat.succ',ctx).map(m=>m.name)).toContain('Nat.lt_succ_self');
    expect(rankLoogle('⊢ ?x + 0 = ?x',ctx).map(m=>m.name)).toContain('Nat.add_zero');
    expect(rankLoogle('⊢ ?x + 0 = ?x',context('Q',{diff:'a + 0 = b'})).map(m=>m.name)).not.toContain('diff');
    expect(rankLoogle('"bad, _ + 0',ctx)).toEqual([]);
  });
  it('retains indexed hits after lookup in the project, ranks them before catalog guesses and limits only last',()=>{
    const hits=[{name:'Outside.use',type:'{p q : Prop} (h : p) : p → q'}, {name:'Another.term',type:': Z'}];
    const ctx=context('a + 0 = a',{a:'Nat'},[info('Outside.use','A → Z')]);
    const refined=rankLoogle('⊢ _ + 0 = _',ctx,hits,2);
    expect(refined.map(m=>m.name).sort()).toEqual(['Another.term','Outside.use']);
    expect(refined.find(m=>m.name==='Outside.use')).toMatchObject({source:'project',type:'A → Z'});
    expect(rankLoogle('⊢ _ + 0 = _',context('Z'),hits,1)[0].name).toBe('Another.term');
  });
  it('uses ppSignature and Lean binder metadata to infer matching inputs',()=>{
    const hits=[{name:'My.join',type:'{a b : Nat} (h : a ≤ b) : F a b'}, {name:'D.identity',type:'(x : Nat) : x = x'}];
    const ctx=context('F i j',{i:'Nat',j:'Nat',bound:'i ≤ j'});
    expect(rankLoogle('F',ctx,hits)[0].trials[0]).toBe('exact My.join bound');
    expect(rankLoogle('"identity"',context('x = x',{x:'Nat'}),hits)[0].trials).toContain('exact D.identity x');
    ctx.lemmas.push(info('My.join','∀ {a b : Nat}, a ≤ b → F a b',{conclusion:'F a b',binders:[
      {name:'a',kind:'implicit',type:'Nat'},{name:'b',kind:'implicit',type:'Nat'},{name:'h',kind:'explicit',type:'a ≤ b'}]}));
    const refined=rankLoogle('F',ctx,hits)[0];
    expect(refined).toMatchObject({name:'My.join', source:'project', missing:[]});
    expect(refined.trials[0]).toBe('exact My.join bound');
  });
  it('leaves hidden type and instance arguments to Lean when suggesting a generic rewrite',()=>{
    const lemma=info('D.reduce','∀ {α : Type u} [AddMonoid α] (x : α), x + 0 = x',{
      binders:[{name:'α',kind:'implicit',type:'Type u'},{name:'inst',kind:'instance',type:'AddMonoid α'},
        {name:'x',kind:'explicit',type:'α'}],conclusion:'x + 0 = x'});
    const ctx=context('g (z + 0) = g z',{z:'M'},[lemma]);
    expect(rankLoogle('D.reduce',ctx)[0].trials[0]).toBe('rw [D.reduce]');
  });
  it('preserves shadowing, supports both languages and never offers trials outside a goal',()=>{
    const ctx=context('A',{h:'B'},[info('h','A')]);
    expect(rankLoogle('h',ctx)[0]).toMatchObject({type:'B',source:'local',kind:'related'});
    expect(rankLoogle('P',context('P',{P:'Prop',p:'P'}))[0].name).toBe('P');
    for(const language of ['zh-CN','en'] as const) {
      setLanguage(language);
      for(const q of ['加法交换律','commutative addition']){
        const m=rankLoogle(q)[0];
        expect(m.name).toBe('add_comm');
        expect(m.trials).toEqual([]);
        if(language==='en')expect(m.purpose+m.reason).not.toMatch(/\p{Script=Han}/u);
      }
    }
    expect(rankLoogle('A'.repeat(513))).toEqual([]);
  });
});
