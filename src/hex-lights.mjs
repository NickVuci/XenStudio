// What the lights of a real HexBoard show: the picture on the screen, in light. The first notes of a tuning's chain are
// white and the later ones dimmer, and the tonic is gold. Any other colour is a note: that of the track it is on, or red for
// chosen ones. The notes to play now are bright, and the others on the screen dimmer. Among notes, the rest steps back.
import {BUTTONS,DARK,lightOf} from './hex-device.mjs';

// The levels are for eyes and for the firmware's own dimming: at its usual setting anything under .03 is dark.
const WHITE='#ffffff',TONIC='#ffc400',CHOSEN='#ff1020',LEVELS=[.55,.2,.08,.04],BACK=.3,PART=.22,ALSO=.07;
/** By the number of a track's colour in the palette. 0 is for a track alone. */
const TRACKS=['#1e4bff','#1e4bff','#00d264','#ff8c00','#b032ff','#ff1eb4','#d2ff00'];

/**
 * `keys` are those of the board, `outside` the names of steps that are not in the scale. `marks` are as on the screen:
 * `{kind,voice,key,keys}` with the key to use and all that play the pitch, the most important first. `held` are the keys that
 * are down. `playing` keeps the rest of the board back when there are no notes as well. Returns a map from every button to its
 * light.
 */
export function hexLights({keys,outside=new Set()},marks=[],{held=new Set(),playing=false,brightness=1}={}){
 const lights=new Map(Array.from({length:BUTTONS},(_,i)=>[i,DARK])),light=(hex,level)=>lightOf(hex,level*brightness),back=playing||marks.some(m=>['now','part','chosen','chord'].includes(m.kind))?BACK:1,cache=new Map();
 const base=(hex,level)=>{const id=hex+level;if(!cache.has(id))cache.set(id,light(hex,level));return cache.get(id);};
 for(const k of keys)if(!outside.has(k.memberId))lights.set(k.index,k.degree?base(WHITE,LEVELS[k.layer]*back):base(TONIC,LEVELS[0]*back));
 for(const {kind,voice,key,keys:all} of [...marks].reverse()){
  const [hex,level]=kind==='aim'?[WHITE,.75]:kind==='down'?[WHITE,1]:[kind==='chosen'||kind==='chord'?CHOSEN:TRACKS[voice]??TRACKS[0],kind==='part'?PART:1];
  // Other keys with the pitch show faintly for a note to play now, and not at all for the others.
  if(kind!=='part')for(const index of all)lights.set(index,light(hex,level*ALSO));lights.set(key,light(hex,level));
 }
 for(const index of held)if(keys.some(k=>k.index===index))lights.set(index,light(WHITE,1));
 return lights;
}
