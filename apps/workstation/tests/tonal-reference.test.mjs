import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {proposeTonalContext,parseTonalInterval,parseTonalRatio,newReferenceVisibility,describeTonalReference} from '../tonal-reference.mjs';
import {createPitchDocument,encodePitchDocument,decodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {moveCommand} from '../canvas-host.mjs';
import {groupBounds} from '../selection.mjs';
const ratio=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol,a+' != '+b);
function spec(referenceId,kind='equal',extra={}){return {referenceId,kind,newRoot:false,rootId:'R',period:'2/1',divisions:'22',mode:'',transpose:'1/1',...extra};}
function root(){return proposeTonalContext(null,{kind:'add-root',rootId:'R',hz:240}).context;}
function create(c,s){return proposeTonalContext(c,{kind:'create',spec:s}).context;}
function resolve(c,r,member,index=0n){return m.resolveMusicalPitch(c,m.degreePitchIdentity({referenceId:r,memberId:member,periodIndex:index}));}
const blank=c=>createPitchDocument({project:music.createPitchContourProject({context:c})});
const roundtrip=c=>{const wire=encodePitchDocument(blank(c));assert.equal(encodePitchDocument(decodePitchDocument(wire)),wire);return decodePitchDocument(wire).project.context;};
test('exact 12edo, 22edo and 13edt constructions use independent frequency and exact exponent oracles',()=>{
 let c=root();
 for(const [name,n,p] of [['twelve',12,2],['twentytwo',22,2],['tritave',13,3]]){
  c=create(c,spec(name,'equal',{divisions:String(n),period:p+'/1'}));
  const ref=c.collection.references.at(-1);assert.equal(ref.members.length,n);
  for(let k=0;k<n;k++)for(const j of [-2n,0n,1n]){
   const found=resolve(c,name,'step-'+k,j);
   assert.equal(m.intervalValueKey(found.interval),m.intervalValueKey(m.powerIntervalValue(ratio(BigInt(p)),m.BigRational.from(BigInt(k)+j*BigInt(n),BigInt(n)))));
   near(found.hz,240*p**(k/n+Number(j)),1e-8);
  }
 }
 assert.equal(c.roots.length,1);assert.equal(c.bindings.length,3);roundtrip(c);
});
test('periodic exact ratio and finite inventories retain aliases and labels, reject invalid period members and bounded malformed input',()=>{
 let c=create(root(),spec('ji','ratios',{members:'one 1/1 tonic\nthird 5/4\nalias 10/8 alias\nfifth 3/2'}));
 c=create(c,spec('finite','ratios',{period:'',members:'below 3/4\none 1/1\nabove 7/3\nradical key:2:1/22'}));
 near(resolve(c,'finite','below').hz,180);near(resolve(c,'finite','above').hz,560);
 near(resolve(c,'finite','radical').hz,240*2**(1/22));
 assert.throws(()=>resolve(c,'finite','one',1n),/finite/);
 assert.equal(describeTonalReference(c.collection.references[0]).acousticDegrees,3);
 assert.equal(c.collection.references[0].members.find(m=>m.id==='alias').label,'alias');
 for(const bad of ['0','1/0','-1','2**(1/22)','01','1e3','9'.repeat(1000),'key:4:1/1'])assert.throws(()=>parseTonalInterval(bad));
 assert.equal(parseTonalRatio('10/8').toFractionString(),'5/4');
 for(const s of [spec('bad','ratios',{members:'a 2/1'}),spec('bad','ratios',{members:'a 1/2'}),spec('bad','equal',{divisions:'513'}),spec('ji'),spec('bad','ratios',{members:'a 1/1\na 3/2'})])assert.throws(()=>create(c,s));
 assert.equal(c.collection.references.length,2);roundtrip(c);
});
test('scale-from-tuning historical provenance, signed generator chain and MOS rotation/weights',()=>{
 let c=create(root(),spec('edo'));
 c=create(c,spec('scale','scale',{source:'edo',memberIds:'step-0 step-4 step-13',transpose:'3/2',mode:'1'}));
 c=create(c,spec('chain','generator',{period:'3/1',generator:'3/2',seed:'5/4',start:'-3',count:'7'}));
 const chain=c.collection.references.find(r=>r.id==='chain');
 for(let k=-3;k<=3;k++){
  const x=1.25*1.5**k,remainder=x/3**Math.floor(Math.log(x)/Math.log(3));
  near(resolve(c,'chain',k<0?'g-neg-'+(-k):'g-'+k).hz,240*remainder,1e-8);
 }
 assert.equal(chain.members.length,7);
 for(const [name,lw,sw,rotation] of [['hard','2','1','0'],['rotate','2','1','2'],['equal','1','1','0'],['collapse','1','0','0']]){
  c=create(c,spec(name,'mos',{large:'5',small:'2',largeWeight:lw,smallWeight:sw,rotation,period:'3/1'}));
  const ref=c.collection.references.at(-1),n=7,L=5,weights=Array.from({length:n},(_,i)=>Math.ceil((i+1)*L/n)>Math.ceil(i*L/n)?Number(lw):Number(sw));
  const total=5*Number(lw)+2*Number(sw),rot=Number(rotation),sum=weights.slice(rot).concat(weights.slice(0,rot));
  let accum=0;
  const expected=[];
  for(let i=0;i<n;i++){expected.push(240*3**((accum%total)/total));accum+=sum[i];}
  const actual=ref.members.map(q=>resolve(c,name,q.id).hz).sort((a,b)=>a-b);
  expected.sort((a,b)=>a-b);actual.forEach((v,i)=>near(v,expected[i]));
  assert.equal(ref.members.length,7);
  if(name==='collapse')assert.equal(describeTonalReference(ref).acousticDegrees,5);
 }
 const wire=roundtrip(c);
 const scale=wire.collection.references.find(r=>r.id==='scale').source.scale;
 assert.equal(scale.scale.degrees.flatMap(d=>d.provenance)[0].tuning.rootHz,240);
 const altered=proposeTonalContext(wire,{kind:'root-hz',rootId:'R',hz:260});
 assert.equal(altered.context.collection.references.find(r=>r.id==='scale').source.scale,scale);
 assert.equal(altered.context.collection.references.find(r=>r.id==='edo').source.tuning.rootHz,260);
 roundtrip(altered.context);
});
test('loaded temperament source stays exact under independent duplication and shared root retune',()=>{
 const subgroup=m.createTemperamentSubgroup([ratio(2n),ratio(3n),ratio(5n)]);
 const mapping=m.createRegularTemperamentMapping(subgroup,[[1n,1n,0n],[0n,1n,4n]]);
 const tuning=m.createTemperamentGeneratorTuning(mapping,[ratio(2n),m.powerIntervalValue(ratio(5n),m.BigRational.from(1n,4n))]);
 const scale=m.createScaleFromTemperament({id:'meantone',period:ratio(2n),tuning,members:[{id:'just',interval:ratio(5n,4n)},{id:'pyth',interval:ratio(81n,64n)},{id:'root',interval:ratio(1n)}]});
 let c=roundtrip(m.createPitchIdentityContext([{id:'R',hz:240}],m.createPitchReferenceCollection([m.createScalePitchReference('temp',scale,240)]),[{referenceId:'temp',rootId:'R'}]));
 const source=c.collection.references[0].source.scale;
 c=create(c,spec('copy','duplicate',{source:'temp',newRoot:true,rootId:'independent',rootHz:240}));
 assert.equal(c.collection.references[1].source.scale,source);
 const next=proposeTonalContext(c,{kind:'root-hz',rootId:'R',hz:260}).context;
 assert.equal(next.collection.references[0].source.scale,source);assert.equal(next.collection.references[1],c.collection.references[1]);
 roundtrip(next);
 assert.equal(describeTonalReference(next.collection.references[0]).kind,'temperament');
});
test('show/target separation, stable-root coincidences, dense display and no-target remain independent',()=>{
 let c=create(root(),spec('ji','ratios',{members:'a 1/1\nb 5/4\nc 10/8'}));
 c=create(c,spec('independent','duplicate',{source:'ji',newRoot:true,rootId:'other',rootHz:240}));
 const h=createPitchWorkstationSession(blank(c));
 h.configure({snapSource:'tonal',pitchVisible:'all',pitchTargets:'none'});
 assert.throws(()=>h.snap(cents(300)),/eligible/);
 const pair={referenceId:'ji',memberId:'b'};
 h.configure({pitchVisible:'none',pitchTargets:[pair]});
 assert.equal(h.guides(cents(110),cents(880)).guides.length,0);
 near(h.snap(cents(302)).pitch,cents(300));
 assert.equal(h.snapshot().dirty,false);
 h.configure({pitchVisible:'all',pitchTargets:'all'});
 const g=h.guides(cents(299),cents(301)).guides[0];
 assert.equal(g.members.length,4);assert.equal(g.exactGroups.length,2);assert.equal(g.coincidence,'numeric');
 assert.equal(g.exactGroups[0].members.length,2);
 const next=proposeTonalContext(c,{kind:'create',spec:spec('dense','equal',{divisions:'256'})});
 const p=h.prepareReference(next.context,next.options);assert.equal(h.commit(p),true);
 h.configure({pitchVisible:newReferenceVisibility(next.context,h.snapshot().settings,next.added)});
 assert.equal(h.snapshot().settings.pitchTargets.length,6);
 assert.equal(h.guides(cents(110),cents(880)).dense,true);
 near(h.snap(cents(302)).pitch,cents(300));
 h.configure({snapSource:'off'});assert.equal(h.snap(cents(302)),null);
});
test('shared root preview retunes only dependent anchors, rejects removal and stale plans, preserves native beat offsets',()=>{
 let c=create(root(),spec('ji','ratios',{members:'a 1/1\nb 5/4\nc 10/8'}));
 c=create(c,spec('other','duplicate',{source:'ji',newRoot:true,rootId:'otherRoot',rootHz:240}));
 const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:2,bpm:120,interpolation:'step'}]});
 const bound=music.reconstructPitchContour({anchor:'beats',id:'bound',startBeat:'1/3',durationBeats:'1/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'c',periodIndex:0n}),knotIndex:1,displacementCents:12.5,offsets:[{offsetBeats:'0/1',cents:-100},{offsetBeats:'2/3',cents:0}]},c);
 const free=music.createSecondsEvent({id:'free',start:2,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(330)}]});
 const doc=createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events:[bound,free]})});
 const h=createPitchWorkstationSession(doc),proposal=proposeTonalContext(c,{kind:'root-hz',rootId:'R',hz:260});
 const p=h.prepareReference(proposal.context,proposal.options);
 assert.equal(p.document.project.events[1],free);assert.deepEqual(p.document.project.events[0].offsets,bound.offsets);
 near(p.details.report[0].anchorDeltaCents,1200*Math.log2(260/240));
 assert.equal(h.snapshot().value,doc);h.configure({pitchTargets:'all'});assert.throws(()=>h.commit(p),{code:'STALE'});
 const fresh=h.prepareReference(proposal.context,proposal.options);assert.equal(h.commit(fresh),true);
 assert.equal(h.snapshot().value.project.events[0].pitchAnchor,bound.pitchAnchor);
 assert.equal(h.snapshot().value.project.events[0].displacementCents,12.5);
 const removed=proposeTonalContext(proposal.context,{kind:'remove-reference',referenceId:'ji'});
 assert.throws(()=>h.prepareReference(removed.context,removed.options),/explicit action/);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value,doc);assert.equal(h.redo(),true);
 assert.equal(encodePitchDocument(decodePitchDocument(encodePitchDocument(h.snapshot().value))),encodePitchDocument(h.snapshot().value));
});
test('tonal canvas group translation is numerical, keeps absolute identity and horizontal no-op, finite bounds reject',()=>{
 const c=create(root(),spec('finite','ratios',{period:'',members:'a 1/1\nb 5/4'}));
 const free=music.createSecondsEvent({id:'free',start:1,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(290)},{offsetSeconds:.5,pitch:cents(290)+60}]});
 const doc=createPitchDocument({project:music.createPitchContourProject({context:c,events:[free]})}),h=createPitchWorkstationSession(doc);
 h.configure({snapSource:'tonal',pitchTargets:'all',pitchVisible:'none'});
 const orig=h.snapshot().realized.events,anchor=orig[0].pitchCurve[0].pitch,bounds=groupBounds(orig);
 const opts={pitchSource:'tonal',pitchSnap:(p,min,max)=>h.snap(p,min,max).pitch};
 const horizontal=h.prepare(moveCommand(doc,orig,anchor,bounds,.25,0,{...opts,vertical:false}));
 assert.equal(horizontal.realized.events[0].pitchCurve[0].pitch,anchor);
 const vertical=h.prepare(moveCommand(doc,orig,anchor,bounds,0,35,{...opts,horizontal:false}));
 near(vertical.realized.events[0].pitchCurve[0].pitch,cents(300));near(vertical.realized.events[0].pitchCurve[1].pitch,cents(300)+60);
 assert.equal(music.isPitchAnchoredContour(vertical.document.project.events[0]),false);
 assert.equal(h.commit(vertical),true);
 h.configure({pitchTargets:'none'});assert.throws(()=>moveCommand(doc,orig,anchor,bounds,0,35,opts),/eligible/);
});
test('representative projection and snap query benchmark',()=>{
 const c=create(create(root(),spec('edo')) ,spec('mos','mos',{large:'5',small:'2',largeWeight:'2',smallWeight:'1',rotation:'0'}));
 const h=createPitchWorkstationSession(blank(c));h.configure({pitchTargets:'all',pitchVisible:'all',snapSource:'tonal'});
 const projection=[],snap=[];
 for(let i=0;i<45;i++){
  let t=performance.now();h.guides(cents(110)+i,cents(880)+i);if(i>=5)projection.push(performance.now()-t);
  t=performance.now();h.snap(cents(220)+i*3);if(i>=5)snap.push(performance.now()-t);
 }
 projection.sort((a,b)=>a-b);snap.sort((a,b)=>a-b);
 console.log('TONAL_GUIDE_CAPACITY '+JSON.stringify({references:2,members:29,samples:40,projectionP50Ms:projection[19],projectionP95Ms:projection[37],snapP50Ms:snap[19],snapP95Ms:snap[37],node:process.version}));
});

