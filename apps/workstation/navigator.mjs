import {MIN_TIME_SPAN,MIN_PITCH_RANGE} from './viewport.mjs';
import {MIN_PITCH,MAX_PITCH} from './pitch-range.mjs';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
// No hidden padding. Retain the existing timeline extent across view changes.
// Explicit fitting may reset the retained extent; a drag freezes its domain.
export function navigatorDomain(view,duration,axis,position=0,retainedEnd=0){
 if(axis==='pitch')return {min:MIN_PITCH,max:MAX_PITCH,minSpan:MIN_PITCH_RANGE};
 return {min:0,max:Math.max(8,duration,view.start+view.span,position,retainedEnd),minSpan:MIN_TIME_SPAN};
}
export function navigatorInterval(view,axis){
 return axis==='pitch'?{low:view.low,high:view.low+view.range}:{low:view.start,high:view.start+view.span};
}
export function dragInterval(interval,domain,part,delta){
 const {min,max,minSpan}=domain,{low,high}=interval;
 if(!Number.isFinite(delta)||!['body','low','high'].includes(part))throw new RangeError('Invalid navigator drag');
 if(part==='body'){
  const shift=clamp(delta,min-low,max-high);
  return {low:low+shift,high:high+shift};
 }
 if(part==='low')return {low:clamp(low+delta,min,high-minSpan),high};
 return {low,high:clamp(high+delta,low+minSpan,max)};
}
export function intervalView(view,axis,interval){
 const {low,high}=interval;
 return axis==='pitch'?{...view,low,range:high-low}:{...view,start:low,span:high-low};
}
export function intervalFractions(interval,domain){
 const span=domain.max-domain.min;
 return {low:clamp((interval.low-domain.min)/span,0,1),high:clamp((interval.high-domain.min)/span,0,1)};
}
