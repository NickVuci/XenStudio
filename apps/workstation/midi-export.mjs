// MIDI export (B.08.1). Pure: reads a validated pitch document and returns the
// bytes of the files to download plus a report of what MIDI cannot carry.
// Nothing here changes the document or its persistence format.
//
// Modes (B08-D01):
//  - 'mpe'    one track per instrument; each note on its own member channel of
//             an MPE lower zone with per-note pitch bend (exact pitch, glides).
//  - 'split'  one ordinary track per voice, each with its own channel and pitch
//             bend, so any VST works with one instance per track.
//  - 'tuning' plain notes on keys of the tuning panel's tuning, plus .scl, .kbm
//             and .tun files for Scala/MTS-ESP-aware synths (a .zip).
import * as music from '../../packages/xen-music/index.mjs';
import {beatToSeconds,secondsToBeat} from '../../packages/xen-rhythm/index.mjs';
import {readMain} from './rhythm-rail-model.mjs';
import {instrumentFor} from './sound-document.mjs';
import {readRail,centsOf,ratioText} from './tuning-rail-model.mjs';
const freeze=Object.freeze;

export const MIDI_MODES=freeze(['mpe','split','tuning']);
export const BEND_RANGES=freeze([2,12,24,48,96]);
export const DEFAULT_BEND=freeze({mpe:48,split:2});
export const PPQ=960;
export const MIDI_LIMITS=freeze({splitVoices:128,rampStepsPerBeat:32,maxTempoEvents:65536,bendSecondsStep:.01});
const A4_CENTS=1200*Math.log2(440);
const MIDI0_HZ=440*2**(-69/12);
const METRE_SIGNATURES=freeze({'2/4':[2,4],'3/4':[3,4],'4/4':[4,4],'5/4':[5,4],'6/8':[6,8],'7/8':[7,8]});

/** Fractional MIDI note number of an absolute pitch in cents above 1 Hz. */
export function midiFloat(cents){return 69+(cents-A4_CENTS)/100;}
/** 14-bit pitch-bend value for an offset in semitones under a ± range. */
export function bendValue(semitones,range){return Math.max(0,Math.min(16383,8192+Math.round(semitones/range*8192)));}
const num=t=>{const [n,d='1']=String(t).split('/');return Number(n)/Number(d);};

// ---- Time: tempo map → MIDI tempo events and seconds → ticks ----------------
// Beat 0 of the tempo map is tick 0, so bar lines line up in the DAW. Ramps are
// written as constant-tempo steps whose tempo is the exact average over the
// step, so every step boundary lands at its exact clock time.
export function midiTimeline(tempoMap){
 if(!tempoMap){
  const usPerQuarter=500000;
  return freeze({tempos:freeze([freeze({tick:0,usPerQuarter})]),ticks:s=>Math.round(s*2*PPQ),beatOrigin:0,stepped:false});
 }
 const points=tempoMap.points.map(p=>({beat:num(p.beat),bpm:num(p.bpm),interpolation:p.interpolation}));
 // Tick 0 is beat 0, unless clock time 0 falls before beat 0 (start seconds > 0).
 const origin=Math.min(0,secondsToBeat(tempoMap,0));
 const tempos=[],us=bpm=>Math.max(1,Math.min(16777215,Math.round(6e7/bpm)));
 const push=(beat,usPerQuarter)=>{const tick=Math.round((beat-origin)*PPQ);if(tempos.length&&tempos.at(-1).tick===tick)tempos.pop();
  if(!tempos.length||tempos.at(-1).usPerQuarter!==usPerQuarter)tempos.push(freeze({tick,usPerQuarter}));};
 push(origin,us(points[0].bpm));
 let stepped=false;
 for(let i=0;i<points.length;i++){
  const a=points[i],b=points[i+1];
  if(!b||a.interpolation==='step'){push(a.beat,us(a.bpm));continue;}
  stepped=true;
  const n=Math.max(1,Math.ceil((b.beat-a.beat)*MIDI_LIMITS.rampStepsPerBeat));
  for(let k=0;k<n;k++){
   const b0=a.beat+(b.beat-a.beat)*k/n,b1=a.beat+(b.beat-a.beat)*(k+1)/n;
   const seconds=beatToSeconds(tempoMap,b1)-beatToSeconds(tempoMap,b0);
   push(b0,Math.max(1,Math.min(16777215,Math.round(1e6*seconds/(b1-b0)))));
   if(tempos.length>MIDI_LIMITS.maxTempoEvents)throw new RangeError('The tempo map needs too many MIDI tempo events.');
  }
 }
 return freeze({tempos:freeze(tempos),ticks:s=>Math.round((secondsToBeat(tempoMap,s)-origin)*PPQ),beatOrigin:origin,stepped});
}

