// Tuning guides, listed in the Tuning rail: for every tuning, show/hide,
// colour, opacity and line style, and for extra tunings Snap and Remove. The
// grid-lines switch sits in the Rhythm bar. Rhythm lanes are styled in the
// Rhythm rail (B.07.7d) through the same `styleControls`. Styles live in the
// project's optional `guides` section, so each change is one undoable edit.
// Hiding a guide only stops drawing it: snapping and pitch targets are unchanged.
import * as G from './guides-document.mjs';
import {RAIL_TUNING,RAIL_SCALE,describeTuning} from './tuning-rail-model.mjs';
import {proposeTonalContext} from './tonal-reference.mjs';
import {affectedDependencies} from './event-identity.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined&&text!==null)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const ACCENT=()=>getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()||'#176bb5';
function hex(color){
 // <input type=color> needs #rrggbb; the theme accent may be any CSS colour.
 const c=document.createElement('canvas').getContext('2d');c.fillStyle='#000';c.fillStyle=color;const v=c.fillStyle;
 return /^#[0-9a-f]{6}$/i.test(v)?v.toLowerCase():'#176bb5';
}

/**
 * Colour, opacity, line style and Reset for one guide. Shared by the Guides
 * panel (tunings) and the Rhythm rail's lane style panel (B.07.7d), so both
 * write the same `guides` records with the same labels.
 * @param {{kind:'rhythm'|'tonal',id:string,style:object|null,index:number,change:(patch:object,label:string)=>void}} o
 */
export function styleControls({kind,id,style,index,change}){
 const eff=G.effectiveStyle(style,index,kind),name=kind==='rhythm'?'grid '+id:'tuning '+id;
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
export function guideColor(style,index,kind){return hex(G.effectiveStyle(style,index,kind).color??ACCENT());}

/**
 * @param {object} o
 * @param {object} o.host workstation session
 * @param {(label:string)=>void} o.onGuides after a guides edit (redraw)
 * @param {(plan:object,label:string)=>void} o.onReference commit a tonal reference plan
 * @param {(patch:object)=>void} o.onSettings session settings patch (visible members)
 * @param {()=>boolean} o.rhythmOn whether the Rhythm bar's Guides switch is on
 * @param {()=>void} o.turnRhythmOn
 */
export function createGuidesPanel({host,onGuides,onReference,onSettings,rhythmOn,turnRhythmOn,openLanes=()=>{},onError=()=>{}}){
 const doc=()=>host.snapshot().value;
 let key=null;
 function message(text,error=false){$('guides-message').textContent=text;$('guides-message').dataset.error=String(error);if(error&&text)onError(text);}
 function ids(d){return {rhythmIds:(d.rhythm?.grids??[]).map(e=>e.id),tonalIds:G.tonalStyleKeys(d.project.context)};}
 function change(patch,label){
  message('');
  const d=doc();
  try{if(host.editGuides(g=>G.withGuideChange(g,patch,ids(d)),label))onGuides(label);}
  catch(e){message(e.message,true);}
  render(true);
 }
 $('guides-grid').addEventListener('change',()=>change({grid:$('guides-grid').checked},$('guides-grid').checked?'Show grid lines':'Hide grid lines'));

 function row(kind,id,label,detail,style,index){
  const eff=G.effectiveStyle(style,index,kind),name=kind==='rhythm'?'grid '+id:'tuning '+id;
  const r=el('div',null,{class:'guide-row','data-guide-kind':kind,'data-guide-id':id});
  const show=el('input',null,{type:'checkbox','aria-label':'Show '+name});show.checked=!eff.hidden;
  show.addEventListener('change',()=>change({kind,id,style:{hidden:!show.checked}},(show.checked?'Show ':'Hide ')+name));
  const title=el('span',null,{class:'guide-name'});title.append(el('strong',label),el('span',detail?' · '+detail:'',{class:'subtle'}));
  const controls=styleControls({kind,id,style,index,change});
  const head=el('label',null,{class:'guide-head'});head.append(show,title);
  r.append(head,controls);
  if(kind==='tonal'&&id!==RAIL_TUNING){
   const s=host.snapshot(),ref=s.value.project.context?.collection.references.find(x=>x.id===id);
   const snapLabel=el('label',null,{class:'guide-snap'}),snap=el('input',null,{type:'checkbox','aria-label':'Snap to '+name});
   snap.checked=s.settings.pitchTargets.some(p=>p.referenceId===id);
   snap.addEventListener('change',()=>{
    const now=host.snapshot(),rest=now.settings.pitchTargets.filter(p=>p.referenceId!==id);
    onSettings(snap.checked&&ref?{pitchTargets:[...rest,...ref.members.map(x=>({referenceId:id,memberId:x.id}))],snapSource:'tonal'}:{pitchTargets:rest});
    render(true);
   });
   snapLabel.append(snap,' Snap');head.after(snapLabel);
   const remove=el('button','Remove',{type:'button','aria-label':'Remove tuning '+id});
   remove.addEventListener('click',()=>removeTuning(id));controls.append(remove);
  }
  return r;
 }
 function render(force=false){
  const s=host.snapshot(),d=s.value,look=G.readGuides(d.guides),next=[d.guides,d.project.context,s.settingsRevision];
  if(!force&&key&&next.every((v,i)=>v===key[i]))return;
  key=next;
  $('guides-grid').checked=look.grid;
  const c=d.project.context,keys=G.tonalStyleKeys(c),tonal=$('guides-tonal');tonal.replaceChildren();
  keys.forEach((k,i)=>{
   const ref=c.collection.references.find(r=>r.id===k);
   const detail=(ref?.members.length??0)+' notes'+(k===RAIL_TUNING&&c.collection.references.some(r=>r.id===RAIL_SCALE)?' · with its scale':'')+(k===RAIL_TUNING?' · main tuning':'');
   tonal.append(row('tonal',k,describeTuning(ref)?.label??k,detail,look.tonal[k],i));
  });
  if(!keys.length)tonal.append(el('p','No tunings yet: choose one above or add one below.',{class:'subtle'}));
 }

 // ---- Add and remove extra tunings -------------------------------------------
 function removeTuning(id){
  message('');
  const before=host.snapshot(),context=before.value.project.context;
  try{
   const p=proposeTonalContext(context,{kind:'remove-reference',referenceId:id});
   const proposal={context:p.context,options:p.options,added:p.added,commands:[{kind:'remove-reference',referenceId:id}]};
   if(affectedDependencies(before.value.project,proposal).length){message('Notes are bound to '+id+'. Remove it in Advanced tonal references, which shows how those notes are kept.',true);return;}
   onReference(host.prepareReference(p.context,p.options),'Remove tuning guide '+id);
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
