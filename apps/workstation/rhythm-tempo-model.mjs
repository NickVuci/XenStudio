// Pure model for the Tempo section of the Rhythm bar (B.07.4). No DOM, no IO.
// The project's single canonical tempo map stays owned by Xen Rhythm: every
// edit here produces a complete candidate map with createTempoMap and is
// committed as the existing {kind:'tempo'} command. Points that the user did
// not touch keep their exact strings, so they stay byte-identical.
import {createTempoMap,validateTempoMap,serializeTempoMap,beatToSeconds,secondsToBeat,tempoAtBeat,
 evaluateRhythmValue,canonicalBeat,TEMPO_INTERPOLATIONS,MAX_TEMPO_POINTS} from '../../packages/xen-rhythm/index.mjs';
import {exactNumberText,formatExact} from './rhythm-rail-model.mjs';
const freeze=Object.freeze;
export {TEMPO_INTERPOLATIONS};
/** Rows shown in the point table; larger maps are edited as exact text. */
export const TABLE_LIMIT=64;
/** B07-D07 gesture rationalisation: beats to 1/48, BPM to 0.01. */
export const BEAT_GRID=48,BPM_GRID=100;
export const DEFAULT_ROWS=freeze([freeze({beat:'0',bpm:'120',interpolation:'step'})]);
export const INTERPOLATION_LABELS=freeze({step:'Step','linear-bpm':'Linear BPM','linear-period':'Linear period'});

// ---- Exact text ------------------------------------------------------------
/** Signed exact integer, fraction or terminating decimal → canonical fraction string. */
export function exactSignedText(text,label='Value'){
 if(typeof text!=='string')throw new RangeError(label+': enter a number.');
 const t=text.trim(),m=/^([+-]?)(.*)$/.exec(t),sign=m[1]==='-'?'-':'';
 let body;
 try{body=exactNumberText(m[2]);}catch{throw new RangeError(label+': enter an exact number such as 2, -1/3 or 1.5.');}
 return canonicalBeat(sign+body);
}
function positiveText(text,label){
 let v;try{v=canonicalBeat(exactNumberText(text));}catch{throw new RangeError(label+': enter a positive number such as 120, 120.5 or 241/2.');}
 if(v.startsWith('0/'))throw new RangeError(label+' must be greater than zero.');
 return v;
}

// ---- Table rows <-> canonical map ------------------------------------------
/** Display rows for a map: compact exact numbers (120, 120.5, 1/3). */
export function rowsFromMap(map){
 if(!map)return DEFAULT_ROWS;
 return freeze(validateTempoMap(map).points.map(p=>freeze({beat:formatExact(p.beat),bpm:formatExact(p.bpm),interpolation:p.interpolation})));
}
export function startText(map){return map?formatExact(validateTempoMap(map).startSeconds):'0';}
/**
 * Build the canonical map from table rows. Errors name the row. The map must
 * also be numerically usable at the workstation boundary, exactly like the
 * exact-text editor (parseTempoEditor), so the two editors accept the same maps.
 */
export function mapFromRows(start,rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>MAX_TEMPO_POINTS)throw new RangeError('Enter 1–'+MAX_TEMPO_POINTS+' tempo points.');
 const startSeconds=exactSignedText(start,'Start seconds');
 const points=rows.map((r,i)=>{
  const at='Row '+(i+1)+' ';
  if(!TEMPO_INTERPOLATIONS.includes(r.interpolation))throw new RangeError(at+'curve must be step, linear-bpm or linear-period.');
  return {beat:exactSignedText(r.beat,at+'beat'),bpm:positiveText(r.bpm,at+'♩'),interpolation:r.interpolation};
 });
 for(let i=1;i<points.length;i++)if(compare(points[i].beat,points[i-1].beat)<=0)
  throw new RangeError('Row '+(i+1)+' beat must be later than row '+i+'.');
 if(points.at(-1).interpolation!=='step')throw new RangeError('The last row holds its tempo, so its curve must be step.');
 const map=createTempoMap({startSeconds,points});
 beatToSeconds(map,evaluateRhythmValue(map.points[0].beat));
 return map;
}
function compare(a,b){const [an,ad]=a.split('/').map(BigInt),[bn,bd]=b.split('/').map(BigInt),d=an*bd-bn*ad;return d<0n?-1:d>0n?1:0;}
export function sameMap(a,b){return a===b||!!a&&!!b&&serializeTempoMap(a)===serializeTempoMap(b);}
/** One undoable {kind:'tempo'} edit, or null when canonically identical (no history). */
export function planMap(doc,map,label='Set tempo map'){
 if(sameMap(doc.project.tempoMap,map))return null;
 return freeze({command:freeze({kind:'tempo',tempoMap:map}),label,confirm:null});
}