/** Time signature for the rhythm bar's metre preset on grid `main`, or null. */
export function timeSignature(rhythm){
 const read=rhythm?readMain(rhythm):null;
 return read&&!read.custom?METRE_SIGNATURES[read.metre]??null:null;
}

// ---- Notes ------------------------------------------------------------------
function collectNotes(doc,timeline){
 const realized=music.realizePitchContourProject(doc.project);
 const max=Math.max(1e-9,...realized.events.map(e=>e.amplitude));
 return realized.events.map(e=>{
  const startTick=Math.max(0,timeline.ticks(e.start));
  const endTick=Math.max(startTick+1,timeline.ticks(e.start+e.duration));
  const knots=e.pitchCurve.map(k=>({t:k.offsetSeconds,midi:midiFloat(k.pitch),cents:k.pitch}));
  const inst=instrumentFor(doc.sound,e.id);
  return {id:e.id,start:e.start,duration:e.duration,startTick,endTick,knots,
   velocity:Math.max(1,Math.min(127,Math.round(1+126*Math.sqrt(e.amplitude/max)))),
   group:inst?inst.instanceId:'',groupName:inst?(inst.name??inst.instanceId):'Notes',
   expression:!!doc.sound?.events?.[e.id]?.expression};
 }).sort((a,b)=>a.startTick-b.startTick||a.endTick-b.endTick||(a.id<b.id?-1:1));
}
function groups(notes){
 const map=new Map();for(const n of notes){if(!map.has(n.group))map.set(n.group,{name:n.groupName,notes:[]});map.get(n.group).notes.push(n);}
 return [...map.values()];
}
// Key and bends for a note: the key is centred on the curve so the bend range
// is used symmetrically. Returns bends as [tick,value] pairs from onset.
function bendPlan(note,range,timeline,report){
 const lo=Math.min(...note.knots.map(k=>k.midi)),hi=Math.max(...note.knots.map(k=>k.midi));
 let key=Math.round((lo+hi)/2);
 if(key<0||key>127){key=Math.max(0,Math.min(127,key));report.outOfRange++;}
 if(hi-key>range+1e-9||key-lo>range+1e-9){report.bendClamped++;report.bendNeeded=Math.max(report.bendNeeded,Math.ceil(Math.max(hi-key,key-lo)));}
 const bends=[];
 const add=(seconds,midi)=>{
  const tick=Math.min(note.endTick,Math.max(note.startTick,timeline.ticks(note.start+seconds))),value=bendValue(midi-key,range);
  if(bends.length&&bends.at(-1)[0]===tick)bends.pop();
  if(!bends.length||bends.at(-1)[1]!==value)bends.push([tick,value]);
 };
 const k=note.knots;add(0,k[0].midi);
 for(let i=0;i+1<k.length;i++){
  const a=k[i],b=k[i+1],span=b.t-a.t;
  if(a.midi!==b.midi){const n=Math.max(1,Math.ceil(span/MIDI_LIMITS.bendSecondsStep));for(let j=1;j<=n;j++)add(a.t+span*j/n,a.midi+(b.midi-a.midi)*j/n);}
  else add(b.t,b.midi);
 }
 if(k.length>1&&k.some(x=>x.midi!==k[0].midi))report.glides++;
 return {key,bends};
}
// Voice allocation: reuse the voice that has been silent longest, so a release
// tail is the least likely to hear the next note's bend.
function allocate(notes,limit){
 const voices=[],out=[];let stolen=0;
 for(const n of notes){
  let best=-1;
  for(let v=0;v<voices.length;v++)if(voices[v].end<=n.startTick&&(best<0||voices[v].end<voices[best].end))best=v;
  if(best<0&&voices.length<limit){voices.push({end:0,last:null});best=voices.length-1;}
  if(best<0){ // steal the voice that started earliest
   best=0;for(let v=1;v<voices.length;v++)if(voices[v].last.startTick<voices[best].last.startTick)best=v;
   const victim=voices[best].last;victim.endTick=Math.max(victim.startTick+1,n.startTick);stolen++;
  }
  voices[best].end=n.endTick;voices[best].last=n;out.push({note:n,voice:best});
 }
 return {assigned:out,voices:voices.length,stolen};
}

