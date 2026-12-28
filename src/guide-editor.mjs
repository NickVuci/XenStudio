// Each added guide is a real stored reference. Edits use the same dependency
// checks and exact interval constructors as the main rail.
import * as math from 'xencore';
import {
  describeTuning,mosModes,periodText,centsOf,parsePeriod,intervalSpecText,tuningSpec,JI_PRESETS,TEMPERAMENT_PRESETS,presetMappingKey,namedScale,
  proposeTonalContext,affectedDependencies,dependencyOptions
} from 'xencore/project';

const families={equal:'Equal division',just:'Just intonation',mos:'MOS scale',temperament:'Temperament'};
const cache=new WeakMap();
export function describeSystem(ref){
 if(!ref)return null;
 if(ref.source.kind==='tuning')return describeTuning(ref);
 if(!ref.period||!/^mos-\d+$/.test(ref.id))return null;
 if(cache.has(ref))return cache.get(ref);
 const result=readMos(ref);
 cache.set(ref,result);
 return result;
}
// Native MOS scales retain exact intervals. Recover the reduced step ratio
// and rotation only for the small integer patterns offered by this editor.
function readMos(ref){
 const base=ref.source.scale;
 const recipe=math.mosConstruction(base.scale??base);
 if(recipe){
  if(base.scale||!recipe.weights||base.origin.terms.length)return null;
  const {largeCount:large,smallCount:small,degrees}=recipe.pattern;
  const [L,s]=recipe.weights.map(w=>math.parseFraction(w));
  const rotation=Number(degrees[0].id.slice(2));
  if(large+small>64||L.den!==1n||s.den!==1n||L.num>64n||s.num<1n||L.num<=s.num)return null;
  const mode=mosModes(large,small).find(x=>x.rotation===rotation);
  if(mode?.steps!==degrees.map(d=>d.outgoing).join(''))return null;
  return {family:'mos',large,small,largeWeight:Number(L.num),smallWeight:Number(s.num),rotation,period:periodText(ref.period),label:recipe.pattern.notation};
 }
 const n=ref.members.length;
 if(n<2||n>64)return null;
 const p=centsOf(ref.period),points=ref.members.map(m=>centsOf(m.interval));
 const steps=points.map((v,i)=>(points[i+1]??p)-v),lo=Math.min(...steps),hi=Math.max(...steps);
 if(!(lo>0&&hi-lo>1e-7))return null;
 const pattern=steps.map(x=>Math.abs(x-hi)<1e-7?'L':Math.abs(x-lo)<1e-7?'s':'?').join('');
 const large=pattern.split('L').length-1,small=n-large;
 if(pattern.includes('?'))return null;
 const mode=mosModes(large,small).find(x=>x.steps===pattern);
 if(!mode)return null;
 for(let s=1;s<=64;s++){
  const L=Math.round(s*hi/lo);
  if(L<=64&&Math.abs(L*lo-s*hi)<1e-6)return {family:'mos',large,small,largeWeight:L,smallWeight:s,rotation:mode.rotation,period:periodText(ref.period),label:large+'L '+small+'s'};
 }
 return null;
}
function freeId(prefix,list){
 let i=1;while(list.some(x=>x.id===prefix+i))i++;return prefix+i;
}
function propose(c,old,values){
 const refs=c?.collection.references??[],roots=c?.roots??[],family=values.family;
 const id=old?.id??freeId(family+'-',refs);
 const rootId=c?.bindings.find(b=>b.referenceId===id)?.rootId??freeId('R',roots);
 const rootHz=Number(values.rootHz);
 if(!Number.isFinite(rootHz)||rootHz<=0)throw Error('Enter a positive root frequency.');
 let context=c;
 if(old&&old.rootHz!==rootHz){
  if(c.bindings.some(b=>b.referenceId!==id&&b.rootId===rootId))throw Error('Use Advanced references to change this shared root.');
  context=proposeTonalContext(c,{kind:'root-hz',rootId,hz:rootHz}).context;
 }
 const root={rootId,newRoot:!old,...(!old?{rootHz}:{})},period=parsePeriod(values.period);
 let spec;
 if(family==='mos'){
  const {large,small,largeWeight,smallWeight,rotation}=values;
  if(+large + +small>64||+largeWeight<=+smallWeight)throw Error('Choose at most 64 steps and a larger L than s.');
  spec={...root,referenceId:id,kind:'mos',large,small,largeWeight,smallWeight,rotation,period:intervalSpecText(period)};
 }else {
  spec=tuningSpec(values,period,root,id);
 }
 const plan=proposeTonalContext(context,old?{kind:'replace',spec,continuity:true}:{kind:'create',spec});
 return {plan,id};
}

