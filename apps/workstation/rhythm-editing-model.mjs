// Pure model for the Editing section of the Rhythm bar and the inspector's
// stored-time line (B.07.5). No DOM, no IO, no new commands: it explains the
// existing anchor and quantize rules (convert-time numerical, move-rhythm)
// and reads stored coordinates back exactly. Enablement is identical to the
// rules the workstation used before B.07.5 (F9, CA-03 to CA-09).
const freeze=Object.freeze;
const plural=(n,one,many=one+'s')=>n+' '+(n===1?one:many);

/**
 * Exact beat as a mixed number for reading: 7/2 → "3 + 1/2", -7/2 → "−3 − 1/2",
 * 1/3 → "1/3", 4/1 → "4". Input is a canonical fraction string.
 */
export function mixedBeat(value){
 const m=/^(-?)(\d+)\/(\d+)$/.exec(String(value));
 if(!m)return String(value);
 const neg=m[1]==='-',n=BigInt(m[2]),d=BigInt(m[3]),whole=n/d,rest=n%d,sign=neg?'−':'';
 if(rest===0n)return sign+whole;
 if(whole===0n)return sign+rest+'/'+d;
 return sign+whole+(neg?' − ':' + ')+rest+'/'+d;
}
function isOne(value){return /^1\/1$/.test(String(value));}
/** Inspector line for one native event (B07-D22). Read-only; editing stays in seconds. */
export function storedTimeText(e){
 if(!e)return '';
 if(e.anchor==='beats')return 'Stored: beat '+mixedBeat(e.startBeat)+', length '+mixedBeat(e.durationBeats)+' '+(isOne(e.durationBeats)?'beat':'beats')+
  '. Follows the tempo; the seconds above are evaluated from the tempo map.';
 return 'Stored: seconds. Stays in place when the tempo changes.';
}

/**
 * Read the selection and decide each Editing action.
 * @param {object[]} chosen selected native events (anchored project events)
 * @param {{mapped:boolean,grids:number,snapLevels:number,timeSnap?:boolean,isBound:(e:object)=>boolean}} ctx
 * Quantize follows the Snap time switch (owner decision, 2026-12-06).
 */
export function editingState(chosen,{mapped,grids,snapLevels,timeSnap=true,isBound}){
 const n=chosen.length,beats=chosen.filter(e=>e.anchor==='beats').length,seconds=n-beats;
 const boundSeconds=chosen.filter(e=>e.anchor!=='beats'&&isBound(e)).length,boundBeats=chosen.filter(e=>e.anchor==='beats'&&isBound(e)).length;
 const mixed=beats>0&&seconds>0;
 const bound=k=>plural(k,'note')+' '+(k===1?'is':'are')+' bound to a pitch identity and '+(k===1?'keeps its':'keep their')+' time anchor. Detach it under Pitch identity first, or select only free notes.';
 let state;
 if(!n)state='No selection';
 else if(mixed)state=plural(n,'note')+' · mixed anchors ('+seconds+' seconds, '+beats+' beats)';
 else state=plural(n,'note')+' · '+(beats?'beats: '+(n===1?'follows':'follow')+' the tempo':'seconds: '+(n===1?'stays':'stay')+' put when the tempo changes');
 if(n===1)state+='. '+storedTimeText(chosen[0]).replace(/\. Follows the tempo.*$|\. Stays in place.*$/,'');
 const toBeats=!n?{reason:'Select notes to anchor them.'}:!mapped?{reason:'Set a tempo first: beat positions need a tempo map.'}:
  !seconds?{reason:'Already anchored to beats.'}:boundSeconds?{reason:bound(boundSeconds)}:
  {effect:plural(seconds,'note')+' will follow tempo changes. Their current timing is kept (numerical conversion).'};
 const toSeconds=!n?{reason:'Select notes to anchor them.'}:!beats?{reason:'Already anchored to seconds.'}:boundBeats?{reason:bound(boundBeats)}:
  {effect:plural(beats,'note')+' will stay put when the tempo changes. Their current timing is kept.'};
 const quantize=!n?{reason:'Select notes to quantize them.'}:!grids?{reason:'Quantize needs a grid: choose a metre or add a lane under Lanes.'}:
  mixed?{reason:'Mixed anchors: anchor the selection to one type before quantizing.'}:!timeSnap?{reason:'Quantize follows Snap time: turn on Snap time in the Rhythm bar.'}:!snapLevels?{reason:'Quantize needs a Snap level: turn on Snap for a lane under Lanes.'}:
  {effect:'Moves the selection as one group so its earliest onset lands on the nearest snap guide. Spacing and curve shapes are kept; no note or point is rounded on its own.'};
 const pack=o=>freeze({enabled:!o.reason,text:o.reason??o.effect});
 return freeze({count:n,seconds,beats,mixed,state,toBeats:pack(toBeats),toSeconds:pack(toSeconds),quantize:pack(quantize)});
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
