// Tuning guides, for the tuning panel's More: colour, opacity, line style and
// Remove. The eye and the lock are beside the name of each tuning. The
// grid-lines switch sits in the Rhythm bar. Rhythm lanes are styled in the
// Rhythm rail (B.07.7d) through the same `styleControls`. Styles live in the
// project's optional `guides` section, so each change is one undoable edit.
// Hiding a guide only stops drawing it: snapping and pitch targets are unchanged.
import {tonalStyleKeys,withGuideChange,readGuides,RAIL_TUNING,RAIL_SCALE,describeTuning,proposeTonalContext} from 'xencore/project';
import {answerFor} from './guide-editor.mjs';
import {effectiveStyle} from 'xenroll';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const ACCENT=()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#1640c8';
function hex(color){
 // <input type=color> needs #rrggbb; the theme accent may be any CSS colour.
 const c=document.createElement('canvas').getContext('2d');c.fillStyle='#000';c.fillStyle=color;const v=c.fillStyle;
 return /^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():'#1640c8';
}

/**
 * Colour, opacity, line style and Reset for one guide. Shared by the Guides
 * panel (tunings) and the Rhythm rail's lane style panel (B.07.7d), so both
 * write the same `guides` records with the same labels.
 * @param {{kind:'rhythm'|'tonal',id:string,style:object|null,index:number,change:(patch:object,label:string)=>void}} o
 */
export function styleControls({kind,id,style,index,change}){
 const eff=effectiveStyle(style,index,kind),name=kind==='rhythm'?'grid '+id:'tuning '+id;
 const swatch=el('input',null,{type:'color','aria-label':'Colour of '+name,'data-guide-field':'color'});swatch.value=hex(eff.color??ACCENT());
 swatch.addEventListener('change',()=>change({kind,id,style:{color:swatch.value.toLowerCase()}},'Colour of '+name));
 const opacity=el('input',null,{type:'range',min:'5',max:'100',step:'5','aria-label':'Opacity of '+name,'data-guide-field':'opacity'});
 opacity.value=String(Math.round((eff.opacity??eff.defaultOpacity)*100));
 opacity.addEventListener('change',()=>change({kind,id,style:{opacity:Number(opacity.value)/100}},'Opacity of '+name));
 const line=el('select',null,{'aria-label':'Line style of '+name,'data-guide-field':'line'});
 for(const [v,t] of [['','Default'],['solid','Solid'],['dashed','Dashed'],['dotted','Dotted']])line.append(el('option',t,{value:v}));
 line.value=eff.line??'';
 line.addEventListener('change',()=>change({kind,id,style:{line:line.value||null}},'Line style of '+name));
 const reset=el('button','Reset',{type:'button','aria-label':'Reset style of '+name,title:'Default colour, opacity and line'});
 reset.disabled=!style||!(style.color||style.opacity||style.line);
 reset.addEventListener('click',()=>change({kind,id,style:{color:null,opacity:null,line:null}},'Reset style of '+name));
 const controls=el('div',null,{class:'guide-controls'});controls.append(swatch,opacity,line,reset);
 return controls;
}
/** The colour a guide is drawn in, as #rrggbb (the theme accent for the first). */
export function guideColor(style,index,kind){return hex(effectiveStyle(style,index,kind).color??ACCENT());}

/**
 * @param {object} o
 * @param {object} o.host workstation session
 * @param {(label:string)=>void} o.onGuides after a guides edit (redraw)
 * @param {(plan:object,label:string)=>void} o.onReference commit a tonal reference plan
 * @param {(patch:object)=>void} o.onSettings session settings patch (visible members)
 * @param {()=>boolean} o.rhythmOn whether the Rhythm bar's Guides switch is on
 * @param {()=>void} o.turnRhythmOn
 */