/** What to do with the notes tied to a tuning that changes: they 'follow' it, or 'preserve' their pitch. */
export function answerFor(project,plan,mode){
 const choices=affectedDependencies(project,plan).map(a=>a.canRetain?{eventId:a.eventId,kind:'retain',mode}:{eventId:a.eventId,kind:'detach'});
 return dependencyOptions(project,plan,choices);
}
/** Change some of an added tuning's values and leave the others. Returns what commit() takes. */
export function planSystem(project,ref,patch,mode){
 const {plan,id}=propose(project.context,ref,{rootHz:ref.rootHz,...describeSystem(ref),...patch});
 return {plan:affectedDependencies(project,plan).length?{context:plan.context,options:answerFor(project,plan,mode)}:plan,id};
}

/** One more tuning, on the same root as `beside`. Returns what commit() takes. */
export function planNewSystem(context,values,beside){
 const id=freeId(values.family+'-',context.collection.references),rootId=context.bindings.find(b=>b.referenceId===beside.id).rootId;
 return {plan:proposeTonalContext(context,{kind:'create',spec:tuningSpec(values,parsePeriod(values.period),{rootId,newRoot:false},id)}),id};
}

export function createGuideEditor({host,commit,onDone,onAdvanced}){
 const form=document.getElementById('reference-editor'),panel=document.getElementById('tuning-rail-panel');
 let editing;
 function close(){
  editing=null;form.hidden=true;form.replaceChildren();panel.classList.remove('creating','simple-tuning');
 }
 function show(family,old=null){
  close();
  if(!families[family])return;
  const info=describeSystem(old)??{};
  // The saved mapping is independent of generator-chain bounds. Legacy
  // generators can match a preset without having a mapping at all.
  let mappingKey=info.mappingKey??'';
  editing=old;
  form.hidden=false;panel.classList.add('simple-tuning');panel.classList.toggle('creating',!old);
  const title=document.createElement('strong');title.textContent=families[family];form.append(title);
  function field(label,name,value,options={}){
   const wrap=document.createElement('label'),el=document.createElement(options.tag??'input');
   wrap.textContent=label;el.name=name;
   if(el.tagName==='INPUT')el.type=options.type??'text';
   if(el.type==='number'){el.min=options.min??1;if(options.max!=null)el.max=options.max;el.step='1';}
   el.required=true;
   if(el.tagName==='SELECT')for(const [id,text] of options.items)el.add(new Option(text,id));
   el.value=String(value);wrap.append(el);form.append(wrap);return el;
  }
  const number=(label,key,v,min=1,max=512)=>field(label,key,v,{type:'number',min,max});
  const root=field('Root (Hz)','rootHz',old?.rootHz??220,{type:'number',min:0});
  root.step='any';
  if(old){
   const c=host.snapshot().value.project.context,rootId=c.bindings.find(b=>b.referenceId===old.id).rootId;
   if(c.bindings.filter(b=>b.rootId===rootId).length>1){root.readOnly=true;root.parentElement.prepend('Shared ');}
  }
  const period=field('Period','period',info.period||'2/1');
  if(family==='equal')number('Divisions','divisions',info.divisions??22);
  if(family==='just'||family==='temperament'){
   const presets=family==='just'?JI_PRESETS:TEMPERAMENT_PRESETS;
   const select=field('Preset','preset',info.preset||(!old?presets[0].id:'custom'),{tag:'select',items:[['custom','Custom'],...presets.map(p=>[p.id,p.label])]});
   // The scales of a preset that have names, such as Blackjack in Miracle.
   const scale=family==='temperament'?field('Scale','scale','',{tag:'select',items:[]}):null;
   const showScales=()=>{
    if(!scale)return;const p=presets.find(p=>p.id===select.value&&p.scales),count=Number(fields[1]?.value),own=namedScale(p,count);scale.parentElement.hidden=!p;scale.required=false;
    if(p){scale.replaceChildren(...p.scales.map(s=>new Option(s.name+(s.name.includes('[')?'':' · '+s.count),String(s.count))),...(own?[]:[new Option(count+' notes','')]));scale.value=own?String(count):'';}
   };
   const fields=family==='just'?[field('Ratios','ratios',info.ratios??presets[0].ratios,{tag:'textarea'})]:
    [field('Generator','generator',info.generator??presets[0].generator),number('Notes','count',info.count??12),number('Below root','down',info.down??3,0,511)];
   if(!old&&family==='temperament')mappingKey=presetMappingKey(select.value);
   if(scale){
    scale.onchange=()=>{const s=namedScale(presets.find(p=>p.id===select.value),Number(scale.value));if(s){fields[1].value=s.count;fields[2].value=s.down;}};
    fields[1].oninput=showScales;showScales();
   }
   fields[0].oninput=()=>{select.value='custom';mappingKey='';showScales();};
   select.onchange=()=>{
    if(family==='temperament')mappingKey=presetMappingKey(select.value);
    const preset=presets.find(p=>p.id===select.value);
    if(!preset)return;
    for(const el of fields)el.value=preset[el.name];
    period.value=preset.period??'2/1';showScales();
   };
  }
  if(family==='mos'){
   const a=number('Large steps','large',info.large??5,1,63),b=number('Small steps','small',info.small??2,1,63);
   number('L weight','largeWeight',info.largeWeight??2,2,64);
   number('s weight','smallWeight',info.smallWeight??1,1,63);
   const modes=field('Mode','rotation',0,{tag:'select',items:[]});
   function fill(){
    modes.replaceChildren();
    if(!a.checkValidity()||!b.checkValidity()||+a.value + +b.value>64)return;
    for(const mode of mosModes(+a.value,+b.value))modes.add(new Option(mode.label,mode.rotation));
   }
   a.oninput=b.oninput=fill;fill();
   if(old)modes.value=String(info.rotation);
  }
  const submit=document.createElement('button'),error=document.createElement('output');
  submit.textContent=old?'Apply':'Add tuning';submit.className='instrument-primary';
  const actions=document.createElement('div'),more=document.createElement('button');
  more.type='button';more.textContent='Advanced';more.onclick=()=>onAdvanced(old?.id??null);
  actions.className='lane-actions';actions.append(more,submit);
  error.setAttribute('role','alert');form.append(actions,error);
  form.onsubmit=e=>{
   e.preventDefault();
   try{
    const d=host.snapshot().value;
    if(old&&!d.project.context?.collection.references.includes(old))throw Error('This reference changed. Reopen it before editing.');
    const {plan,id}=propose(d.project.context,old,{family,mappingKey,...Object.fromEntries(new FormData(form))});
    const save=ready=>{commit(ready,id,!!old);close();onDone(id);};
    const tied=affectedDependencies(d.project,plan).length;
    if(!tied){save(plan);return;}
    // The notes tied to this tuning have two ways to go. Neither is taken without asking.
    error.textContent=tied+(tied===1?' note is':' notes are')+' tied to this tuning.';
    actions.replaceChildren(...[['follow','Move with tuning'],['preserve','Keep pitch']].map(([mode,text])=>{
     const b=document.createElement('button');b.type='button';b.dataset.tied=mode;b.textContent=text;
     b.onclick=()=>{try{
      if(host.snapshot().value!==d)throw Error('The project changed. Reopen this tuning first.');
      save({context:plan.context,options:answerFor(d.project,plan,mode)});
     }catch(err){error.textContent=err.message;}};
     return b;
    }));
    actions.firstChild.focus({preventScroll:true});
   }catch(err){error.textContent=err.message;}
  };
 }
 return {show,close,editing:()=>editing};
}
