// A Tonnetz link carries bounded pitch and rhythm data. Build an ordinary XenStudio
// project here so the sender never has to reproduce our project file format.
import {degreePitchIdentity,hzToPitch} from '../../packages/xen-math/index.mjs';
import {createBeatEvent,createPitchContourProject,reconstructPitchContour} from '../../packages/xen-music/index.mjs';
import {instantiate} from '../../packages/xen-audio/instruments.mjs';
import {bankEntry} from '../../packages/xen-audio/synthesis.mjs';
import {createPitchDocument} from './pitch-document.mjs';
import {emptySound} from './sound-document.mjs';
import {planMetre} from './rhythm-rail-model.mjs';
import {nameRailMembers,planRail,ratioText,RAIL_SCALE,RAIL_TUNING} from './tuning-rail-model.mjs';

const integer=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
const beat=ticks=>ticks%2 ? ticks+'/2' : (ticks/2)+'/1';
const invalid=()=>{throw RangeError('Invalid Tonnetz progression. Reopen it from the lattice.');};
const invalidVoices=()=>{throw RangeError('Invalid named voices. Reopen the link from its page.');};
const audible=hz=>Number.isFinite(hz)&&hz>=15&&hz<=16000;
function ratio(text){
 if(typeof text!=='string'||!/^\d{1,9}\/[1-9]\d{0,8}$/.test(text))invalid();
 const [n,d]=text.split('/').map(Number);
 return n/d;
}

function parse(hash){
 if(typeof hash!=='string'||!hash.startsWith('#tonnetz=')||hash.length>65536)invalid();
 let data;
 try{data=JSON.parse(decodeURIComponent(hash.slice(9)));}catch{invalid();}
 if(!Array.isArray(data))invalid();
 return data;
}
function unpack(data,hash){
 if(data[0]===1){
  // Earlier triangles encode intervals relative to the first vertex.
  const [,edo,hz,bpm,rows]=data;
  if(data.length!==5||hash.length>8192||!integer(edo,1,72)||!Number.isFinite(hz)||hz<60||hz>1000||
     !Array.isArray(rows)||!integer(rows.length,1,128))invalid();
  data=[2,edo,'2/1',hz,bpm,rows.map(row=>{
   if(!Array.isArray(row)||row.length!==5||!row.slice(0,3).every(n=>integer(n,0,edo-1)))invalid();
   const [root,a,b,bass,ticks]=row;
   return [ticks,bass,root,(root+a)%edo,(root+b)%edo];
  })];
 }
 const [version,kind,period,rootHz,bpm,rows]=data;
 if(version!==2||data.length!==6||!(integer(kind,1,311)||kind==='ji'||kind==='hz')||
    !Number.isFinite(rootHz)||rootHz<20||rootHz>2000||!integer(bpm,30,300)||
    !Array.isArray(rows)||!integer(rows.length,1,128))invalid();
 const equave=ratio(period);
 if(equave<1.01||equave>64)invalid();
 const ratios=new Set(['1/1']);
 for(const row of rows){
  if(!Array.isArray(row)||!integer(row.length,3,18)||!integer(row[0],1,16))invalid();
  if(kind==='hz'){
   if(!row.slice(1).every(audible))invalid();
   continue;
  }
  if(!integer(row[1],0,row.length-3))invalid();
  for(const value of row.slice(2)){
   if(kind==='ji'){
    const r=ratio(value);
    if(r<1||r>=equave)invalid();
    ratios.add(value);
   }else if(!integer(value,0,kind-1))invalid();
  }
 }
 if(ratios.size>512)invalid();
 const tuning=kind==='ji'?{family:'just',ratios:[...ratios].join(' ')}:{family:'equal',divisions:kind};
 const context=kind==='hz'?null:planRail(null,{rootHz,period,tuning,scale:null}).context;
 const ref=context?.collection.references.find(r=>r.id==='tuning');
 const members=new Map(ref?.members.map((m,i)=>[kind==='ji'?ratioText(m.interval):i,m.id]));
 const value=p=>kind==='ji'?ratio(p):equave**(p/kind);
 function degree(p,oct){
  if(!members.has(p)||!audible(rootHz*value(p)*equave**oct))invalid();
  return degreePitchIdentity({referenceId:ref.id,memberId:members.get(p),periodIndex:BigInt(oct)});
 }
 const chords=rows.map(([ticks,bass,...pitches])=>{
  const unique=[...new Set(pitches)];
  if(kind==='hz')return {ticks,bass,upper:unique};
  // Close voicing above the first vertex. Keep the bass in a lower register.
  const low=-Math.max(1,Math.round(Math.log(4)/Math.log(equave)));
  return {ticks,bass:degree(pitches[bass],low),
   upper:unique.map(p=>degree(p,value(p)<value(pitches[0])?1:0))};
 });
 return {context,ref,bpm,chords,rootHz};
}

