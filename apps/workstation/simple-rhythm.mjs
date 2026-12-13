import {readLane,signatureLabel,planLane,SUBDIVISION_CHOICES,subChoiceId,subLabel,BOTTOMS,MAX_TOP} from './rhythm-lanes-model.mjs';
import {formatExact,exactNumberText} from './rhythm-rail-model.mjs';
import {exactSignedText} from './rhythm-references-model.mjs';

// Each quick edit goes through the same command as the detailed lane editor.
// Only patch changed fields so custom grouping and exact values survive.
export function simpleRhythm(host,rail,advanced){
 const form=document.getElementById('simple-rhythm'),panel=document.getElementById('rhythm-panel');
 let grid=null,current=null;
 function close(){
  grid=current=null;
  panel.classList.remove('simple-lane');
  form.hidden=true;
 }
 function open(id){
  const source=host.snapshot().value.rhythm?.grids.find(g=>g.id===id)?.grid;
  const lane=source&&readLane(source);
  if(!lane){close();return false;}
  grid=source;current=id;
  form.replaceChildren();form.hidden=false;panel.classList.add('simple-lane');
  function make(tag,text,parent=form){
   const el=document.createElement(tag);el.textContent=text;parent.append(el);return el;
  }
  const header=make('div','');header.className='lane-title';
  make('strong','Rhythm · '+signatureLabel(lane),header);
  const done=make('button','×',header);done.type='button';done.setAttribute('aria-label','Close rhythm');done.onclick=()=>rail.toggle();
  function field(label,name,value,options){
   const wrap=make('label',label),control=make(options?'select':'input','',wrap);
   if(options)for(const [v,text] of options)control.add(new Option(text,v));
   control.name=name;control.required=true;control.value=value;
   return control;
  }
  const signature=lane.mode==='signature';
  const count=field(signature?'Beats per bar':'Pulses','count',signature?lane.top:lane.count);
  count.type='number';count.min=1;if(signature)count.max=MAX_TOP;
  const unit=signature?field('Beat unit','unit',lane.bottom,BOTTOMS.map(n=>[n,'1/'+n])):
    field('Span (beats)','span',formatExact(lane.period));
  const initial=subChoiceId(lane.sub),choices=SUBDIVISION_CHOICES.map(c=>[c.id,c.label]);
  if(initial==='custom')choices.push(['custom',subLabel(lane.sub)]);
  const sub=field('Subdivision','sub',initial,choices);
  const offset=field('Offset (beats)','offset',formatExact(lane.origin));
  const actions=make('div','');actions.className='lane-actions';
  const more=make('button','Advanced',actions);more.type='button';
  more.onclick=()=>{close();advanced(id);};
  const apply=make('button','Apply',actions);apply.className='instrument-primary';
  const error=make('output','');error.setAttribute('role','alert');
  form.onsubmit=e=>{
   e.preventDefault();
   try{
    const doc=host.snapshot().value;
    if(doc.rhythm?.grids.find(g=>g.id===id)?.grid!==source)throw Error('Lane changed. Reopen it first.');
    const patch={};
    if(signature){
     if(+count.value!==lane.top)patch.top=+count.value;
     if(+unit.value!==lane.bottom)patch.bottom=+unit.value;
    }else{
     if(+count.value!==lane.count)patch.count=+count.value;
     if(unit.value!==formatExact(lane.period))patch.period=exactNumberText(unit.value);
    }
    if(offset.value!==formatExact(lane.origin))patch.origin=exactSignedText(offset.value);
    if(initial!==sub.value){
     const choice=SUBDIVISION_CHOICES.find(c=>c.id===sub.value);
     patch.sub=choice.count?{count:choice.count}:choice.weights?{weights:choice.weights}:null;
    }
    const plan=planLane(doc,id,patch);
    if(plan)rail.run(plan,()=>open(id));
    else open(id);
   }catch(err){error.textContent=err.message;}
  };
  return true;
 }
 function sync(){
  if(!rail.expanded())close();
  else if(current&&host.snapshot().value.rhythm?.grids.find(g=>g.id===current)?.grid!==grid)open(current);
 }
 return {open,close,sync};
}
