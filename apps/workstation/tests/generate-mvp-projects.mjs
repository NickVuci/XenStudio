// B.04.1 test-only project authoring; no production imports of this module.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {proposeTonalContext,parseTonalInterval} from '../tonal-reference.mjs';
const out=resolve(process.argv[2]??'dist/mvp-test-projects');
const cents=f=>1200*Math.log2(f);
const add=(c,s)=>proposeTonalContext(c,{kind:'create',spec:s}).context;
const equal=(id,n,period='2/1',root='R',hz=240,newRoot=true)=>({kind:'equal',referenceId:id,rootId:root,newRoot,...(newRoot?{rootHz:hz}:{}),period,divisions:String(n)});
const ratios=(id,root='R',newRoot=true)=>({kind:'ratios',referenceId:id,rootId:root,newRoot,...(newRoot?{rootHz:240}:{}),period:'2/1',members:'u 1/1\ns 9/8\nt 5/4\na 10/8\nf 4/3\np 3/2\nh 7/4'});
const tone=(id,start,duration,frequency,amplitude=.12)=>music.createSecondsEvent({id,start,duration,amplitude,pitchCurve:[{offsetSeconds:0,pitch:cents(frequency)}]});
const curve=(id,start,duration,points,amplitude=.12)=>music.createSecondsEvent({id,start,duration,amplitude,pitchCurve:points.map(([offsetSeconds,f])=>({offsetSeconds,pitch:cents(f)}))});
const tempo=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'linear-period'},{beat:8,bpm:90,interpolation:'step'}]});
const grids=rhythm.createReferenceCollection([
 {id:'additive',grid:rhythm.createReferenceGrid({period:7,levels:[{id:'group',role:'pulse',steps:[2,2,3]}]})},
 {id:'triples',grid:rhythm.createReferenceGrid({period:4,origin:'1/3',levels:[rhythm.equalReferenceLevel(4,3)]})},
 {id:'quarters',grid:rhythm.createReferenceGrid({period:4,levels:[rhythm.equalReferenceLevel(4,4)]})}
]);
// D-036 fixes these artifacts to the original B.04.1 inventory model.
// Build that model through the public constructors, keeping the production
// codec and the byte-for-byte comparison with 32c3257 unchanged.
function mvpInventory(context){
 const refs=context.collection.references.map(ref=>{
  const {id,rootHz,period,source}=ref;
  if(source.kind==='tuning'){
   const t=source.tuning;
   if(!m.divisionConstruction(t))return ref;
   return m.createTuningPitchReference(id,m.createTuningReference({
    id:t.id,rootHz,period,members:t.members
   }),ref.origin);
  }
  assert.equal(id,'mos');
  assert.ok(m.mosConstruction(source.scale));
  const members=ref.members.map(({id,provenance})=>({id,interval:provenance.source}));
  return m.createScalePitchReference(id,m.createExactScale({id,period,members}),rootHz);
 });
 return m.createPitchIdentityContext(context.roots,m.createPitchReferenceCollection(refs),context.bindings);
}
const cases=[];
function project(name,description,events,{context=null,tempoMap=null,rhythmGrid=null}={}){
 function roundTrip(context){
  const doc=createPitchDocument({project:music.createPitchContourProject({context,tempoMap,events}),rhythm:rhythmGrid});
  const wire=encodePitchDocument(doc);
  assert.equal(encodePitchDocument(decodePitchDocument(wire)),wire,name+' canonical roundtrip');
  return wire;
 }
 const current=roundTrip(context);
 const wire=context?roundTrip(mvpInventory(context)):current;
 if(context){
  const legacy=JSON.parse(wire),modern=JSON.parse(current);
  assert.equal(legacy.pitchContext.format,'xen-pitch-context-v1');
  assert.deepEqual(legacy.music,modern.music);
  if(name==='04-just-intonation')assert.equal(current,wire);
  else assert.equal(modern.pitchContext.format,'xen-pitch-context-v2');
 }
 cases.push({name,description,wire,events:events.length,knots:JSON.parse(wire).music.events.reduce((n,e)=>n+e.pitch.knots.length,0)});
}
function tunePhrase(n,period,steps){
 return steps.map((k,i)=>tone('n'+i,i*.42,.38,240*period**(k/n)));
}
project('01-freeform','Overlapping absolute notes, nonlinear freeform glides, held tails, unsnapped pitches.',[
 curve('sweep',0,3,[[0,173.2],[.45,251.7],[1.2,189.1],[2.2,411.3]]),
 curve('answer',1.1,2,[[0,372.4],[.8,281.9],[1.7,330.3]]),tone('pedal',.3,3.2,110.7)]);
const c12=add(null,equal('edo12',12));
project('02-12edo','Major-scale phrase and familiar triad; snapping must remain absolute.',[
 ...tunePhrase(12,2,[0,2,4,5,7,9,11,12,7,4,0]),
 ...[0,4,7].map((k,i)=>tone('ch'+i,5,1.5,240*2**(k/12),.1))],{context:c12});
const c22=add(null,equal('edo22',22));
project('03-22edo','7-step thirds and 13-step fifths; compare 12edo pitch distances.',[
 ...tunePhrase(22,2,[0,4,7,9,13,16,20,22,13,7,0]),
 ...[0,7,13].map((k,i)=>tone('ch'+i,5,1.5,240*2**(k/22),.1))],{context:c22});