// ---- Point operations on a canonical map ------------------------------------
const spec=(map,points)=>({startSeconds:map.startSeconds,points});
const exactPoints=map=>validateTempoMap(map).points.map(p=>({beat:p.beat,bpm:p.bpm,interpolation:p.interpolation}));
/**
 * Insert a point at an exact beat. Tempo defaults to the tempo there (rounded
 * to 0.01); the new point continues the curve of the segment it splits, and a
 * point after the last one holds (step). Throws if a point is already there.
 */
export function insertPoint(map,beat,{bpm,interpolation}={}){
 const pts=exactPoints(map),b=canonicalBeat(beat);
 if(pts.some(p=>compare(p.beat,b)===0))throw new RangeError('There is already a tempo point at beat '+formatExact(b)+'.');
 let i=pts.findIndex(p=>compare(p.beat,b)>0);if(i<0)i=pts.length;
 const inherit=i===0?pts[0].interpolation:i===pts.length?'step':pts[i-1].interpolation;
 const value=bpm??tempoAt(map,b);
 pts.splice(i,0,{beat:b,bpm:canonicalBeat(value),interpolation:interpolation??inherit});
 return createTempoMap(spec(map,pts));
}
/**
 * Tempo at an exact beat as an exact string: the held value itself inside a
 * step or constant segment, otherwise the ramp's tempo rounded to 0.01.
 */
export function tempoAt(map,beat){
 const m=validateTempoMap(map),b=canonicalBeat(beat);
 let i=-1;for(let k=0;k<m.points.length&&compare(m.points[k].beat,b)<=0;k++)i=k;
 const p=m.points[Math.max(0,i)],next=m.points[i+1];
 if(i<0||!next||p.interpolation==='step'||p.bpm===next.bpm)return p.bpm;
 return rationaliseBpm(tempoAtBeat(m,evaluateRhythmValue(b)));
}
/**
 * Delete a non-first point. The first point anchors Start seconds, so it can
 * only be moved in tempo. If the last point is deleted, the new last point
 * becomes step (the map's own rule) — the only other value that changes.
 */
export function removePoint(map,index){
 const pts=exactPoints(map);
 if(!Number.isSafeInteger(index)||index<1||index>=pts.length)throw new RangeError('The first tempo point anchors Start seconds and cannot be deleted.');
 pts.splice(index,1);
 if(pts.at(-1).interpolation!=='step')pts[pts.length-1]={...pts.at(-1),interpolation:'step'};
 return createTempoMap(spec(map,pts));
}
/** Move one point to an exact beat and/or BPM; the first point keeps its beat. */
export function movePoint(map,index,{beat,bpm}){
 const pts=exactPoints(map);
 if(!Number.isSafeInteger(index)||index<0||index>=pts.length)throw new RangeError('Unknown tempo point.');
 const p={...pts[index]};
 if(beat!==undefined&&index>0)p.beat=canonicalBeat(beat);
 if(bpm!==undefined)p.bpm=canonicalBeat(bpm);
 pts[index]=p;
 if(index>0&&compare(p.beat,pts[index-1].beat)<=0||index<pts.length-1&&compare(p.beat,pts[index+1].beat)>=0)throw new RangeError('A tempo point must stay between its neighbours.');
 return createTempoMap(spec(map,pts));
}

