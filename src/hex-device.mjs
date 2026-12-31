// A real HexBoard, on a USB cable. Its keys come in as MIDI notes, and its lights show the colours that they are sent. This
// is the firmware's "delegated control" (docs/delegated-control.md in shapingthesilence/HexBoard), carried over from the
// Temperament Lab, where it has been used with a real board. It knows nothing of tunings, sound or the page, so that it
// can become a library of its own.

export const BUTTONS=140;
const START=0xf0,END=0xf7,MAKER=0x7d,ENTER=1,EXIT=2,LIGHTS=3,KNOB=6,TURNS={1:'up',2:'down',3:'press',4:'release'};
const frame=(command,payload=[])=>[START,MAKER,command,...payload,END];
const byte=n=>{if(!Number.isInteger(n)||n<0||n>127)throw new RangeError('HexBoard: '+n+' does not fit in a MIDI message.');return n;};

// ---- The messages ---------------------------------------------------------------------------
/** Take over the keys and lights. The board shows the name on its screen. */
export function enterMessage(name){
 const bytes=[...new TextEncoder().encode(name)];
 if(bytes.length>20||bytes.some(b=>b<32||b>126))throw new RangeError('HexBoard: a name has at most 20 plain letters.');
 return frame(ENTER,bytes);
}
/** Give them back. */
export const exitMessage=()=>frame(EXIT);
/** Lights as `[key,{h,s,v}]`, each number from 0 to 127. */
export const lightsMessage=lights=>frame(LIGHTS,lights.flatMap(([key,{h,s,v}])=>{if(!Number.isInteger(key)||key<0||key>=BUTTONS)throw new RangeError('HexBoard: there is no key '+key+'.');return [key>>7,key&127,byte(h),byte(s),byte(v)];}));
/** A key that went down or up, as `{index,down}`, or null for any other message. */
export function readKey(data){
 const kind=data?.[0]&0xf0,index=(data?.[0]&15)*100+data?.[1];if(data?.length<3||kind!==0x90&&kind!==0x80||!(index<BUTTONS))return null;
 return {index,down:kind===0x90&&data[2]>0};
}
/** What was done with the knob: 'up', 'down', 'press' or 'release', or null for any other message. */
export const readKnob=data=>data?.length===5&&data[0]===START&&data[1]===MAKER&&data[2]===KNOB&&data[4]===END?TURNS[data[3]]??null:null;

// ---- Colours --------------------------------------------------------------------------------
// The firmware moves hues to where the eye expects them, then makes dark colours darker (gamma 2.6). A colour is sent the
// way that comes out right after both. It reads before the start of its hue table at 0, so hues here go from 1 to 126.
const HUES=[[0,0],[9,3640],[18,5861],[102,10922],[117,12743],[135,16384],[142,21845],[155,27306],[203,32768],[240,38229],[252,43690],[261,49152],[306,54613],[333,58254],[360,65535]];
const SHOWN=Array.from({length:126},(_,i)=>{
 const degrees=(i+1)*360/127,at=HUES.findIndex(([from])=>from>=degrees),[a,x]=HUES[at-1],[b,y]=HUES[at];return Math.trunc(x+(degrees-a)/(b-a)*(y-x))*360/65536;
});
/** Degrees and two fractions before the live MIDI protocol's hue and gamma correction. */
export function hsvOf(hex,level=1){
 const [r,g,b]=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)/255),high=Math.max(r,g,b),spread=high-Math.min(r,g,b);
 const hue=!spread?0:60*(high===r?((g-b)/spread+6)%6:high===g?(b-r)/spread+2:(r-g)/spread+4);
 return {hue,saturation:high?spread/high:0,value:Math.max(0,Math.min(1,level))*high};
}
/** A colour such as #ff8000 for a light, as bright as `level` from 0 to 1. */
export function lightOf(hex,level=1){
 const {hue,saturation,value}=hsvOf(hex,level),away=x=>{const d=Math.abs(x-hue);return Math.min(d,360-d);};
 return {h:saturation?SHOWN.reduce((best,x,i)=>away(x)<away(SHOWN[best])?i:best,0)+1:1,s:Math.round(saturation*127),v:Math.round(value**(1/2.6)*127)};
}
export const DARK=Object.freeze(lightOf('#000000'));

// ---- The connection ------------------------------------------------------------------------------
/**
 * `onKey(index,down,time)`, `onKnob(what)` and `onStatus(state,detail)` tell what happens. The states are 'connecting',
 * 'connected' with a `name`, 'error' with a `message`, and 'disconnected' with a `reason`: 'user', 'unplugged', 'knob' or
 * 'elsewhere'.
 *
 * A browser lets every page send to the board at once, and two of them would take turns with its lights and both play its
 * keys. So the page that connects last has it alone: it says so on `pages`, a BroadcastChannel, and any other lets go.
 *
 * The board forgets its colours when it is taken over, and needs a moment (`settle`, in milliseconds) before it takes new
 * ones. Lights go out a few at a time (`chunk`), a little apart (`pace`), since a long message can lose some. What is sent
 * while some are still on their way goes after them, or an old light would end up over a new one.
 */