// ---- Standard MIDI File writer -----------------------------------------------
const PRIORITY={off:0,meta:1,cc:2,bend:3,on:4};
function vlq(n){const bytes=[n&127];while((n>>=7)>0)bytes.unshift((n&127)|128);return bytes;}
const text=s=>[...new TextEncoder().encode(s)];
class Track{
 constructor(name){this.events=[];this.seq=0;if(name)this.meta(0,3,text(name));}
 add(tick,kind,bytes){this.events.push({tick,kind,bytes,seq:this.seq++});}
 meta(tick,type,data){this.add(tick,'meta',[255,type,...vlq(data.length),...data]);}
 cc(tick,ch,c,v){this.add(tick,'cc',[176|ch,c,v]);}
 rpn(tick,ch,msb,lsb,value,fine=0){this.cc(tick,ch,101,msb);this.cc(tick,ch,100,lsb);this.cc(tick,ch,6,value);this.cc(tick,ch,38,fine);this.cc(tick,ch,101,127);this.cc(tick,ch,100,127);}
 bend(tick,ch,v){this.add(tick,'bend',[224|ch,v&127,v>>7]);}
 on(tick,ch,key,vel){this.add(tick,'on',[144|ch,key,vel]);}
 off(tick,ch,key){this.add(tick,'off',[128|ch,key,64]);}
 bytes(){
  const ev=[...this.events].sort((a,b)=>a.tick-b.tick||PRIORITY[a.kind]-PRIORITY[b.kind]||a.seq-b.seq);
  const out=[];let last=0;
  for(const e of ev){out.push(...vlq(e.tick-last),...e.bytes);last=e.tick;}
  out.push(0,255,47,0);
  return [77,84,114,107,...u32(out.length),...out];
 }
}
const u32=n=>[(n>>>24)&255,(n>>>16)&255,(n>>>8)&255,n&255];
const u16=n=>[(n>>8)&255,n&255];
function smf(tracks){
 const chunks=tracks.map(t=>t.bytes());
 return Uint8Array.from([77,84,104,100,0,0,0,6,...u16(1),...u16(tracks.length),...u16(PPQ),...chunks.flat()]);
}
function conductor(timeline,signature,title){
 const t=new Track(title);
 if(signature){const [n,d]=signature;t.meta(0,88,[n,Math.log2(d),24,8]);}
 for(const x of timeline.tempos)t.meta(x.tick,81,[(x.usPerQuarter>>16)&255,(x.usPerQuarter>>8)&255,x.usPerQuarter&255]);
 return t;
}

