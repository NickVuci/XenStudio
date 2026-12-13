// B.07.7 rhythm lanes: pure model. No DOM, no IO.
// A lane is one rhythmic reference grid. This module reads a grid as a time
// signature (or N pulses over a span) with a subdivision, builds grids from
// those choices with the existing xen-rhythm constructors only, and derives
// the per-level Show/Snap/Click choices from the project's `guides` section.
// Every edit is one `{kind:'rhythm'}` command, so it goes through the
// session's single validated commit path; nothing here moves notes.
import * as r from '../../packages/xen-rhythm/index.mjs';
import {asReferenceCollection} from './rhythm-document.mjs';
import {exactNumberText,formatExact} from './rhythm-rail-model.mjs';
import {readGuides,withGuideChange,validateGuides} from './guides-document.mjs';
import {ID_PATTERN,uniqueGridId,exactSignedText} from './rhythm-references-model.mjs';
const freeze=Object.freeze;

// ♩ stays the canonical beat (B07-D04): a 1/8 pulse is half a beat.
export const BOTTOMS=freeze([1,2,4,8,16]);
export const MAX_TOP=32;
export const SUBDIVISION_CHOICES=freeze([
 freeze({id:'none',label:'None'}),
 freeze({id:'2',label:'÷2',count:2}),
 freeze({id:'3',label:'÷3',count:3}),
 freeze({id:'4',label:'÷4',count:4}),
 freeze({id:'5',label:'÷5',count:5}),
 freeze({id:'6',label:'÷6',count:6}),
 freeze({id:'swing',label:'Swing 2:1',weights:freeze(['2','1'])})
]);
const KINDS=freeze(['show','snap','click']);
export const LEVEL_NAMES=freeze({cycle:'Bar',meter:'Metre',group:'Group',pulse:'Beat',subdivision:'Subdivision'});

const collection=doc=>asReferenceCollection(doc.rhythm);
const plain=s=>formatExact(r.canonicalBeat(s));

// ---- Groupings ------------------------------------------------------------
/** The grouping a top number gets by default: 5 → 3+2; compound /8 metres in threes. */
export function defaultGroups(top,bottom){
 if(top===5)return [3,2];
 if(bottom<8||top<5)return null;
 if(top%3===0)return Array(top/3).fill(3);
 if(top===7)return [2,2,3];
 // Threes, then twos: 8 → 3+3+2, 10 → 3+3+2+2, 11 → 3+3+3+2.
 const threes=Math.floor((top-2)/3),out=Array(threes).fill(3);
 for(let rest=top-3*threes;rest>0;rest-=2)out.push(2);
 return out;
}
/** Groupings of `top` pulses into twos and threes (at most `limit`), plus none. */
export function groupingChoices(top,limit=8){
 const out=[];
 const walk=(left,acc)=>{if(out.length>=limit)return;if(left===0){if(acc.length>1)out.push(acc);return;}for(const n of [2,3])if(n<=left)walk(left-n,[...acc,n]);};
 if(top<=12)walk(top,[]);
 return out;
}
export function parseGroups(text,top){
 const t=String(text??'').trim();
 if(!t||t==='none')return null;
 const parts=t.split(/\s*[+,\s]\s*/).filter(Boolean);
 if(!parts.every(p=>/^\d+$/.test(p)))throw new RangeError('Write the grouping as whole numbers joined by +, for example 3+3+2.');
 const groups=parts.map(Number);
 if(groups.some(n=>n<1))throw new RangeError('Each group needs at least one pulse.');
 if(groups.reduce((a,b)=>a+b,0)!==top)throw new RangeError('The groups must add up to '+top+'.');
 return groups.length>1?groups:null;
}

// ---- Lane specification ------------------------------------------------------
/**
 * A lane spec is either
 *  {mode:'signature', top, bottom, groups:null|number[], sub, origin}
 *  {mode:'span', count, period, sub, origin}  (N equal pulses over `period` beats)
 * with sub = null | {count} | {weights:[exact…]}.
 */
