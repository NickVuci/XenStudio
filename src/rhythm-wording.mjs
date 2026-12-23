// Every sentence the Rhythm bar and the inspector's timing line say about a project. Musical facts come
// from XenCore; this file only puts them into words, so wording can change without touching the model.
import {evaluateRhythmValue,secondsToBeat,tempoAtBeat,validateTempoMap} from 'xencore/rhythm';
import {asReferenceCollection,formatExact,gridAlignment,gridLevels,metreLabel,mixedBeat,readMain,timingEdits} from 'xencore/project';
const freeze=Object.freeze;
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many);

// ---- The bar itself -----------------------------------------------------------
/** Long state line (#rhythm-state): unchanged wording, compact numbers. */
export function stateText(doc){
 const m=doc.project.tempoMap,grids=doc.rhythm?.grids.length??0;
 if(!m)return 'Free time · no tempo map';
 return (m.points.length===1?'Tempo: '+formatExact(m.points[0].bpm)+' BPM':'Variable tempo map · '+m.points.length+' points')+(grids?' · '+grids+(grids===1?' grid':' independent grids'):' · no guide grid');
}
/** Short summary for the collapsed rail. */
export function summaryText(doc,view){
 const m=doc.project.tempoMap,c=asReferenceCollection(doc.rhythm),read=readMain(doc.rhythm),others=c.grids.length-(read?1:0);
 const active=view.guides||view.snap||view.click;
 let ref;
 if(!m||!c.grids.length)ref='Free time';
 else if(read)ref=metreLabel(read)+(others?' + '+others+(others===1?' grid':' grids'):'');
 else ref=others+(others===1?' grid':' grids');
 if(m&&c.grids.length&&!active)ref+=' (off)';
 const tempo=!m?'':m.points.length===1?'♩ = '+formatExact(m.points[0].bpm):'Variable tempo';
 return tempo?ref+' · '+tempo:ref;
}

// ---- Lanes and grids ----------------------------------------------------------
export const REFINEMENT_MODES=Object.freeze([
 {id:'weights',label:'Weights (same in every parent step)',placeholder:'1,1,1'},
 {id:'count',label:'Equal parts',placeholder:'3'},
 {id:'countsByStep',label:'Equal parts per parent step',placeholder:'2,3,2,3'},
 {id:'weightsByStep',label:'Weights per parent step',placeholder:'1,1 | 2,1 | 1'}
]);
export function levelChain(grid){
 return gridLevels(grid).slice(1).map(l=>l.id+' '+l.count+(l.accents?' (accented)':'')).join(' › ')||'cycle only';
}
export function gridSummary(e){
 return e.id+' · '+formatExact(e.grid.period)+' beats · origin '+formatExact(e.grid.origin);
}
/** When the grids line up, in words. */
export function alignmentText(c){
 const grids=c?.grids??[];
 if(!grids.length)return '';
 const {common,starts}=gridAlignment(c);
 if(grids.length===1)return 'Alignment: '+grids[0].id+' repeats every '+formatExact(common)+' beats.';
 return 'Alignment: all '+grids.length+' grids repeat together every '+formatExact(common)+' beats; '+
  (starts?'their cycle starts coincide every '+formatExact(starts.period)+' beats, first at beat '+formatExact(starts.phase)+'.':'their cycle starts never coincide.');
}

// ---- Tempo --------------------------------------------------------------------
export const INTERPOLATION_LABELS=freeze({step:'Step','linear-bpm':'Linear BPM','linear-period':'Linear period'});
export function modeText(map){
 if(!map)return 'No tempo map: free time. Set ♩ = above or apply points below.';
 const m=validateTempoMap(map);
 if(m.points.length===1)return 'Constant tempo · ♩ = '+formatExact(m.points[0].bpm)+' from beat '+formatExact(m.points[0].beat)+' at '+formatExact(m.startSeconds)+' s.';
 const kinds=[...new Set(m.points.slice(0,-1).map(p=>INTERPOLATION_LABELS[p.interpolation].toLowerCase()))];
 return 'Variable tempo · '+m.points.length+' points ('+kinds.join(', ')+') · ♩ '+formatExact(m.points[0].bpm)+' → '+formatExact(m.points.at(-1).bpm)+'.';
}
function segmentAt(m,beat){let i=-1;for(let k=0;k<m.points.length&&evaluateRhythmValue(m.points[k].beat)<=beat;k++)i=k;return i;}
/**
 * Tempo under the playhead. Exact (compact rational) where the tempo is held
 * by a step or constant segment; otherwise "≈" with two decimals.
 */
export function playheadTempo(map,seconds){
 if(!map||!Number.isFinite(seconds))return null;
 const m=validateTempoMap(map);
 try{
  const beat=secondsToBeat(m,seconds),i=segmentAt(m,beat),p=m.points[Math.max(0,i)],next=m.points[i+1];
  if(i<0||!next||p.interpolation==='step'||p.bpm===next.bpm||beat===evaluateRhythmValue(p.beat))return freeze({exact:true,beat,text:'♩ = '+formatExact(p.bpm)});
  return freeze({exact:false,beat,text:'♩ ≈ '+tempoAtBeat(m,beat).toFixed(2)});
 }catch(e){return freeze({exact:false,beat:null,text:'♩ unavailable here ('+e.message+')'});}
}
export function affectedText(c){
 const n=(k,one,many)=>k+' '+(k===1?one:many);
 if(!c.beats&&!c.seconds)return 'No notes yet; nothing moves.';
 const parts=[c.beats?(c.moved?n(c.moved,'beat-anchored note will move','beat-anchored notes will move'):'Beat-anchored notes keep their timing'):null,
  c.seconds?n(c.seconds,'seconds note stays','seconds notes stay')+' in place':null,c.unknown?n(c.unknown,'note','notes')+' cannot be evaluated':null].filter(Boolean);
 return parts.join('; ')+'.';
}

