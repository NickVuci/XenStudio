/* eslint-env browser */
// Where several periods make the octave, as in Pajara, the root has its line once in an octave. The other places where the tuning
// begins again, such as the tritone, get a lighter one, with the number beside it in the same colour.
import {octavePeriods,centsOf,tonalStyleKey} from 'xencore/project';
import {hzToPitch} from 'xencore';

export function installPeriodLines(roll,host){
 roll.addOverlay(()=>{
  const {context}=host.snapshot().value.project,split=(context?.collection.references??[]).map(ref=>({ref,periods:octavePeriods(ref)})).filter(x=>x.periods>1);
  for(const {ref,periods} of split){
   const key=tonalStyleKey(ref.id,context),root=context.roots.find(r=>r.id===context.bindings.find(b=>b.referenceId===ref.id)?.rootId);if(!root)continue;
   const from=hzToPitch(root.hz),period=centsOf(ref.period),size=ref.members.length,alone=context.collection.references.filter(r=>tonalStyleKey(r.id,context)!==key).length===0;
   for(const line of roll.element.querySelectorAll('.tonal-guide:not(.root-guide)')){
    if(line.dataset.tonalKey!==key)continue;
    const n=(Number(line.dataset.tonalPitch)-from)/period;if(Math.abs(n-Math.round(n))<1e-6&&Math.round(n)%periods)line.classList.add('period-guide');
   }
   if(alone)for(const label of roll.element.querySelectorAll('.degree-label:not(.root)'))if(Number(label.dataset.degree)%size===0)label.classList.add('period');
  }
 },{place:'top',clip:false});
}