function subdivisionOf(spec){return spec.sub??null;}
function withSub(g,sub,equalPreset){
 if(!sub)return g;
 if(sub.count&&equalPreset){
  // Identical to the established quick-grid construction (rhythm-rail-model presetGrid).
  return r.createReferenceGrid({period:g.period,origin:g.origin,levels:[...g.levels,r.subdivideReferenceLevel(g,'pulse',{id:'subdivision',weights:Array(sub.count).fill(1)})]});
 }
 return r.appendReferenceSubdivision(g,'pulse',sub.count?{id:'subdivision',count:sub.count}:{id:'subdivision',weights:[...sub.weights]});
}
export function laneGrid(spec){
 const origin=r.canonicalBeat(spec.origin??0),sub=subdivisionOf(spec);
 if(spec.mode==='span'){
  const g=r.createReferenceGrid({period:spec.period,origin,levels:[r.equalReferenceLevel(spec.period,spec.count)]});
  return withSub(g,sub,false);
 }
 const {top,bottom}=spec;
 if(!Number.isSafeInteger(top)||top<1||top>MAX_TOP)throw new RangeError('The top number must be 1 to '+MAX_TOP+'.');
 if(!BOTTOMS.includes(bottom))throw new RangeError('The bottom number must be 1, 2, 4, 8 or 16.');
 const pulse=r.canonicalBeat('4/'+bottom);
 if(spec.groups&&spec.groups.length>1){
  const g=r.createGroupedReferenceGrid({pulses:Array(top).fill(pulse),groups:[...spec.groups],origin});
  return withSub(g,sub,false);
 }
 const period=r.scaleBeats(pulse,top+'/1');
 const level=r.equalReferenceLevel(period,top,{id:'pulse',parentId:'cycle'});
 return withSub(r.createReferenceGrid({period,origin,levels:[level]}),sub,true);
}
/** Copy accents from `from` onto same-shaped levels of `to`. */
function withAccents(to,from){
 if(!from.levels.some(l=>l.accents))return to;
 const levels=to.levels.map(l=>{const f=from.levels.find(x=>x.id===l.id);return f?.accents&&f.accents.length===l.steps.length?{...l,accents:f.accents}:l;});
 return r.createReferenceGrid({period:to.period,origin:to.origin,levels});
}
function equalSteps(steps){return steps.length>0&&steps.every(s=>r.canonicalBeat(s)===r.canonicalBeat(steps[0]));}
function runs(steps,spans){
 const out=[];let i=0;
 for(const span of spans){let n=0,sum='0/1';while(i<steps.length&&r.compareBeats(sum,span)<0){sum=r.addBeats(sum,steps[i++]);n++;}if(sum!==r.canonicalBeat(span))return null;out.push(n);}
 return i===steps.length?out:null;
}
const lanes=new WeakMap();
/** The lane reading of a grid: a spec when the chips can describe it exactly, else null (custom). */
export function readLane(grid){
 if(lanes.has(grid))return lanes.get(grid);
 const found=recognise(grid);lanes.set(grid,found);return found;
}
function recognise(grid){
 const pulse=grid.levels.find(l=>l.id==='pulse');
 if(!pulse||!equalSteps(pulse.steps))return null;
 const group=grid.levels.find(l=>l.id==='group'),sub=grid.levels.find(l=>l.id==='subdivision'&&l.parentId==='pulse');
 if(grid.levels.length>(1+(group?1:0)+(sub?1:0)))return null;
 const groups=group?runs(pulse.steps,group.steps):null;if(group&&!groups)return null;
 let subSpec=null;
 if(sub){
  const parts=runs(sub.steps,pulse.steps);if(!parts||parts.some(n=>n!==parts[0]))return null;
  const first=sub.steps.slice(0,parts[0]).map(s=>r.canonicalBeat(r.scaleBeats(s,invert(pulse.steps[0]))));
  subSpec=equalSteps(first)?{count:first.length}:{weights:integerWeights(first)};
 }
 const d=r.canonicalBeat(pulse.steps[0]),top=pulse.steps.length,candidates=[];
 const bottom=BOTTOMS.find(b=>r.canonicalBeat('4/'+b)===d);
 if(bottom)candidates.push({mode:'signature',top,bottom,groups:groups&&groups.length>1?groups:null,sub:subSpec,origin:grid.origin});
 if(!group)candidates.push({mode:'span',count:top,period:grid.period,sub:subSpec,origin:grid.origin});
 const target=r.serializeReferenceGrid(grid);
 for(const c of candidates){
  try{if(r.serializeReferenceGrid(withAccents(laneGrid(c),grid))===target)return freeze(c);}catch{/* not this form */}
 }
 return null;
}
/** Exact ratios as the smallest whole numbers: 2/3,1/3 → 2,1. */
function integerWeights(fracs){
 const g=(a,b)=>{while(b){[a,b]=[b,a%b];}return a;};
 const parts=fracs.map(f=>r.canonicalBeat(f).split('/').map(BigInt));
 const l=parts.reduce((acc,[,d])=>acc*d/g(acc,d),1n),ints=parts.map(([n,d])=>n*l/d),k=ints.reduce((a,b)=>g(a,b));
 return ints.map(n=>String(n/k));
}
function invert(b){const [n,d]=r.canonicalBeat(b).split('/');return d+'/'+n;}