test('finite target bounds, root registry-only removal, and explicit preview cancellation',()=>{
 const c=create(root(),spec('finite','ratios',{period:'',members:'a 1/1\nb 5/4'})),h=createPitchWorkstationSession(blank(c));
 h.configure({snapSource:'tonal',pitchTargets:'all'});
 assert.throws(()=>h.snap(cents(700),cents(600),cents(800)),/eligible/);
 const add=proposeTonalContext(c,{kind:'add-root',rootId:'unused',hz:240});
 const p=h.prepareReference(add.context,add.options);assert.equal(h.cancel(p),true);assert.throws(()=>h.commit(p),{code:'STALE'});
 assert.equal(h.snapshot().value.project.context,c);
 assert.throws(()=>proposeTonalContext(c,{kind:'remove-root',rootId:'R'}),/remove its references/);
 const removed=proposeTonalContext(c,{kind:'remove-reference',referenceId:'finite'});
 const rm=h.prepareReference(removed.context,removed.options);assert.equal(h.commit(rm),true);assert.equal(h.snapshot().settings.pitchTargets.length,0);
 const rootRemoved=proposeTonalContext(removed.context,{kind:'remove-root',rootId:'R'});
 assert.equal(h.commit(h.prepareReference(rootRemoved.context,rootRemoved.options)),true);
 assert.equal(h.snapshot().value.project.context.roots.length,0);
 assert.equal(h.undo(),true);assert.equal(h.snapshot().value.project.context.roots[0].id,'R');
 assert.equal(h.undo(),true);assert.equal(h.snapshot().settings.pitchTargets.length,0);
});
