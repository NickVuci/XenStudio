// The tempo graph in the Rhythm bar (B07-D06): what to draw for a range of time, and between BPM and pixels.
// No DOM.
import {beatToSeconds,evaluateRhythmValue,secondsToBeat,tempoAtBeat,validateTempoMap} from 'xencore/rhythm';
const freeze=Object.freeze;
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