// ---- Tuning files --------------------------------------------------------------
/** Sorted degrees of the tuning panel's tuning, in cents above its root. */
export function railTuning(context){
 const r=readRail(context);
 if(!r.tuningRef||!r.root)return null;
 const period=r.tuningRef.period?centsOf(r.tuningRef.period):null;
 if(!(period>0))return null;
 const degrees=[...new Set(r.tuningRef.members.map(x=>{const c=centsOf(x.interval);return ((c%period)+period)%period;}))]
  .map(c=>Math.abs(c-period)<1e-9?0:c).sort((a,b)=>a-b);
 const unique=degrees.filter((c,i)=>i===0||c-degrees[i-1]>1e-9);
 return freeze({rootHz:r.root.hz,period,periodText:ratioText(r.tuningRef.period),degrees:freeze(unique),label:r.tuning?.label??'Tuning'});
}
const fmt=c=>c.toFixed(6);
export function sclText(tuning,name){
 const lines=['! '+name+'.scl','!',tuning.label+' (exported from Xen Workstation)',' '+tuning.degrees.length,'!'];
 for(const c of tuning.degrees.slice(1))lines.push(' '+fmt(c));
 lines.push(' '+(tuning.periodText&&/^\d+\/\d+$/.test(tuning.periodText)?tuning.periodText:fmt(tuning.period)));
 return lines.join('\n')+'\n';
}
export function kbmText(tuning,refKey){
 const n=tuning.degrees.length;
 return ['! Keyboard mapping exported from Xen Workstation','! Map size',String(n),'! First and last MIDI note','0','127',
  '! Middle note (degree 0)',String(refKey),'! Reference note and frequency',String(refKey),tuning.rootHz.toFixed(6),
  '! Formal octave degree',String(n),'! Mapping',...Array.from({length:n},(_,i)=>String(i))].join('\n')+'\n';
}
export function keyCents(tuning,refKey,key){ // cents above the root
 const n=tuning.degrees.length,o=Math.floor((key-refKey)/n),d=key-refKey-o*n;
 return o*tuning.period+tuning.degrees[d];
}
export function tunText(tuning,refKey,name){
 const base=1200*Math.log2(tuning.rootHz/MIDI0_HZ);
 const lines=['; AnaMark tuning file exported from Xen Workstation: '+name,'[Tuning]'];
 const exact=['[Exact Tuning]','basefreq = '+MIDI0_HZ.toFixed(10)];
 for(let k=0;k<128;k++){const c=base+keyCents(tuning,refKey,k);lines.push('note '+k+' = '+Math.round(c));exact.push('note '+k+' = '+c.toFixed(6));}
 return [...lines,'',...exact].join('\n')+'\n';
}
// Map each note's first pitch to a key of the tuning; refKey keeps used keys in 0–127.
function tuningKeys(notes,tuning,report){
 const n=tuning.degrees.length,rootCents=1200*Math.log2(tuning.rootHz);
 const position=cents=>{
  const rel=cents-rootCents,o=Math.floor(rel/tuning.period+1e-12),within=rel-o*tuning.period;
  let best=0,err=Infinity;
  for(let d=0;d<=n;d++){const c=d===n?tuning.period:tuning.degrees[d],e=Math.abs(within-c);if(e<err){err=e;best=d;}}
  return {offset:o*n+best,error:err};
 };
 const placed=notes.map(note=>{const p=position(note.knots[0].cents);
  if(p.error>.01){report.approximated++;report.maxError=Math.max(report.maxError,p.error);}
  if(note.knots.some(k=>Math.abs(k.cents-note.knots[0].cents)>1e-6))report.glides++;
  return {note,offset:p.offset};});
 const lo=Math.min(...placed.map(p=>p.offset)),hi=Math.max(...placed.map(p=>p.offset));
 let refKey=60;
 if(placed.length){
  const shift=k=>Math.ceil(k/n)*n;
  if(refKey+lo<0)refKey+=shift(-(refKey+lo));
  if(refKey+hi>127)refKey-=shift(refKey+hi-127);
  report.outOfRange+=placed.filter(p=>refKey+p.offset<0||refKey+p.offset>127).length;
 }
 return {refKey,placed:placed.map(p=>({note:p.note,key:Math.max(0,Math.min(127,refKey+p.offset))}))};
}