const text=(x,max)=>typeof x==='string'&&x.trim()===x&&x.length>=1&&x.length<=max&&!/[\u0000-\u001f\u007f]/.test(x);
// Version 3: an equal tuning whose pitch targets carry note names, and one track
// for each voice. Steps count from the root and may lie in any period.
function voicesDocument(data){
 const [,divisions,period,rootHz,bpm,targets,voices]=data;
 if(data.length!==7||!integer(divisions,1,311)||!Number.isFinite(rootHz)||rootHz<20||rootHz>2000||!integer(bpm,30,300)||
    !Array.isArray(targets)||!integer(targets.length,1,divisions)||!Array.isArray(voices)||!integer(voices.length,1,16))invalidVoices();
 const equave=ratio(period),labels=new Map();
 if(equave<1.01||equave>64)invalidVoices();
 for(const target of targets){
  if(!Array.isArray(target)||target.length!==2||!integer(target[0],0,divisions-1)||labels.has(target[0])||!text(target[1],32))invalidVoices();
  labels.set(...target);
 }
 // The root always belongs to a rail scale.
 if(!labels.has(0))invalidVoices();
 const indices=[...labels.keys()].sort((a,b)=>a-b),whole=indices.length===divisions;
 const context=nameRailMembers(planRail(null,{rootHz,period,tuning:{family:'equal',divisions},scale:whole?null:{kind:'custom',indices}}).context,labels);
 const {rhythm,tempoMap}=planMetre({project:{tempoMap:null},rhythm:null},'4/4','2',String(bpm)).command;
 const events=[],tracks=[],assignments={},preset=bankEntry('xs.triangle').preset;
 for(const [v,voice] of voices.entries()){
  if(!Array.isArray(voice)||voice.length!==2||!text(voice[0],80)||!Array.isArray(voice[1])||!integer(voice[1].length,1,1024))invalidVoices();
  const ids=[];
  for(const [i,note] of voice[1].entries()){
   if(!Array.isArray(note)||note.length!==3||!integer(note[0],0,8192)||!integer(note[1],1,8192)||!Number.isInteger(note[2]))invalidVoices();
   const [start,ticks,step]=note,index=((step%divisions)+divisions)%divisions;
   if(!labels.has(index)||!audible(rootHz*equave**(step/divisions)))invalidVoices();
   const id='v'+(v+1)+'-'+i;
   events.push(reconstructPitchContour({anchor:'beats',id,startBeat:beat(start),durationBeats:beat(ticks),amplitude:Math.min(.12,.4/voices.length),
    pitchAnchor:degreePitchIdentity({referenceId:RAIL_TUNING,memberId:'step-'+index,periodIndex:BigInt((step-index)/divisions)}),
    knotIndex:0,displacementCents:0,offsets:[{offsetBeats:'0/1',cents:0}]},context));
   ids.push(id);assignments[id]={instrument:'voices'};
  }
  // The first track holds every event that no other track claims.
  tracks.push({id:'t'+(v+1),name:voice[0],instrument:'voices',...(v?{events:ids}:{}),tuning:whole?RAIL_TUNING:RAIL_SCALE,rhythm:'main'});
 }
 return createPitchDocument({project:createPitchContourProject({context,tempoMap,events}),rhythm,tracks,
  sound:{...emptySound(),instruments:{voices:instantiate(preset,{instanceId:'voices'})},events:assignments}});
}

export function tonnetzDocument(hash){
 const data=parse(hash);
 if(data[0]===3)return voicesDocument(data);
 const {context,ref,bpm,chords,rootHz}=unpack(data,hash);
 const {rhythm,tempoMap}=planMetre({project:{tempoMap:null},rhythm:null},'4/4','2',String(bpm)).command;
 const instruments={bass:instantiate(bankEntry('xs.bass').preset,{instanceId:'bass'}),
  chords:instantiate(bankEntry('xs.triangle').preset,{instanceId:'chords'})};
 const events=[],chordIds=[],assignments={};
 let cursor=0;
 for(const [index,{ticks,bass,upper}] of chords.entries()){
  function note(pitch,part,i){
   const id='tn-'+index+'-'+part+'-'+i;
   const event={anchor:'beats',id,startBeat:beat(cursor),durationBeats:beat(ticks),
    amplitude:part==='bass' ? .19 : Math.min(.092,.4/upper.length)};
   events.push(ref?reconstructPitchContour({...event,pitchAnchor:pitch,knotIndex:0,
    displacementCents:0,offsets:[{offsetBeats:'0/1',cents:0}]},context)
    :createBeatEvent({...event,pitchCurve:[{offsetBeats:'0/1',pitch:hzToPitch(pitch)}]}));
   assignments[id]={instrument:part};
   if(part==='chords')chordIds.push(id);
  }
  note(bass,'bass',0);
  upper.forEach((p,i)=>note(p,'chords',i));
  cursor+=ticks;
 }
 const defaults=ref?{tuning:ref.id,rhythm:'main'}:{rootHz,rhythm:'main'};
 return createPitchDocument({project:createPitchContourProject({context,tempoMap,events}),rhythm,
  tracks:[{id:'t1',name:'Bass',instrument:'bass',...defaults},
   {id:'t2',name:'Chords',instrument:'chords',events:chordIds,...defaults}],
  sound:{...emptySound(),instruments,events:assignments}});
}
