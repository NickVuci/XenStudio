// Plain-text editing adapter; canonical tempo maps remain owned by Xen Rhythm.
import {createTempoMap,validateTempoMap,beatToSeconds,evaluateRhythmValue} from '../../packages/xen-rhythm/index.mjs';
export function formatTempoEditor(input){
 const map=validateTempoMap(input);
 return Object.freeze({startSeconds:map.startSeconds,points:map.points.map(p=>p.beat+' '+p.bpm+' '+p.interpolation).join('\n')});
}
export function parseTempoEditor(startSeconds,points){
 if(typeof startSeconds!=='string'||typeof points!=='string'||points.length>262144||startSeconds.length>4096)throw new RangeError('Invalid tempo editor text.');
 const rows=points.trim().split(/\r?\n/).filter(l=>l.trim());
 if(!rows.length||rows.length>4096)throw new RangeError('Enter 1–4096 tempo points.');
 const map=createTempoMap({startSeconds:startSeconds.trim(),points:rows.map((line,i)=>{
  const parts=line.trim().split(/\s+/);
  if(parts.length!==3)throw new RangeError('Tempo row '+(i+1)+' requires beat, BPM and interpolation.');
  const [beat,bpm,interpolation]=parts;return {beat,bpm,interpolation};
 })});
 // Require a numerically usable map at the workstation boundary, even in
 // an empty project. Exact backend APIs may accept a broader domain.
 beatToSeconds(map,evaluateRhythmValue(map.points[0].beat));
 return map;
}