export function subLabel(sub){
 if(!sub)return 'None';
 if(sub.count)return '÷'+sub.count;
 if(sub.weights.join(',')==='2,1')return 'Swing 2:1';
 return sub.weights.join(':');
}
export function subChoiceId(sub){
 if(!sub)return 'none';
 const found=SUBDIVISION_CHOICES.find(c=>c.count?c.count===sub.count:c.weights&&sub.weights&&c.weights.join()===sub.weights.join());
 return found?found.id:'custom';
}
/** Short chip text: `7/8`, `6/8 2+2+2`, `3 in 4`. */
export function signatureLabel(spec){
 if(!spec)return 'Custom';
 if(spec.mode==='span')return spec.count+' in '+plain(spec.period);
 const base=spec.top+'/'+spec.bottom,def=defaultGroups(spec.top,spec.bottom);
 return spec.groups&&(!def||def.join('+')!==spec.groups.join('+'))?base+' '+spec.groups.join('+'):base;
}

// ---- Edits --------------------------------------------------------------------
function entry(doc,id){const e=collection(doc).grids.find(g=>g.id===id);if(!e)throw new RangeError('Unknown lane “'+id+'”.');return e;}
function replaced(c,id,grid){return r.createReferenceCollection(c.grids.map(e=>e.id===id?{id,grid}:e));}
/** Change one lane's signature, subdivision or offset. Returns null for no change. */
export function planLane(doc,id,patch,label='Change lane '+id){
 const e=entry(doc,id),current=readLane(e.grid);
 if(!current)throw new RangeError(id+' is a custom grid; edit it under Exact settings.');
 let spec={...current,...patch};
 if(patch.mode==='signature'&&current.mode!=='signature'){
  spec={mode:'signature',top:patch.top??4,bottom:patch.bottom??4,groups:patch.groups??null,sub:spec.sub,origin:spec.origin};
 }
 if(patch.mode==='span'&&current.mode!=='span'){
  spec={mode:'span',count:patch.count??3,period:patch.period??e.grid.period,sub:spec.sub,origin:spec.origin};
 }
 if(spec.mode==='signature'&&(Object.hasOwn(patch,'top')||Object.hasOwn(patch,'bottom'))&&!Object.hasOwn(patch,'groups'))spec.groups=defaultGroups(spec.top,spec.bottom);
 if(spec.mode==='span'){
  if(!Number.isSafeInteger(spec.count)||spec.count<1||spec.count>r.MAX_CYCLE_STEPS)throw new RangeError('Enter a whole number of pulses.');
  spec.period=exactNumberText(formatExact(r.canonicalBeat(spec.period)));
 }
 const grid=withAccents(laneGrid(spec),e.grid);
 if(r.serializeReferenceGrid(grid)===r.serializeReferenceGrid(e.grid))return null;
 // Accents survive only when the levels keep their step counts.
 return freeze({command:freeze({kind:'rhythm',rhythm:replaced(collection(doc),id,grid)}),label,gridId:id});
}
/** Starts at: an exact signed beat offset for the lane's origin. */
export function planOffset(doc,id,text){
 const e=entry(doc,id),origin=exactSignedText(text);
 if(r.canonicalBeat(origin)===r.canonicalBeat(e.grid.origin))return null;
 const grid=r.transformReferenceGrid(e.grid,{shift:r.subtractBeats(origin,e.grid.origin)});
 return freeze({command:freeze({kind:'rhythm',rhythm:replaced(collection(doc),id,grid)}),label:'Offset lane '+id,gridId:id});
}
/** Move a lane by `steps` whole steps of `step` beats (the strip drag). */
export function planNudge(doc,id,step,steps){
 if(!Number.isSafeInteger(steps)||steps===0)return null;
 const e=entry(doc,id),shift=r.scaleBeats(step,steps+'/1');
 const grid=r.transformReferenceGrid(e.grid,{shift});
 return freeze({command:freeze({kind:'rhythm',rhythm:replaced(collection(doc),id,grid)}),label:'Offset lane '+id,gridId:id});
}
/** The drag step: the lane's subdivision if equal, else its pulse, else a quarter beat. */
export function dragStep(grid){
 for(const id of ['subdivision','pulse']){const l=grid.levels.find(x=>x.id===id);if(l&&equalSteps(l.steps))return r.canonicalBeat(l.steps[0]);}
 return '1/4';
}
/** Click a step of a level in the strip: normal → accented → silent → normal. */
export function planAccentCycle(doc,id,levelId,stepIndex){
 const e=entry(doc,id),level=e.grid.levels.find(l=>l.id===levelId);
 if(!level)throw new RangeError('Unknown level.');
 const now=level.accents?[...level.accents]:Array(level.steps.length).fill('1/1');
 const v=r.canonicalBeat(now[stepIndex]??'1/1');
 now[stepIndex]=v==='1/1'?'2/1':v==='0/1'?'1/1':'0/1';
 const accents=now.every(a=>r.canonicalBeat(a)==='1/1')?null:now;
 const grid=r.createReferenceGrid({period:e.grid.period,origin:e.grid.origin,levels:e.grid.levels.map(l=>l.id===levelId?{...l,accents}:l)});
 const word=now[stepIndex]==='2/1'?'Accent':now[stepIndex]==='0/1'?'Silence':'Normal';
 return freeze({command:freeze({kind:'rhythm',rhythm:replaced(collection(doc),id,grid)}),label:word+' '+(LEVEL_NAMES[level.role]??levelId).toLowerCase()+' '+(stepIndex+1)+' of '+id,gridId:id});
}
/** The level a strip click accents: the pulse, else the first level. */
export function accentLevel(grid){return grid.levels.find(l=>l.id==='pulse')??grid.levels[0]??null;}

