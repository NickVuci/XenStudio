// Progressive disclosure UI; all musical changes use a coordinator preview.
import * as m from '../../packages/xen-math/index.mjs';
import {proposeTonalContext,describeTonalReference,newReferenceVisibility,exactIntervalLabel} from './tonal-reference.mjs';
import {affectedDependencies,dependencyOptions,describeEventPreview} from './event-identity.mjs';
import {createIdentityTarget,identityDraft,selectField} from './identity-target.mjs';
const $=id=>document.getElementById(id);
const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
const key=p=>p.referenceId+':'+p.memberId;
const fields=['period','divisions','members','source','member-ids','generator','seed','start','count','large','small','large-weight','small-weight','rotation','transpose','mode'];
const camel=s=>s.replace(/-([a-z])/g,(_,x)=>x.toUpperCase());
export function createTonalEditor(host,{onCommit,onSettings,onPreview,onError,onBegin=()=>{}}){
 let preview=null,dependencyDraft=null,lastContext,lastSettings=-1;
 const openMembers=new Set();let coincidentGuides=[],coincidenceOffset=0,guideProjection=null;
 function notice(message,error=false){$('tonal-error').textContent=message;$('tonal-error').dataset.error=String(error);if(error)onError(message);}
 function clear(message=''){
  if(preview)host.cancel(preview.plan);const had=!!preview;preview=null;dependencyDraft=null;$('tonal-preview').hidden=true;$('tonal-preview-events').replaceChildren();$('tonal-dependencies').hidden=true;$('tonal-dependency-rows').replaceChildren();if(had)onPreview(null);if(message)notice(message);
 }
 function settings(patch){
  clear();onSettings(patch);sync();
 }
 function setOptions(select,choices){
  const old=select.value;
  select.replaceChildren(...choices.map(([id,label])=>el('option',label,{value:id})));
  if(choices.some(([id])=>id===old))select.value=old;
 }
 function syncScalePicker(){
  const list=$('tonal-scale-members');list.replaceChildren();
  if($('tonal-kind').value!=='scale'||!$('tonal-scale-picker').open)return;
  const ref=host.snapshot().value.project.context?.collection.references.find(r=>r.id===$('tonal-source').value);
  if(!ref)return;
  const selected=new Set($('tonal-member-ids').value.trim().split(/[\s,]+/).filter(Boolean));
  for(const member of ref.members){
   const l=el('label'),input=el('input',undefined,{type:'checkbox','data-tonal-scale-member':member.id});
   input.checked=selected.has(member.id);input.addEventListener('change',()=>{
    const ids=new Set($('tonal-member-ids').value.trim().split(/[\s,]+/).filter(Boolean));
    if(input.checked)ids.add(member.id);else ids.delete(member.id);
    $('tonal-member-ids').value=[...ids].join(' ');clear();
   });
   l.append(input,document.createTextNode(member.id+' · '+exactIntervalLabel(member.interval)));list.append(l);
  }
 }
 function setScaleMembers(all){
  const ref=host.snapshot().value.project.context?.collection.references.find(r=>r.id===$('tonal-source').value);
  $('tonal-member-ids').value=all&&ref?ref.members.map(x=>x.id).join(' '):'';clear();syncScalePicker();
 }
 function renderCoincidence(){
  const list=$('tonal-coincidence-members'),index=Number($('tonal-coincidence-choice').value),g=coincidentGuides[index];
  list.replaceChildren();const count=g?.members.length??0;
  $('tonal-coincidence-prev').disabled=coincidenceOffset===0;
  $('tonal-coincidence-next').disabled=coincidenceOffset+64>=count;
  if(!g)return;
  const roots=new Map(host.snapshot().value.project.context?.bindings.map(b=>[b.referenceId,b.rootId])??[]);
  list.append(el('p',(g.coincidence==='exact'?'Exact aliases':'Numerical coincidence; distinct stable roots')+' · '+(coincidenceOffset+1)+'–'+Math.min(coincidenceOffset+64,count)+' of '+count));
  for(const member of g.members.slice(coincidenceOffset,coincidenceOffset+64))list.append(el('p',roots.get(member.referenceId)+' · '+member.referenceId+'/'+member.memberId+' @ '+String(member.periodIndex)+' · '+exactIntervalLabel(member.interval)));
 }
 function setGuides(projection){
  if(projection===guideProjection)return;
  guideProjection=projection;
  if(!$('tonal-coincidences').open)return;
  coincidentGuides=projection?.guides.filter(g=>g.members.length>1)??[];
  coincidenceOffset=0;
  setOptions($('tonal-coincidence-choice'),coincidentGuides.map((g,i)=>[String(i),g.hz.toFixed(4)+' Hz · '+g.members.length+' positions']));
  $('tonal-coincidence-info').textContent=projection?.dense?'Dense projection hidden; zoom in to inspect.':projection?.error??(coincidentGuides.length+' visible coincident guides.');
  renderCoincidence();
 }
 function showFields(){
  const kind=$('tonal-kind').value;
  for(const n of document.querySelectorAll('[data-tonal-kinds]')){n.hidden=!n.dataset.tonalKinds.split(' ').includes(kind);for(const control of n.querySelectorAll('input,select,textarea'))control.disabled=n.hidden;}
  $('tonal-new-root-fields').hidden=$('tonal-root-choice').value!=='';for(const input of $('tonal-new-root-fields').querySelectorAll('input'))input.disabled=$('tonal-new-root-fields').hidden;
  const c=host.snapshot().value.project.context;
  setOptions($('tonal-source'),(c?.collection.references??[]).filter(r=>kind==='duplicate'||r.source.kind==='tuning').map(r=>[r.id,r.id]));syncScalePicker();
 }
 function stale(before){
  const s=host.snapshot();return s.revision!==before.revision||s.generation!==before.generation||s.settingsRevision!==before.settingsRevision;
 }
 function renderSummary(p){
  $('tonal-preview').hidden=false;
  const ids=p.affected.map(r=>r.eventId);
  $('tonal-preview-summary').textContent=p.proposal.summary+' · '+ids.length+' affected anchored events. '+p.warning;
  const items=$('tonal-preview-events');items.replaceChildren();
  const report=describeEventPreview(p.before,p.plan,ids.slice(0,32));
  for(const row of report)items.append(el('p',row.id+' · '+row.before+' → '+row.after+' · '+row.deltaCents.toFixed(6)+' cents sounding shift · '+(row.anchorDeltaCents===null?'':'anchor shift '+row.anchorDeltaCents.toFixed(6)+' cents · ')+row.beforeHz.map(x=>x.toFixed(3)).join('–')+' → '+row.afterHz.map(x=>x.toFixed(3)).join('–')+' Hz · duration change '+row.durationDelta.toFixed(6)+' s'));
  if(ids.length>32)items.append(el('p','… '+(ids.length-32)+' additional events affected; all validated.'));
  const selected=new Set(ids);
  onPreview(ids.length?p.plan.realized.events.filter(e=>selected.has(e.id)).slice(0,128):null);
 }
 function completePreview(before,proposal,affected,options){
  if(stale(before))throw RangeError('Dependency draft stale; prepare again.');
  const plan=host.prepareReference(proposal.context,options);
  let warning='';
  try{
   const result=m.projectPitchReferenceGuides(proposal.context.collection,m.hzToPitch(110),m.hzToPitch(880),{maxGuides:128});
   warning=result.some(g=>g.nearCollision)?'Near numerical coincidence; review precision.':'';
  }catch(e){warning='Projection warning: '+e.message+' Zoom or select fewer members.';}
  preview={plan,proposal,before,affected,warning};notice('');renderSummary(preview);
 }
 function renderDependencies(){
  const d=dependencyDraft;if(!d)return;
  const list=$('tonal-dependency-rows');list.replaceChildren();$('tonal-dependencies').hidden=false;
  const total=d.affected.length,chosen=d.choices.size;
  $('tonal-dependency-summary').textContent=total+' affected events require explicit action · '+chosen+' of '+total+' choices · showing '+(d.offset+1)+'–'+Math.min(total,d.offset+16)+'.';
  $('tonal-dependency-prev').disabled=d.offset===0;$('tonal-dependency-next').disabled=d.offset+16>=total;
  for(const row of d.affected.slice(d.offset,d.offset+16)){
   const box=el('div',undefined,{class:'dependency-row','data-dependency-event':row.eventId});
   box.append(el('strong',row.eventId),el('p',row.description+' · '+row.reason));
   const existing=d.choices.get(row.eventId);
   const opts=[['','Choose explicit action'],...(row.canRetain?[['retain-follow','Retain ID / follow anchor'],['retain-preserve','Retain ID / preserve sound']]:[]),['detach','Detach to absolute'],['reassign-follow','Reassign / follow anchor'],['reassign-preserve','Reassign / preserve sound']];
   const choice=selectField('Action',opts,{value:existing?.kind==='detach'?'detach':existing?existing.kind+'-'+existing.mode:''});
   choice.input.dataset.dependencyAction=row.eventId;
   const targetBox=el('div');
   function update(){
    targetBox.replaceChildren();const action=choice.input.value;
    if(!action){d.choices.delete(row.eventId);updateCount();return;}
    if(action==='detach'){d.choices.set(row.eventId,{eventId:row.eventId,kind:'detach'});updateCount();return;}
    const [kind,mode]=action.split('-');
    if(kind==='retain'){d.choices.set(row.eventId,{eventId:row.eventId,kind,mode});updateCount();return;}
    const previous=d.choices.get(row.eventId),initial=previous?.kind==='reassign'?previous.target:identityDraft(null);
    const picker=createIdentityTarget(targetBox,d.proposal.context,{prefix:'dependency-'+(d.offset+d.affected.slice(d.offset,d.offset+16).indexOf(row)),initial,onChange:()=>{d.choices.set(row.eventId,{eventId:row.eventId,kind,mode,target:picker.value()});updateCount();}});
    d.choices.set(row.eventId,{eventId:row.eventId,kind,mode,target:picker.value()});updateCount();
   }
   choice.input.addEventListener('change',update);box.append(choice.label,targetBox);list.append(box);
   if(existing?.kind==='reassign')update();
  }
  function updateCount(){$('tonal-dependency-summary').textContent=total+' affected events require explicit action · '+d.choices.size+' of '+total+' choices · showing '+(d.offset+1)+'–'+Math.min(total,d.offset+16)+'.';}
 }
 function bulk(mode){
  const d=dependencyDraft;if(!d)return;
  for(const row of d.affected){
   if(mode==='detach')d.choices.set(row.eventId,{eventId:row.eventId,kind:'detach'});
   else if(row.canRetain)d.choices.set(row.eventId,{eventId:row.eventId,kind:'retain',mode});
  }
  renderDependencies();
 }
 function prepare(command){
  clear();try{
   onBegin();const before=host.snapshot(),proposal=proposeTonalContext(before.value.project.context,command),affected=affectedDependencies(before.value.project,proposal);
   if(affected.length){
    dependencyDraft={before,proposal,affected,choices:new Map(),offset:0};
    notice('Affected anchored events require explicit action. Choose preserve, follow, reassign or detach.');renderDependencies();
   }else completePreview(before,proposal,affected,proposal.options);
  }catch(e){notice(e.message,true);}
 }
 function button(text,action,attrs={}){const b=el('button',text,{type:'button',...attrs});b.addEventListener('click',action);return b;}
 function toggle(ref,member,field,checked){
  const s=host.snapshot(),old=s.settings[field],ids=new Set((member?[member]:ref.members).map(m=>ref.id+':'+m.id));
  const next=old.filter(x=>!ids.has(key(x)));
  if(checked)for(const m of member?[member]:ref.members)next.push({referenceId:ref.id,memberId:m.id});
  settings({[field]:next});
 }
 function checkbox(ref,member,field,label,selected){
  const l=el('label'),input=el('input',undefined,{type:'checkbox','data-tonal-reference':ref.id,'data-tonal-field':field,...(member?{'data-tonal-member':member.id}:{})});
  const ids=(member?[member]:ref.members).map(m=>ref.id+':'+m.id),count=ids.filter(id=>selected.has(id)).length;
  input.checked=count===ids.length;input.indeterminate=count>0&&count<ids.length;
  input.setAttribute('aria-label',label+' '+ref.id+(member?' '+member.id:''));
  input.addEventListener('change',()=>toggle(ref,member,field,input.checked));l.append(input,document.createTextNode(label));return l;
 }
 function renderRefs(c,s){
  const container=$('tonal-references'),focus=document.activeElement;
  const focusData=container.contains(focus)&&focus.matches('input[data-tonal-field]')?{ref:focus.dataset.tonalReference,field:focus.dataset.tonalField,member:focus.dataset.tonalMember}:null;container.replaceChildren();
  const show=new Set(s.pitchVisible.map(key)),target=new Set(s.pitchTargets.map(key));
  for(const ref of c?.collection.references??[]){
   const root=c.roots.find(x=>x.id===c.bindings.find(b=>b.referenceId===ref.id).rootId),description=describeTonalReference(ref);
   const box=el('div',undefined,{class:'tonal-ref-row','data-tonal-ref':ref.id});
   box.append(el('strong',ref.id),el('p',description.kind+' · '+root.id+' '+root.hz+' Hz · '+description.members+' nominal / '+description.acousticDegrees+' distinct degrees · '+(ref.period?exactIntervalLabel(ref.period):'finite')));
   const row=el('div',undefined,{class:'tonal-pair-row'});row.append(el('span','All members'),checkbox(ref,null,'pitchVisible','Show',show),checkbox(ref,null,'pitchTargets','Target',target));box.append(row);
   const detail=el('details'),list=el('div',undefined,{class:'tonal-members'});
   detail.append(el('summary','Members and aliases'),list);detail.open=openMembers.has(ref.id);
   function fill(){if(list.childElementCount)return;const aliasCounts=new Map();for(const member of ref.members){const k=m.intervalValueKey(member.interval);aliasCounts.set(k,(aliasCounts.get(k)??0)+1);}for(const member of ref.members){
    const r=el('div',undefined,{class:'tonal-pair-row'});
    const aliases=aliasCounts.get(m.intervalValueKey(member.interval));
    const label=el('span',member.id+(member.label?' · '+member.label:'')+' · '+exactIntervalLabel(member.interval)+(aliases>1?' · '+aliases+' aliases':''));
    r.append(label,checkbox(ref,member,'pitchVisible','Show',show),checkbox(ref,member,'pitchTargets','Target',target));list.append(r);
   }}
   if(detail.open)fill();detail.addEventListener('toggle',()=>{if(detail.open){openMembers.add(ref.id);fill();}else openMembers.delete(ref.id);});
   box.append(detail,button('Remove reference',()=>prepare({kind:'remove-reference',referenceId:ref.id}),{'data-tonal-remove':ref.id}));container.append(box);
  }
  if(focusData){const next=[...container.querySelectorAll('input[data-tonal-field]')].find(x=>x.dataset.tonalReference===focusData.ref&&x.dataset.tonalField===focusData.field&&x.dataset.tonalMember===focusData.member);next?.focus({preventScroll:true});}
 }
 function renderRoots(c){
  const list=$('tonal-root-list');list.replaceChildren();
  for(const root of c?.roots??[]){
   const row=el('div',undefined,{class:'tonal-root-row'}),label=el('label',root.id+' (Hz)'),input=el('input',undefined,{type:'number',step:'any',min:'0','data-tonal-root-hz':root.id});
   input.value=String(root.hz);input.addEventListener('input',()=>clear());label.append(input);
   row.append(label,button('Preview frequency change',()=>prepare({kind:'root-hz',rootId:root.id,hz:input.valueAsNumber}),{'data-tonal-root-preview':root.id}),button('Remove root',()=>prepare({kind:'remove-root',rootId:root.id}),{'data-tonal-root-remove':root.id}),button('Remove root and references',()=>prepare({kind:'remove-root-and-references',rootId:root.id}),{'data-tonal-root-remove-all':root.id}));list.append(row);
  }
  setOptions($('tonal-root-choice'),[['','New independent root'],...(c?.roots??[]).map(r=>[r.id,r.id+' · '+r.hz+' Hz'])]);showFields();
 }
 function sync(){
  const s=host.snapshot(),c=s.value.project.context;
  if(preview&&stale(preview.before)||dependencyDraft&&stale(dependencyDraft.before))clear('Preview stale; prepare again.');
  $('tonal-snap-source').value=s.settings.snapSource;
  $('tonal-state').textContent=(c?.roots.length??0)+' roots · '+(c?.collection.references.length??0)+' references · '+s.settings.pitchVisible.length+' shown · '+s.settings.pitchTargets.length+' targets'+(s.settings.snapSource==='tonal'&&!s.settings.pitchTargets.length?' · No tonal target selected.':'');
  if(c!==lastContext){renderRoots(c);lastContext=c;lastSettings=-1;}
  if(lastSettings!==s.settingsRevision){renderRefs(c,s.settings);lastSettings=s.settingsRevision;}
 }
 $('tonal-operation').addEventListener('change',()=>{clear();$('tonal-continuity-label').hidden=$('tonal-operation').value!=='replace';$('tonal-continuity').checked=false;});
 $('tonal-dependency-prev').addEventListener('click',()=>{if(dependencyDraft){dependencyDraft.offset=Math.max(0,dependencyDraft.offset-16);renderDependencies();}});
 $('tonal-dependency-next').addEventListener('click',()=>{if(dependencyDraft){dependencyDraft.offset+=16;renderDependencies();}});
 $('tonal-dependency-follow').addEventListener('click',()=>bulk('follow'));
 $('tonal-dependency-preserve').addEventListener('click',()=>bulk('preserve'));
 $('tonal-dependency-detach').addEventListener('click',()=>bulk('detach'));
 $('tonal-dependency-cancel').addEventListener('click',()=>clear('Dependency draft cancelled.'));
 $('tonal-dependency-preview').addEventListener('click',()=>{
  const d=dependencyDraft;if(!d)return;
  try{
   if(stale(d.before))throw RangeError('Dependency draft stale; prepare again.');
   const options=dependencyOptions(d.before.value.project,d.proposal,[...d.choices.values()]);
   completePreview(d.before,d.proposal,d.affected,options);
   dependencyDraft=null;$('tonal-dependencies').hidden=true;$('tonal-dependency-rows').replaceChildren();
  }catch(e){notice(e.message,true);}
 });
 $('tonal-snap-source').addEventListener('change',()=>settings({snapSource:$('tonal-snap-source').value}));
 $('tonal-ed-preset').addEventListener('change',()=>{const n=$('tonal-ed-preset').value;if(n){$('tonal-divisions').value=n;$('tonal-period').value=n==='13'?'3/1':'2/1';}clear();});
 for(const id of ['tonal-divisions','tonal-period'])$(id).addEventListener('input',()=>{$('tonal-ed-preset').value='';});
 $('tonal-source').addEventListener('change',()=>{clear();syncScalePicker();});
 $('tonal-member-ids').addEventListener('input',syncScalePicker);
 $('tonal-scale-picker').addEventListener('toggle',syncScalePicker);
 $('tonal-scale-all').addEventListener('click',()=>setScaleMembers(true));
 $('tonal-scale-none').addEventListener('click',()=>setScaleMembers(false));
 $('tonal-coincidences').addEventListener('toggle',()=>{if($('tonal-coincidences').open){const p=guideProjection;guideProjection=null;setGuides(p);}});
 $('tonal-coincidence-choice').addEventListener('change',()=>{coincidenceOffset=0;renderCoincidence();});
 $('tonal-coincidence-prev').addEventListener('click',()=>{coincidenceOffset=Math.max(0,coincidenceOffset-64);renderCoincidence();});
 $('tonal-coincidence-next').addEventListener('click',()=>{coincidenceOffset+=64;renderCoincidence();});
 $('tonal-kind').addEventListener('change',()=>{clear();showFields();});$('tonal-root-choice').addEventListener('change',()=>{clear();showFields();});
 for(const form of ['tonal-create-form','tonal-root-form'])$(form).addEventListener('input',()=>clear());
 $('tonal-root-form').addEventListener('submit',e=>{e.preventDefault();prepare({kind:'add-root',rootId:$('tonal-root-id').value.trim(),hz:$('tonal-root-hz').valueAsNumber});});
 $('tonal-create-form').addEventListener('submit',e=>{
  e.preventDefault();const chosen=$('tonal-root-choice').value;
  const spec={kind:$('tonal-kind').value,referenceId:$('tonal-reference-id').value.trim(),newRoot:chosen==='',rootId:chosen||$('tonal-new-root-id').value.trim(),rootHz:$('tonal-new-root-hz').valueAsNumber};
  for(const f of fields)spec[camel(f)]=$('tonal-'+f).value.trim();
  const operation=$('tonal-operation').value;prepare(operation==='replace'?{kind:'replace',spec,continuity:$('tonal-continuity').checked}:{kind:'create',spec});
 });
 $('tonal-cancel').addEventListener('click',()=>clear('Preview cancelled.'));
 $('tonal-commit').addEventListener('click',()=>{
  if(!preview)return;const p=preview;preview=null;$('tonal-preview').hidden=true;onPreview(null);
  try{onCommit(p.plan,p.proposal.summary);if(p.proposal.added.length)onSettings({pitchVisible:newReferenceVisibility(host.snapshot().value.project.context,host.snapshot().settings,p.proposal.added)});notice('Reference transaction applied.');sync();}
  catch(e){host.cancel(p.plan);notice(e.message,true);}
 });
 $('tonal-panel').addEventListener('toggle',()=>{if(!$('tonal-panel').open)clear();});
 $('tonal-panel').addEventListener('keydown',e=>{if(e.key==='Escape'&&(preview||dependencyDraft)){e.stopPropagation();clear('Preview cancelled.');}});
 sync();return Object.freeze({sync,cancel:clear,setGuides});
}