// ---- Gesture rationalisation (B07-D07) --------------------------------------
function nearest(x,grid){
 if(!Number.isFinite(x))throw new RangeError('Position is not a finite number.');
 const k=Math.round(x*grid);if(!Number.isSafeInteger(k))throw new RangeError('Position is outside the editable range.');
 return canonicalBeat(k+'/'+grid);
}
export function rationaliseBeat(x){return nearest(x,BEAT_GRID);}
export function rationaliseBpm(x){const v=nearest(x,BPM_GRID);if(v.startsWith('-')||v.startsWith('0/'))return canonicalBeat('1/'+BPM_GRID);return v;}
/**
 * Candidate exact beat for dragging point `index` to numeric beat `x`, kept
 * strictly between its neighbours. `snapped` (an exact beat from the active
 * snap target) wins when it is admissible. Returns null if no 1/48 position fits.
 */
export function dragBeat(map,index,x,snapped=null){
 const pts=validateTempoMap(map).points;
 if(index===0)return pts[0].beat;
 const lo=pts[index-1].beat,hi=pts[index+1]?.beat??null;
 const inside=b=>compare(b,lo)>0&&(hi===null||compare(b,hi)<0);
 if(snapped!==null&&inside(canonicalBeat(snapped)))return canonicalBeat(snapped);
 const loN=evaluateRhythmValue(lo),hiN=hi===null?Infinity:evaluateRhythmValue(hi);
 const clamped=Math.min(Math.max(x,loN),hiN),k=Math.round(clamped*BEAT_GRID);
 for(const c of [k,k+1,k-1]){const b=canonicalBeat(c+'/'+BEAT_GRID);if(inside(b))return b;}
 return null;
}

// ---- Read-outs ---------------------------------------------------------------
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
const knotsOf=e=>e.pitchCurve??e.offsets??[];
function beatTimes(map,e){
 const start=evaluateRhythmValue(e.startBeat),out=[beatToSeconds(map,start),beatToSeconds(map,start+evaluateRhythmValue(e.durationBeats))];
 for(const k of knotsOf(e))if(typeof k.offsetBeats==='string')out.push(beatToSeconds(map,start+evaluateRhythmValue(k.offsetBeats)));
 return out;
}
/**
 * Timing consequence of replacing `before` with `after` for an anchored
 * project: beat-anchored events whose start, end or any knot moves, and
 * seconds-anchored events (which never move).
 */
export function affectedCounts(project,before,after){
 let beats=0,moved=0,seconds=0,unknown=0;
 for(const e of project.events){
  if(e.anchor!=='beats'){seconds++;continue;}
  beats++;
  if(!before){moved++;continue;}
  try{const a=beatTimes(before,e),b=beatTimes(after,e);if(a.some((t,i)=>Math.abs(t-b[i])>1e-9*Math.max(1,Math.abs(t))))moved++;}
  catch{unknown++;}
 }
 return freeze({beats,moved,seconds,unknown});
}
export function affectedText(c){
 const n=(k,one,many)=>k+' '+(k===1?one:many);
 if(!c.beats&&!c.seconds)return 'No notes yet; nothing moves.';
 const parts=[c.beats?(c.moved?n(c.moved,'beat-anchored note will move','beat-anchored notes will move'):'Beat-anchored notes keep their timing'):null,
  c.seconds?n(c.seconds,'seconds note stays','seconds notes stay')+' in place':null,c.unknown?n(c.unknown,'note','notes')+' cannot be evaluated':null].filter(Boolean);
 return parts.join('; ')+'.';
}