/** A new lane. `kind`: signature (copy of `fromId`'s signature or 4/4), pulses (`count` against `fromId`'s bar), duplicate. */
export function planAddLane(doc,{kind,fromId=null,count=3,beats=4,denominator=4}){
 const c=collection(doc),from=fromId?c.grids.find(e=>e.id===fromId):null;
 let id,grid,label;
 if(kind==='duplicate'){
  if(!from)throw new RangeError('Choose a lane to duplicate.');
  id=uniqueGridId(c,from.id);grid=from.grid;label='Duplicate lane '+from.id;
 }else if(kind==='pulses'){
  if(!Number.isSafeInteger(count)||count<1||count>r.MAX_CYCLE_STEPS)throw new RangeError('Enter a whole number of pulses.');
  const period=from?from.grid.period:'4/1';
  id=uniqueGridId(c,'poly'+count);grid=laneGrid({mode:'span',count,period,sub:null,origin:from?from.grid.origin:0});
  label='Add lane '+count+' against '+(from?from.id:'4 beats');
 }else{
  const spec=from&&readLane(from.grid)?.mode==='signature'?{...readLane(from.grid)}:{mode:'signature',top:beats,bottom:denominator,groups:null,sub:null,origin:0};
  id=uniqueGridId(c,c.grids.length?'lane-'+(c.grids.length+1):'main');grid=laneGrid(spec);label='Add lane '+signatureLabel(spec);
 }
 // Grids need a tempo map: the first lane sets ♩ = 120 with it, as one edit (B07-D13).
 const tempo=doc.project.tempoMap?{}:{tempoMap:r.createConstantTempoMap(120)};
 const order=[...c.grids.map(e=>({id:e.id,grid:e.grid}))];
 const at=from?order.findIndex(e=>e.id===from.id)+1:order.length;
 order.splice(at,0,{id,grid});
 return freeze({command:freeze({kind:'rhythm',rhythm:r.createReferenceCollection(order),...tempo}),label,gridId:id});
}
/** A plan with ♩ = 120 added when the project has no tempo map yet (B07-D13). */
export function withTempo(doc,plan){
 if(!plan||doc.project.tempoMap)return plan;
 return freeze({...plan,command:freeze({...plan.command,tempoMap:r.createConstantTempoMap(120)})});
}
/** N equal pulses over `spanText` beats, as one new lane. */
export function planAddPulses(doc,count,spanText){
 if(!Number.isSafeInteger(count)||count<1||count>r.MAX_CYCLE_STEPS)throw new RangeError('Enter a whole number of pulses.');
 const c=collection(doc),id=uniqueGridId(c,'poly'+count),period=exactNumberText(String(spanText).trim());
 const grid=laneGrid({mode:'span',count,period,sub:null,origin:0});
 return withTempo(doc,freeze({command:freeze({kind:'rhythm',rhythm:r.withReferenceCollectionGrid(c,id,grid)}),label:'Add lane '+count+' over '+formatExact(r.canonicalBeat(period)),gridId:id}));
}
/** Rename keeps the lane's place, its style and its Show/Snap/Click choices (one edit). */
export function planRename(doc,id,next){
 const name=String(next??'').trim(),c=collection(doc);entry(doc,id);
 if(name===id)return null;
 if(!ID_PATTERN.test(name)||name==='cycle')throw new RangeError('Use a name that starts with a letter and has only letters, digits, - or _.');
 if(c.grids.some(e=>e.id===name))throw new RangeError('Another lane is already called '+name+'.');
 const rhythm=r.createReferenceCollection(c.grids.map(e=>e.id===id?{id:name,grid:e.grid}:e));
 const look=readGuides(doc.guides),style=look.rhythm[id];
 const command={kind:'rhythm',rhythm};
 if(style){
  const map={...look.rhythm};delete map[id];
  // Keep the moved style's position-independent colour: a default colour is by order and order is kept.
  command.guides=validateGuides({grid:look.grid,rhythm:{...map,[name]:style},tonal:look.tonal});
 }
 return freeze({command:freeze(command),label:'Rename lane '+id+' to '+name,gridId:name});
}
/** Remove a lane together with its style and choices (one edit; Undo restores both). */
export function planRemoveLane(doc,id){
 const c=collection(doc);entry(doc,id);
 const rhythm=r.removeReferenceCollectionGrid(c,id),look=readGuides(doc.guides),command={kind:'rhythm',rhythm};
 if(look.rhythm[id]){const map={...look.rhythm};delete map[id];command.guides=validateGuides({grid:look.grid,rhythm:map,tonal:look.tonal});}
 return freeze({command:freeze(command),label:'Remove rhythmic grid',gridId:id,
  confirm:'Remove lane '+id+' (levels '+['cycle',...entry(doc,id).grid.levels.map(l=>l.id)].join(', ')+') with its style and Show, Snap and Click choices? Notes never move.'});
}