export function createGuidesPanel({host,onGuides,onReference,onSettings,onRemoveMain,rhythmOn,turnRhythmOn,openLanes=()=>{},onError=()=>{}}){
 const doc=()=>host.snapshot().value;
 let key=null;
 function message(text,error=false){$('guides-message').textContent=text;$('guides-message').dataset.error=String(error);if(error&&text)onError(text);}
 function ids(d){return {rhythmIds:(d.rhythm?.grids??[]).map(e=>e.id),tonalIds:tonalStyleKeys(d.project.context)};}
 function change(patch,label){
  message('');
  const d=doc();
  try{if(host.editGuides(g=>withGuideChange(g,patch,ids(d)),label))onGuides(label);}
  catch(e){message(e.message,true);}
  render(true);
 }
 $('guides-grid').addEventListener('change',()=>change({grid:$('guides-grid').checked},$('guides-grid').checked?'Show grid lines':'Hide grid lines'));

 function row(kind,id,label,detail,style,index){
  const r=el('div',null,{class:'guide-row','data-guide-kind':kind,'data-guide-id':id});
  const title=el('span',null,{class:'guide-name'});title.append(el('strong',label),el('span',detail?' · '+detail:'',{class:'subtle'}));
  const main=id===RAIL_TUNING,remove=el('button','Remove tuning',{type:'button',class:'guide-remove','aria-label':main?'Remove the main tuning':'Remove tuning '+id});
  remove.addEventListener('click',()=>main?onRemoveMain():removeTuning(id));
  r.append(title,styleControls({kind,id,style,index,change}),remove);
  return r;
 }
 function render(force=false){
  const s=host.snapshot(),d=s.value,look=readGuides(d.guides),next=[d.guides,d.project.context,s.settingsRevision];
  if(!force&&key&&next.every((v,i)=>v===key[i]))return;
  key=next;
  $('guides-grid').checked=look.grid;
  const c=d.project.context,keys=tonalStyleKeys(c),tonal=$('guides-tonal');tonal.replaceChildren();
  keys.forEach((k,i)=>{
   const ref=c.collection.references.find(r=>r.id===k);
   const detail=(ref?.members.length??0)+' notes'+(k===RAIL_TUNING&&c.collection.references.some(r=>r.id===RAIL_SCALE)?' · with its scale':'')+(k===RAIL_TUNING?' · main tuning':'');
   tonal.append(row('tonal',k,describeTuning(ref)?.label??k,detail,look.tonal[k],i));
  });
 }

 // ---- Add and remove extra tunings -------------------------------------------
 function removeTuning(id){
  message('');
  const before=host.snapshot(),context=before.value.project.context;
  try{
   // Notes that were tied to it stay where they are.
   const p=proposeTonalContext(context,{kind:'remove-reference',referenceId:id});
   onReference(host.prepareReference(p.context,answerFor(before.value.project,p,'preserve')),'Remove tuning guide '+id);
  }catch(err){message(err.message,true);}
  render(true);
 }
 // Visibility of tunings lives in session settings, outside history. When undo,
 // redo or an undone Remove brings a tuning back, re-show it if none of its
 // notes are visible, as the Tuning panel does for its own (PR #24 review).
 // Only references that were absent before are re-shown, so a tuning hidden
 // member by member in Advanced tonal references stays as chosen.
 let lastContext=host.snapshot().value.project.context;
 function reshow(){
  const s=host.snapshot(),c=s.value.project.context;
  if(c===lastContext)return;
  const before=new Set(lastContext?.collection.references.map(r=>r.id)??[]);lastContext=c;
  const back=(c?.collection.references??[]).filter(r=>r.id!==RAIL_TUNING&&r.id!==RAIL_SCALE&&!before.has(r.id)&&!s.settings.pitchVisible.some(p=>p.referenceId===r.id));
  if(!back.length)return;
  queueMicrotask(()=>{
   // Re-check after the committing editor has set its own visibility
   // (Advanced tonal references shows new references itself).
   const now=host.snapshot();if(now.value.project.context!==c)return;
   const still=back.filter(r=>!now.settings.pitchVisible.some(p=>p.referenceId===r.id));
   if(!still.length)return;
   const pairs=still.flatMap(r=>r.members.map(x=>({referenceId:r.id,memberId:x.id})));
   onSettings({pitchVisible:[...now.settings.pitchVisible,...pairs]});
  });
 }
 /** Whole-project replacement: adopt the loaded context without re-showing anything. */
 function reset(){lastContext=host.snapshot().value.project.context;render(true);}
 render(true);
 return Object.freeze({sync:()=>{reshow();render();},render:()=>render(true),reset});
}
