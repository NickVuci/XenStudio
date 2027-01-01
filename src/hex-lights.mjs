// What the lights of a real HexBoard show: the picture on the screen, in light. The first notes of a tuning's chain are
// white and the later ones dimmer, and the tonic is gold. Any other colour is a note: that of the track it is on, or red for
// chosen ones. The notes to play now are bright, and the others on the screen dimmer. A note changes the light of its own key and
// of no other, so the board stays as it is while notes come and go.
import {BUTTONS,DARK,lightOf} from './hex-device.mjs';

// The levels are for eyes and for the firmware's own dimming: at its usual setting anything under .03 is dark.
const WHITE='#ffffff',TONIC='#ffc400',CHOSEN='#ff1020',LEVELS=[.55,.2,.08,.04],PART=.22;
/** Resting colours are also the ones stored in exports. */
export const keyColour=k=>(k.root??!k.degree)?[TONIC,LEVELS[0]]:[WHITE,LEVELS[k.layer]];
/** By the number of a track's colour in the palette. 0 is for a track alone. */
const TRACKS=['#1e4bff','#1e4bff','#00d264','#ff8c00','#b032ff','#ff1eb4','#d2ff00'];

/**
 * `keys` are those of the board, `outside` the names of steps that are not in the scale. `marks` are as on the screen:
 * `{kind,voice,key}` with the key to use, the most important first. `held` are the keys that are down, and `wrong` those of
 * them that should not be. Returns a map from every button to its light.
 */
export function hexLights({keys,outside=new Set()},marks=[],{held=new Set(),wrong=new Set(),brightness=1}={}){
 const lights=new Map(Array.from({length:BUTTONS},(_,i)=>[i,DARK])),light=(hex,level)=>lightOf(hex,level*brightness),cache=new Map();
 const base=(hex,level)=>{const id=hex+level;if(!cache.has(id))cache.set(id,light(hex,level));return cache.get(id);};
 for(const k of keys)if(!outside.has(k.memberId))lights.set(k.index,base(...keyColour(k)));
 for(const {kind,voice,key} of [...marks].reverse()){
  const [hex,level]=kind==='aim'?[WHITE,.75]:kind==='down'||kind==='wrong'?[WHITE,1]:[kind==='chosen'||kind==='chord'?CHOSEN:TRACKS[voice]??TRACKS[0],kind==='part'?PART:1];
  lights.set(key,light(hex,level));
 }
 for(const index of held)if(keys.some(k=>k.index===index))lights.set(index,light(wrong.has(index)?CHOSEN:WHITE,1));
 return lights;
}