// ---- Show, Snap and Click choices -------------------------------------------
/** Defaults: every level is drawn and snapped; cycle and pulse levels click. */
export function choiceDefault(kind,role){return kind==='click'?role==='cycle'||role==='pulse':true;}
function levelsOf(grid){return [{id:'cycle',role:'cycle'},...grid.levels.map(l=>({id:l.id,role:l.role}))];}
/** Session selections derived from the document: the authority for drawing, snapping and clicks. */
export function laneSelections(doc){
 const look=readGuides(doc.guides),out={rhythmVisible:[],rhythmTargets:[],rhythmClick:[]};
 const field={show:'rhythmVisible',snap:'rhythmTargets',click:'rhythmClick'};
 for(const e of collection(doc).grids){
  const style=look.rhythm[e.id],saved=style?.levels??{};
  for(const l of levelsOf(e.grid))for(const kind of KINDS){
   const on=kind==='show'&&style?.hidden?false:Object.hasOwn(saved[l.id]??{},kind)?saved[l.id][kind]:choiceDefault(kind,l.role);
   if(on)out[field[kind]].push({gridId:e.id,levelId:l.id});
  }
 }
 return out;
}
export function laneChoice(doc,gridId,levelId,kind){
 const e=entry(doc,gridId),l=levelsOf(e.grid).find(x=>x.id===levelId);if(!l)return false;
 const style=readGuides(doc.guides).rhythm[gridId],saved=style?.levels?.[levelId];
 if(kind==='show'&&style?.hidden)return false;
 return saved&&Object.hasOwn(saved,kind)?saved[kind]:choiceDefault(kind,l.role);
}
/** 'on', 'off' or 'mixed' over a lane's levels. */
export function laneState(doc,gridId,kind){
 const e=entry(doc,gridId),values=levelsOf(e.grid).map(l=>laneChoice(doc,gridId,l.id,kind));
 return values.every(Boolean)?'on':values.some(Boolean)?'mixed':'off';
}
/**
 * The guides change that sets `kind` on `levelIds` (all levels when omitted)
 * of lane `gridId`. Choices equal to the default are not written.
 */