// ---- Graph lane (B07-D06) ----------------------------------------------------
const knotCache=new WeakMap();
function knotSeconds(map){
 let s=knotCache.get(map);
 if(!s){s=map.points.map(p=>beatToSeconds(map,evaluateRhythmValue(p.beat)));knotCache.set(map,s);}
 return s;
}
/**
 * Polyline of (seconds, BPM) over [start, start+span] sampled from the
 * authoritative mapping: held segments as horizontal runs with a vertical
 * jump at the boundary, ramps at ≤ 2 samples per pixel. Work is bounded by
 * the width and the points inside the view, not by the map length.
 */
export function sampleLane(map,start,span,width){
 const m=validateTempoMap(map),end=start+span,px=Math.max(1,Math.min(8192,Math.round(width)));
 if(!(span>0)||!Number.isFinite(start)||!Number.isFinite(end))throw new RangeError('Invalid lane range.');
 const S=knotSeconds(m),bpm=m.points.map(p=>evaluateRhythmValue(p.bpm)),n=S.length,path=[],knots=[];
 const add=(t,v)=>{const last=path.at(-1);if(!last||last.t!==t||last.bpm!==v)path.push({t,bpm:v});};
 let i=-1;{let lo=0,hi=n;while(lo<hi){const mid=(lo+hi)>>1;if(S[mid]<=start)lo=mid+1;else hi=mid;}i=lo-1;}
 let t=start,budget=px*2;
 while(t<end){
  const segEnd=i+1<n?Math.min(S[i+1],end):end;
  const p=Math.max(0,i),held=i<0||i>=n-1||m.points[i].interpolation==='step'||bpm[i]===bpm[i+1];
  if(held){add(t,bpm[p]);add(segEnd,bpm[p]);}
  else{
   const steps=Math.max(2,Math.min(budget,Math.ceil((segEnd-t)/span*px*2)));budget=Math.max(2,budget-steps);
   for(let k=0;k<=steps;k++){
    const u=t+(segEnd-t)*k/steps;
    add(u,u>=S[i+1]?bpm[i+1]:k===0&&u===S[i]?bpm[i]:tempoAtBeat(m,secondsToBeat(m,u)));
   }
  }
  if(i+1<n&&S[i+1]<=end){i++;t=S[i];}else break;
 }
 // A point exactly at the right edge: include its right-continuous value.
 if(i>=0&&S[i]===end)add(end,bpm[i]);
 for(let k=0;k<n;k++)if(S[k]>=start&&S[k]<=end)knots.push(freeze({index:k,t:S[k],bpm:bpm[k],interpolation:m.points[k].interpolation}));
 const finalKnot=knots.at(-1);if(finalKnot?.t===end)add(end,finalKnot.bpm);
 let lo=Infinity,hi=-Infinity;for(const q of path){lo=Math.min(lo,q.bpm);hi=Math.max(hi,q.bpm);}
 return freeze({path:freeze(path),knots:freeze(knots),min:lo,max:hi});
}
/** Log-BPM axis auto-ranged to the visible values ±10 % (B07-D06). */
export function laneRange(...samples){
 let lo=Infinity,hi=-Infinity;
 for(const s of samples)if(s){lo=Math.min(lo,s.min);hi=Math.max(hi,s.max);}
 if(!Number.isFinite(lo))return freeze({min:60,max:180});
 return freeze({min:lo/1.1,max:hi*1.1});
}
export function bpmToY(bpm,range,top,height){return top+height*(1-Math.log(bpm/range.min)/Math.log(range.max/range.min));}
export function yToBpm(y,range,top,height){const f=1-(y-top)/height;return range.min*Math.exp(f*Math.log(range.max/range.min));}
/** Up to five round tick values inside the axis range. */
export function laneTicks(range){
 const nice=[1,2,5],out=[],span=Math.log10(range.max/range.min);
 let step=null;
 for(let e=-2;e<=6&&!step;e++)for(const b of nice){const s=b*10**e;if(Math.floor(range.max/s)-Math.ceil(range.min/s)+1<=4){step=s;break;}}
 if(!step||span<=0)return [];
 for(let v=Math.ceil(range.min/step)*step;v<=range.max;v+=step)out.push(Number(v.toPrecision(6)));
 return out;
}
