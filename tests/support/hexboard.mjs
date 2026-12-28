// A HexBoard for tests. It takes and sends what a real one does in delegated control, and turns the colours that it is sent
// into light like DelegatedControl.cpp, LedRender.cpp and Adafruit's NeoPixel library do. The colours come from the
// Temperament Lab's tests (hexboard-firmware-reference.mjs in NickVuci/TemperamentExplorer), and use none of the app's code.

/**
 * Plug one in beside another MIDI device. In a page, `page.addInitScript(plugIn)` does it, and `hexBoard` is the board there.
 * `request` is the browser's requestMIDIAccess. `trouble` can be 'refused', 'broken', 'missing' or 'busy'.
 */
export function plugIn(){
 const out={h:0,s:0,v:0},board={host:null,lights:Array.from({length:140},()=>({...out})),messages:[],trouble:null};
 const port=(id,name,more)=>({id,name,state:'connected',onmidimessage:null,async open(){if(board.trouble==='busy')throw Object.assign(new Error('The port is in use.'),{name:'InvalidAccessError'});},...more}),wrong=text=>{throw new Error('HexBoard firmware: '+text);};
 const input=port('in','HexBoard'),output=port('out','HexBoard',{send(message,at){
  const bytes=[...message],[start,maker,command]=bytes,body=bytes.slice(3,-1);board.messages.push({bytes,at});
  if(start!==0xf0||maker!==0x7d||bytes.at(-1)!==0xf7||bytes.slice(1,-1).some(b=>!Number.isInteger(b)||b<0||b>127))wrong('not a message: '+bytes);
  if(command===1){if(body.length>20)wrong('the name is too long');board.host=String.fromCharCode(...body);for(const light of board.lights)Object.assign(light,out);}
  else if(command===2){board.host=null;for(const light of board.lights)Object.assign(light,out);}
  else if(command===3){
   if(!board.host)wrong('lights before it was taken over');if(body.length%5||!body.length)wrong('half a light');
   for(let i=0;i<body.length;i+=5){const light=board.lights[body[i]*128+body[i+1]]??wrong('no such light');Object.assign(light,{h:body[i+2],s:body[i+3],v:body[i+4]});}
  }else wrong('command '+command);
 }});
 const other=port('piano','Some Keyboard',{send(){wrong('a message for another device');}});
 const access=board.access={inputs:new Map([[other.id,other],[input.id,input]]),outputs:new Map([[other.id,other],[output.id,output]]),onstatechange:null};
 const say=(bytes,timeStamp=performance.now())=>input.onmidimessage?.({data:Uint8Array.from(bytes),timeStamp});
 board.key=(index,down=true)=>say([(down?0x90:0x80)+Math.floor(index/100),index%100,down?127:0]);
 board.knob=what=>say([0xf0,0x7d,6,['','up','down','press','release'].indexOf(what),0xf7]);
 board.hear=say;
 board.unplug=()=>{input.state=output.state='disconnected';access.onstatechange?.({port:input});access.onstatechange?.({port:output});};
 board.request=async options=>{
  if(!options?.sysex)wrong('without SysEx there are no lights');
  if(board.trouble==='refused')throw Object.assign(new Error('Permission denied'),{name:'NotAllowedError'});
  if(board.trouble==='broken')throw Object.assign(new Error('Platform dependent initialization failed.'),{name:'InvalidStateError'});
  return board.trouble==='missing'?{...access,inputs:new Map([[other.id,other]]),outputs:new Map([[other.id,other]])}:access;
 };
 if(typeof document!=='undefined'){Object.defineProperty(navigator,'requestMIDIAccess',{configurable:true,value:board.request});window.hexBoard=board;}
 return board;
}

// The library's rounded gamma-2.6 table, and where the firmware moves hues to.
const GAMMA=Array.from({length:256},(_,i)=>Math.floor((i/255)**2.6*255+.5));
const HUES=[[0,0],[9,3640],[18,5861],[102,10922],[117,12743],[135,16384],[142,21845],[155,27306],[203,32768],[240,38229],[252,43690],[261,49152],[306,54613],[333,58254],[360,65535]];
/** What a light sends out, as red, green and blue from 0 to 255. `dimmer` is the board's own setting. */
export function shownBy({h,s,v},dimmer=255){
 const degrees=Math.fround(Math.fround(h*360)/127),at=Math.max(1,HUES.findIndex(([angle])=>angle>=degrees)),[a,x]=HUES[at-1],[b,y]=HUES[at],part=Math.fround((degrees-a)/(b-a));
 const hue=Math.floor((Math.trunc(Math.fround(x*Math.fround(1-part)+y*part))*1530+32768)/65536);
 const full=hue<255?[255,hue,0]:hue<510?[510-hue,255,0]:hue<765?[0,255,hue-510]:hue<1020?[0,1020-hue,255]:hue<1275?[hue-1020,0,255]:[255,0,1530-hue];
 const whole=byte=>2*byte+(byte>63?1:0),saturation=whole(s),value=Math.floor(whole(v)*dimmer/255);
 return full.map(c=>GAMMA[Math.floor((Math.floor(c*(saturation+1)/256)+255-saturation)*(value+1)/256)]);
}