export function choiceChange(doc,gridId,kind,on,levelIds=null){
 if(!KINDS.includes(kind))throw new RangeError('Unknown lane choice.');
 const e=entry(doc,gridId),all=levelsOf(e.grid),chosen=levelIds?all.filter(l=>levelIds.includes(l.id)):all;
 const style=readGuides(doc.guides).rhythm[gridId]??{},levels={};
 for(const [k,v] of Object.entries(style.levels??{}))if(all.some(l=>l.id===k))levels[k]={...v};
 if(kind==='show'&&style.hidden)for(const l of all)levels[l.id]={...(levels[l.id]??{}),show:false};
 for(const l of chosen){
  const rec={...(levels[l.id]??{})};
  if(on===choiceDefault(kind,l.role))delete rec[kind];else rec[kind]=on;
  if(Object.keys(rec).length)levels[l.id]=rec;else delete levels[l.id];
 }
 const patch={levels:Object.keys(levels).length?levels:null};
 // Turning a lane's Show on also clears an older whole-grid hide (Guides panel).
 if(kind==='show'&&on&&style.hidden)patch.hidden=null;
 return freeze({kind:'rhythm',id:gridId,style:patch});
}
export function choiceLabel(gridId,kind,on,levelName=null){
 const word={show:on?'Show':'Hide',snap:on?'Snap to':'No snap to',click:on?'Click':'Mute'}[kind];
 return word+' '+(levelName?levelName.toLowerCase()+' of ':'')+'lane '+gridId;
}
export function applyChoice(guides,change,doc){
 return withGuideChange(guides,change,{rhythmIds:collection(doc).grids.map(e=>e.id),tonalIds:Object.keys(readGuides(guides).tonal)});
}