// ---- Timing of the selection (B.07.5) -------------------------------------------
function isOne(value){return /^1\/1$/.test(String(value));}
/** Inspector line for one native event (B07-D22). Read-only; editing stays in seconds. */
export function storedTimeText(e){
 if(!e)return '';
 if(e.anchor==='beats')return 'Stored: beat '+mixedBeat(e.startBeat)+', length '+mixedBeat(e.durationBeats)+' '+(isOne(e.durationBeats)?'beat':'beats')+
  '. Follows the tempo; the seconds above are evaluated from the tempo map.';
 return 'Stored: seconds. Stays in place when the tempo changes.';
}
const REASONS=freeze({
 toBeats:{empty:'Select notes to anchor them.','no-tempo':'Set a tempo first: beat positions need a tempo map.',already:'Already anchored to beats.'},
 toSeconds:{empty:'Select notes to anchor them.',already:'Already anchored to seconds.'},
 quantize:{empty:'Select notes to quantize them.','no-grid':'Quantize needs a grid: choose a metre or add a lane under Lanes.',
  mixed:'Mixed anchors: anchor the selection to one type before quantizing.','snap-off':'Quantize follows Snap time: turn on Snap time in the Rhythm bar.',
  'no-level':'Quantize needs a Snap level: turn on Snap for a lane under Lanes.'}
});
/** Each timing button for the selected native events: whether it works, and what it does or why not. ctx: see timingEdits. */
export function editingState(chosen,ctx){
 const {count:n,seconds,beats,mixed,boundSeconds,boundBeats,...edits}=timingEdits(chosen,ctx);
 const bound=k=>plural(k,'note')+' '+(k===1?'is':'are')+' bound to a pitch identity and '+(k===1?'keeps its':'keep their')+' time anchor. Detach it under Pitch identity first, or select only free notes.';
 let state;
 if(!n)state='No selection';
 else if(mixed)state=plural(n,'note')+' · mixed anchors ('+seconds+' seconds, '+beats+' beats)';
 else state=plural(n,'note')+' · '+(beats?'beats: '+(n===1?'follows':'follow')+' the tempo':'seconds: '+(n===1?'stays':'stay')+' put when the tempo changes');
 if(n===1)state+='. '+storedTimeText(chosen[0]).replace(/\. Follows the tempo.*$|\. Stays in place.*$/,'');
 const effects={
  toBeats:plural(seconds,'note')+' will follow tempo changes. Their current timing is kept (numerical conversion).',
  toSeconds:plural(beats,'note')+' will stay put when the tempo changes. Their current timing is kept.',
  quantize:'Moves the selection as one group so its earliest onset lands on the nearest snap guide. Spacing and curve shapes are kept; no note or point is rounded on its own.'
 };
 const button=name=>{const why=edits[name];return freeze({enabled:!why,text:!why?effects[name]:why==='bound'?bound(name==='toBeats'?boundSeconds:boundBeats):REASONS[name][why]});};
 return freeze({count:n,seconds,beats,mixed,state,toBeats:button('toBeats'),toSeconds:button('toSeconds'),quantize:button('quantize')});
}
/** Anchor counts for the multi-selection summary, e.g. " · 2 seconds, 1 beats". */
export function anchorSummary(chosen){
 const beats=chosen.filter(e=>e.anchor==='beats').length,seconds=chosen.length-beats;
 if(!chosen.length)return '';
 return ' · '+(beats&&seconds?seconds+' seconds, '+beats+' beats':beats?'beats':'seconds');
}
/** Help text for the New events choice. */
export function newAnchorText(anchor,mapped){
 if(!mapped)return 'New notes are anchored to seconds until the project has a tempo.';
 return anchor==='beats'?'New notes are anchored to beats: they follow tempo changes.':'New notes are anchored to seconds: they stay put when the tempo changes.';
}
/**
 * One line naming both snaps (B.07.6). Time and pitch snapping are
 * independent: either, both or neither can be on.
 * @param {{time:boolean,levels:{gridId:string,levelId:string}[],pitch:'off'|'tonal',pitchTargets:number}} s
 */
export function snapState({time,levels,pitch,pitchTargets}){
 const names=levels.map(l=>l.gridId+' '+l.levelId),list=names.length<=1?names.join(''):names.slice(0,-1).join(', ')+' and '+names.at(-1);
 const t=!time?'Time snap off':levels.length?'Time snaps to '+list:'Time snap on, but no level is ticked for Snap';
 const p=pitch!=='tonal'?'pitch snap off':pitchTargets?'pitch snaps to '+plural(pitchTargets,'tonal target'):'pitch snap on, but no tonal target is selected';
 return t+' · '+p+'.';
}

// ---- The piano roll -----------------------------------------------------------
/** What the roll leaves out when there is not room for every chosen level. */
export function hiddenText(hidden){
 if(!hidden.length)return '';
 const names=hidden.slice(0,6).map(p=>p.gridId+' '+p.levelId).join(', ')+(hidden.length>6?' and '+(hidden.length-6)+' more':'');
 return 'Finest guides hidden at this zoom ('+names+'). Snap and click targets are unchanged; zoom in to see them.';
}