// ---- Zip (store only) --------------------------------------------------------
const CRC=(()=>{const t=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;t[n]=c>>>0;}return t;})();
function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=CRC[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const le16=n=>[n&255,(n>>8)&255],le32=n=>[n&255,(n>>>8)&255,(n>>>16)&255,(n>>>24)&255];
export function zipStore(files){
 const local=[],central=[];let offset=0;
 for(const f of files){
  const name=new TextEncoder().encode(f.name),data=f.bytes,crc=crc32(data);
  const head=[...le32(0x04034b50),...le16(20),...le16(0x0800),...le16(0),...le16(0),...le16(0x21),...le32(crc),...le32(data.length),...le32(data.length),...le16(name.length),...le16(0)];
  local.push(Uint8Array.from([...head,...name]),data);
  central.push(Uint8Array.from([...le32(0x02014b50),...le16(20),...le16(20),...le16(0x0800),...le16(0),...le16(0),...le16(0x21),...le32(crc),...le32(data.length),...le32(data.length),...le16(name.length),...le16(0),...le16(0),...le16(0),...le16(0),...le32(0),...le32(offset),...name]));
  offset+=head.length+name.length+data.length;
 }
 const size=central.reduce((s,c)=>s+c.length,0);
 const end=Uint8Array.from([...le32(0x06054b50),...le16(0),...le16(0),...le16(files.length),...le16(files.length),...le32(size),...le32(offset),...le16(0)]);
 const out=new Uint8Array(offset+size+end.length);let p=0;
 for(const part of [...local,...central,end]){out.set(part,p);p+=part.length;}
 return out;
}

// ---- Entry point ----------------------------------------------------------------
/** Whether a mode can run on this document, and if not, why. */
export function midiAvailability(doc){
 const notes=doc?.project.events.length??0;
 const tuning=doc?railTuning(doc.project.context):null;
 return freeze({
  mpe:notes?null:'The project has no notes.',
  split:notes?null:'The project has no notes.',
  tuning:!notes?'The project has no notes.':!tuning?'Choose a tuning in the tuning panel first.':null
 });
}

/**
 * Export a validated pitch document. options: {mode, bendRange, name}.
 * Returns {files:[{name,type,bytes}], download:{name,type,bytes}, report}.
 */
export function exportMidi(doc,{mode='mpe',bendRange,name='xen-workstation'}={}){
 if(!MIDI_MODES.includes(mode))throw new RangeError('Unknown MIDI export mode.');
 const why=midiAvailability(doc)[mode];if(why)throw new RangeError(why);
 const range=bendRange??DEFAULT_BEND[mode]??2;
 if(mode!=='tuning'&&!BEND_RANGES.includes(range))throw new RangeError('Unsupported pitch-bend range.');
 const timeline=midiTimeline(doc.project.tempoMap),signature=timeSignature(doc.rhythm);
 const notes=collectNotes(doc,timeline);
 const report={mode,notes:notes.length,tracks:0,bendRange:mode==='tuning'?null:range,glides:0,bendClamped:0,bendNeeded:0,outOfRange:0,
  stolen:0,voices:0,mpeOverflow:0,approximated:0,maxError:0,overlapsTrimmed:0,expression:notes.filter(n=>n.expression).length,
  steppedTempo:timeline.stepped,signature:signature?signature.join('/'):null,refKey:null};
 const tracks=[conductor(timeline,signature,name)];
 const parts=groups(notes);
 if(mode==='mpe'){
  // More than 15 simultaneous notes spill onto further MPE tracks (one more
  // synth instance each) instead of cutting notes short.
  for(const part of parts){
   const {assigned,voices}=allocate(part.notes,MIDI_LIMITS.splitVoices),count=Math.ceil(voices/15);
   report.mpeOverflow+=count-1;
   const ts=Array.from({length:count},(_,i)=>{
    const t=new Track(part.name+' (MPE'+(count>1?' '+(i+1):'')+')');
    t.rpn(0,0,0,6,15);                                   // MCM: lower zone, 15 member channels
    for(let ch=1;ch<=15;ch++)t.rpn(0,ch,0,0,range);       // per-note pitch-bend range
    return t;
   });
   for(const {note,voice} of assigned){
    const t=ts[Math.floor(voice/15)],ch=voice%15+1,{key,bends}=bendPlan(note,range,timeline,report);
    for(const [tick,v] of bends)t.bend(tick,ch,v);
    t.on(note.startTick,ch,key,note.velocity);t.off(note.endTick,ch,key);
   }
   tracks.push(...ts);
  }
 }else if(mode==='split'){
  for(const part of parts){
   const {assigned,voices}=allocate(part.notes,MIDI_LIMITS.splitVoices);report.voices+=voices;
   const ts=Array.from({length:voices},(_,v)=>{const t=new Track(part.name+(voices>1?' · voice '+(v+1):''));t.rpn(0,v%16,0,0,range);return t;});
   for(const {note,voice} of assigned){
    const ch=voice%16,t=ts[voice],{key,bends}=bendPlan(note,range,timeline,report);
    for(const [tick,v] of bends)t.bend(tick,ch,v);
    t.on(note.startTick,ch,key,note.velocity);t.off(note.endTick,ch,key);
   }
   tracks.push(...ts);
  }
 }else{
  const tuning=railTuning(doc.project.context);
  const {refKey,placed}=tuningKeys(notes,tuning,report);report.refKey=refKey;
  const byGroup=new Map(parts.map(p=>[p,[]]));
  for(const p of placed)byGroup.get(parts.find(x=>x.notes.includes(p.note))).push(p);
  for(const [part,list] of byGroup){
   const t=new Track(part.name);
   // A key that sounds again before its previous note ends would be cut short by
   // the earlier note-off; end the earlier note where the next one starts.
   const lastByKey=new Map();
   for(const p of list){
    const prev=lastByKey.get(p.key);
    if(prev&&prev.endTick>p.note.startTick){prev.endTick=Math.max(prev.startTick+1,p.note.startTick);report.overlapsTrimmed++;}
    lastByKey.set(p.key,p.note);
   }
   for(const p of list){t.on(p.note.startTick,0,p.key,p.note.velocity);t.off(p.note.endTick,0,p.key);}
   tracks.push(t);
  }
 }
 report.tracks=tracks.length-1;
 const mid=smf(tracks);
 if(mode!=='tuning'){
  const file=freeze({name:name+'-'+mode+'.mid',type:'audio/midi',bytes:mid});
  return freeze({files:freeze([file]),download:file,report:freeze(report)});
 }
 const tuning=railTuning(doc.project.context),enc=s=>new TextEncoder().encode(s);
 const files=[
  {name:name+'.mid',type:'audio/midi',bytes:mid},
  {name:name+'.scl',type:'text/plain',bytes:enc(sclText(tuning,name))},
  {name:name+'.kbm',type:'text/plain',bytes:enc(kbmText(tuning,report.refKey))},
  {name:name+'.tun',type:'text/plain',bytes:enc(tunText(tuning,report.refKey,name))},
  {name:'README.txt',type:'text/plain',bytes:enc(readme(tuning,report))}
 ].map(freeze);
 const zip=freeze({name:name+'-tuning.zip',type:'application/zip',bytes:zipStore(files)});
 return freeze({files:freeze(files),download:zip,report:freeze(report)});
}
function readme(tuning,report){
 return ['Xen Workstation MIDI export with tuning files','',
  'The .mid file holds plain notes: one key per tuning degree, no pitch bend.',
  'Key '+report.refKey+' is the tuning root ('+tuning.rootHz.toFixed(3)+' Hz); each following key is the next degree of '+tuning.label+' ('+tuning.degrees.length+' notes per period).','',
  'Load one of these into a tuning-aware synth or into MTS-ESP:',
  '  .scl + .kbm  Scala scale and keyboard mapping (Surge XT, Vital, Pianoteq, MTS-ESP Master, ...)',
  '  .tun         AnaMark tuning for all 128 keys (many hardware-style and older plugins)','',
  'Then play the .mid through that synth. Without the tuning loaded the notes sound in 12-EDO and are wrong.'].join('\n')+'\n';
}

/** One-paragraph plain-language summary of a report, for the status line. */
export function describeReport(r){
 const parts=[r.notes+' notes, '+r.tracks+' track'+(r.tracks===1?'':'s')];
 if(r.mpeOverflow)parts.push('more than 15 notes at once, so '+r.mpeOverflow+' extra MPE track'+(r.mpeOverflow===1?'':'s')+' (one synth each)');
 if(r.mode!=='tuning')parts.push('pitch bend ±'+r.bendRange+' semitones');
 if(r.mode==='tuning')parts.push('root on key '+r.refKey);
 if(r.signature)parts.push(r.signature+' time');
 if(r.steppedTempo)parts.push('tempo ramps written as fine steps');
 const warn=[];
 if(r.bendClamped)warn.push(r.bendClamped+' note'+(r.bendClamped===1?'':'s')+' exceed the bend range (needs ±'+r.bendNeeded+')');
 if(r.stolen)warn.push(r.stolen+' note'+(r.stolen===1?'':'s')+' shortened: more than '+MIDI_LIMITS.splitVoices+' at once');
 if(r.mode==='tuning'&&r.approximated)warn.push(r.approximated+' note'+(r.approximated===1?' is':'s are')+' not on the tuning (moved up to '+r.maxError.toFixed(1)+'¢)');
 if(r.mode==='tuning'&&r.glides)warn.push(r.glides+' glide'+(r.glides===1?'':'s')+' exported as a held first pitch');
 if(r.overlapsTrimmed)warn.push(r.overlapsTrimmed+' overlapping same-key note'+(r.overlapsTrimmed===1?'':'s')+' shortened');
 if(r.outOfRange)warn.push(r.outOfRange+' note'+(r.outOfRange===1?'':'s')+' beyond the MIDI key range');
 if(r.expression)warn.push(r.expression+' note'+(r.expression===1?'':'s')+' with sound automation not exported');
 return parts.join(' · ')+'.'+(warn.length?' Not carried exactly: '+warn.join('; ')+'.':'');
}