const ji=add(null,ratios('ji'));
project('04-just-intonation','Exact 5/4 and 10/8 aliases; 4:5:6 and 4:5:6:7 chords.',[
 ...[1,1.25,1.5].map((x,i)=>tone('triad'+i,0,2,240*x,.09)),
 ...[1,1.25,1.5,1.75].map((x,i)=>tone('seventh'+i,2.5,2,240*x,.08))],{context:ji});
const mos=add(c22,{kind:'mos',referenceId:'mos',rootId:'R',newRoot:false,period:'2/1',large:'5',small:'2',largeWeight:'4',smallWeight:'1',rotation:'0',mode:''});
project('05-mos','5L 2s with 4:1 step weights (22 equal units per octave); inspect actual realized rotation.',[
 ...tunePhrase(22,2,[...mos.collection.references.find(r=>r.id==='mos').members.map(member=>Math.round(m.intervalValueKey(member.interval).split(';').filter(Boolean).reduce((sum,term)=>{const [p,e]=term.split(':'),[n,d]=e.split('/').map(Number);return sum+22*Math.log2(Number(p))*n/d;},0))).sort((a,b)=>a-b),22]),tone('drone',0,3.7,120,.08)],{context:mos});
const tri=add(null,equal('edt13',13,'3/1'));
project('06-non-octave','13edt tritave: terminal frequency 720 Hz, no octave assumption.',[
 ...tunePhrase(13,3,[0,2,4,6,8,10,13]),tone('pedal',0,3.1,240,.07)],{context:tri});
let multi=add(ji,equal('edo22',22,'2/1','R',240,false));
multi=add(multi,{kind:'duplicate',referenceId:'other',rootId:'S',rootHz:240,newRoot:true,source:'ji'});
multi=add(multi,equal('edt13',13,'3/1','T',200,true));
const bound=music.reconstructPitchContour({anchor:'beats',id:'degree-glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.12,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'a',periodIndex:0n}),knotIndex:1,displacementCents:0,offsets:[{offsetBeats:'0/1',cents:-120},{offsetBeats:'2/3',cents:0},{offsetBeats:'3/2',cents:190}]},multi);
const interval=music.reconstructPitchContour({anchor:'seconds',id:'interval-bell',start:.5,duration:2,amplitude:.1,pitchAnchor:m.intervalPitchIdentity('S',parseTonalInterval('3/2')),knotIndex:0,displacementCents:7.25,offsets:[{offsetSeconds:0,cents:0},{offsetSeconds:.5,cents:-50},{offsetSeconds:1.5,cents:30}]},multi);
const beat=music.createBeatEvent({anchor:'beats',id:'beat-pad',startBeat:'5/2',durationBeats:'3/1',amplitude:.09,pitchCurve:[{offsetBeats:'0/1',pitch:cents(200)},{offsetBeats:'1/2',pitch:cents(210)},{offsetBeats:'2/1',pitch:cents(270)}]});
project('07-concurrent-tonal','Shared R and independent equal-Hz S, tritave T, explicit aliases; R retune must not move S or T.',[tone('root',0,3,240),tone('alias',.5,2,300),tone('third-root',2,2,200)],{context:multi});
project('08-symbolic-anchors','Mixed degree/interval/absolute pitch identity and mixed time anchors. Preserve/follow, inverse transpose, detach and undo.',[bound,interval,beat,tone('absolute',2,2,330)],{context:multi,tempoMap:tempo});
project('09-xen-rhythm','Concurrent 2+2+3 and phase-shifted 3:4 grids under both tempo ramps, with mixed seconds and beat events.',[bound,interval,beat,curve('free',4,2,[[0,250],[.7,320],[1.7,280]])],{context:multi,tempoMap:tempo,rhythmGrid:grids});
const stress=[];
for(let i=0;i<200;i++){
 const start=i*.15,base=180+(i%40)*6;
 if(i%5===0)stress.push(music.reconstructPitchContour({anchor:'seconds',id:'e'+i,start,duration:.6,amplitude:.05,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:['u','s','t','f','p'][(i/5)%5],periodIndex:0n}),knotIndex:0,displacementCents:3.5,offsets:Array.from({length:10},(_,k)=>({offsetSeconds:k*.05,cents:k*4}))},multi));
 else stress.push(music.createSecondsEvent({id:'e'+i,start,duration:.6,amplitude:.05,pitchCurve:Array.from({length:10},(_,k)=>({offsetSeconds:k*.05,pitch:cents(base)+k*4}))}));
}
project('10-representative-performance','200 events, 2000 native knots, 40 degree-bound; Safari and mobile pan/zoom/edit benchmark.',stress,{context:multi,tempoMap:tempo,rhythmGrid:grids});
await mkdir(out,{recursive:true});
for(const c of cases)await writeFile(resolve(out,c.name+'.json'),c.wire);
await writeFile(resolve(out,'manifest.json'),JSON.stringify(cases.map(({wire,...rest})=>rest),null,2)+'\n');
console.log('Validated and wrote '+cases.length+' B.04.1 musical projects to '+out);