export function createHexDevice({name='XenStudio',request=options=>globalThis.navigator.requestMIDIAccess(options),onKey=()=>{},onKnob=()=>{},onStatus=()=>{},pages=null,settle=300,pace=4,chunk=32}={}){
 let access=null,input=null,output=null,state='disconnected',sent=new Map(),pressed=null,clear=0;
 const say=(next,detail={})=>{state=next;onStatus(next,detail);};
 function forget(){if(input)input.onmidimessage=null;if(access)access.onstatechange=null;input=output=access=pressed=null;sent=new Map();clear=0;}
 function fail(message){forget();say('error',{message});return false;}
 function hear({data,timeStamp}){
  const key=readKey(data),what=key?null:readKnob(data);if(key)onKey(key.index,key.down,timeStamp);if(!what)return;
  onKnob(what);
  // Holding the knob for five seconds takes the board back. All that it says then is that the knob is let go.
  if(what==='press')pressed=timeStamp;else if(what==='release'){const held=pressed!==null&&timeStamp-pressed>4900;pressed=null;if(held){forget();say('disconnected',{reason:'knob'});}}
 }
 // Another page has it now. It gets no goodbye from this one, which would take it from that page as well.
 if(pages)pages.onmessage=({data})=>{if(data==='take'&&output){forget();say('disconnected',{reason:'elsewhere'});}};
 /** Ask for MIDI, find the port that calls itself a HexBoard, and take over its keys and lights. */
 async function connect(){
  if(state==='connected'||state==='connecting')return state==='connected';
  say('connecting');
  const why=error=>error?.message?' ('+error.message.replace(/\.$/,'')+')':'';
  try{access=await request({sysex:true});}
  catch(error){
   if(error?.name==='TypeError')return fail('This browser has no MIDI. Use Chrome or Edge on a computer.');
   if(['NotAllowedError','SecurityError'].includes(error?.name))return fail('The browser did not allow MIDI'+why(error)+'. Allow MIDI devices for this page, then connect again.');
   return fail('MIDI did not start'+why(error)+'. Restart the browser, then connect again.');
  }
  if(state!=='connecting')return false;
  const ports=[...access.inputs.values(),...access.outputs.values()],named=p=>/hexboard/i.test(p.name??'');
  input=[...access.inputs.values()].find(named)??null;output=[...access.outputs.values()].find(named)??null;
  if(!input||!output){const seen=[...new Set(ports.map(p=>p.name||p.id))];return fail('No HexBoard found. '+(seen.length?'These are there: '+seen.join(', ')+'. ':'')+'Plug it in with a USB cable, then connect again.');}
  const mine=new Set([input.id,output.id]),port=output;
  input.onmidimessage=hear;access.onstatechange=e=>{if(e.port?.state==='disconnected'&&mine.has(e.port.id)){forget();say('disconnected',{reason:'unplugged'});}};
  try{
   await Promise.all([input.open?.(),port.open?.()]);if(state!=='connecting'||output!==port)return false;
   pages?.postMessage('take');port.send(enterMessage(name));
  }catch(error){return fail('The HexBoard did not open'+why(error)+'. Another program may be using it. Close that, then connect again.');}
  if(settle)await new Promise(done=>setTimeout(done,settle));
  if(state!=='connecting'||output!==port)return false;
  say('connected',{name:input.name});return true;
 }
 /** Send the lights that have changed, or all of them with `force`, which mends any that went missing. `lights` maps keys to colours. */
 function show(lights,{force=false}={}){
  if(state!=='connected')return 0;const changed=[...lights].filter(([key,{h,s,v}])=>{const now=h+','+s+','+v;if(!force&&sent.get(key)===now)return false;sent.set(key,now);return true;}),now=performance.now();let at=Math.max(now,clear);
  try{for(let i=0;i<changed.length;i+=chunk){output.send(lightsMessage(changed.slice(i,i+chunk)),...(at>now?[at]:[]));at+=pace;}if(changed.length)clear=at;}catch{sent=new Map();}
  return changed.length;
 }
 /** Turn its lights off and give the board back. */
 function disconnect(){
  if(output)try{for(let i=0;i<BUTTONS;i+=chunk)output.send(lightsMessage(Array.from({length:Math.min(chunk,BUTTONS-i)},(_,k)=>[i+k,DARK])));output.send(exitMessage());}catch{}   // it may be gone already
  forget();if(state!=='disconnected')say('disconnected',{reason:'user'});
 }
 return Object.freeze({connect,disconnect,show,get state(){return state;},get connected(){return state==='connected';}});
}
