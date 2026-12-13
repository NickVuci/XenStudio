// Shared DOM target picker. Empty selections are deliberate; exact aliases
// remain separate nominal options. No automatic nearest-member selection.
import {intervalValueKey} from '../../packages/xen-math/index.mjs';
import {exactIntervalLabel} from './tonal-reference.mjs';
export const el=(tag,text,attrs={})=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
export function selectField(label,options,{value='',id}={}){
 const l=el('label',label),input=el('select',undefined,id?{id}:{});
 for(const [k,text] of options)input.append(el('option',text,{value:k}));
 input.value=value;l.append(input);return {label:l,input};
}
export function identityDraft(identity){
 if(!identity)return {kind:'',rootId:'',interval:'1/1',referenceId:'',memberId:'',periodIndex:'0'};
 return identity.kind==='interval'?{kind:'interval',rootId:identity.rootId,interval:'key:'+intervalValueKey(identity.interval)}:{kind:'degree',referenceId:identity.position.referenceId,memberId:identity.position.memberId,periodIndex:String(identity.position.periodIndex)};
}
export function createIdentityTarget(container,context,{prefix,initial=identityDraft(null),onChange=()=>{}}){
 const draft={...initial};container.replaceChildren();container.classList.add('identity-target');
 const kind=selectField('Identity type',[['','Choose identity'],['interval','Exact interval'],['degree','Qualified degree']],{id:prefix+'-kind',value:draft.kind});
 const rest=el('div',undefined,{class:'identity-target'});container.append(kind.label,rest);
 function draw(){
  rest.replaceChildren();draft.kind=kind.input.value;
  if(draft.kind==='interval'){
   const root=selectField('Stable root',[['','Choose root'],...(context?.roots??[]).map(r=>[r.id,r.id+' · '+r.hz+' Hz'])],{id:prefix+'-root',value:draft.rootId??''});
   const label=el('label','Exact interval (ratio or key:)'),ratio=el('input',undefined,{id:prefix+'-interval',maxlength:'8192',spellcheck:'false'});ratio.value=draft.interval??'1/1';
   root.input.addEventListener('change',()=>{draft.rootId=root.input.value;onChange();});
   ratio.addEventListener('input',()=>{draft.interval=ratio.value;onChange();});label.append(ratio);rest.append(root.label,label);
  }else if(draft.kind==='degree'){
   const ref=selectField('Reference',[['','Choose reference'],...(context?.collection.references??[]).map(r=>[r.id,r.id+' · '+context.bindings.find(b=>b.referenceId===r.id).rootId])],{id:prefix+'-reference',value:draft.referenceId??''});
   const members=el('div',undefined,{class:'identity-target'});
   function drawMembers(){
    members.replaceChildren();const source=context?.collection.references.find(r=>r.id===draft.referenceId);
    const member=selectField('Nominal member',[['','Choose member'],...(source?.members??[]).map(m=>[m.id,m.id+(m.label?' · '+m.label:'')+' · '+exactIntervalLabel(m.interval)])],{id:prefix+'-member',value:draft.memberId??''});
    const label=el('label','Signed period index'),index=el('input',undefined,{id:prefix+'-period',type:'text',inputmode:'text',maxlength:'9'});index.value=draft.periodIndex??'0';
    if(source?.period===null){index.value='0';draft.periodIndex='0';index.readOnly=true;}
    member.input.addEventListener('change',()=>{draft.memberId=member.input.value;onChange();});
    index.addEventListener('input',()=>{draft.periodIndex=index.value;onChange();});label.append(index);members.append(member.label,label);
   }
   ref.input.addEventListener('change',()=>{draft.referenceId=ref.input.value;draft.memberId='';draft.periodIndex='0';drawMembers();onChange();});rest.append(ref.label,members);drawMembers();
  }
 }
 kind.input.addEventListener('change',()=>{draw();onChange();});draw();
 function value(){return draft.kind==='interval'?{kind:'interval',rootId:draft.rootId??'',interval:(draft.interval??'').trim()}:draft.kind==='degree'?{kind:'degree',referenceId:draft.referenceId??'',memberId:draft.memberId??'',periodIndex:(draft.periodIndex??'').trim()}:{kind:''};}
 return Object.freeze({value});
}
