// B.03.6g: independent seeded integrated state oracle. The model never asks
// the coordinator what a command should do: pitch is recomputed from the
// canonical wire (exact monzo keys, roots, members, displacement, offsets),
// history is tracked as byte-exact encoded documents with entry identity, and
// beat trajectories are checked against an analytic tempo integral.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {proposeTonalContext,parseTonalInterval} from '../tonal-reference.mjs';
import {affectedDependencies,dependencyOptions} from '../event-identity.mjs';
import {transformationCommand} from '../pitch-transform.mjs';
import {DEFAULT_WARP_ERROR_CENTS} from '../../../packages/xen-music/anchored.mjs';
import {createTransactionalRecovery} from '../transactional-recovery.mjs';
import {queuePitchRecovery} from '../pitch-recovery-session.mjs';

const cents=f=>1200*Math.log2(f),near=(a,b,tol=1e-8,msg='')=>assert.ok(Math.abs(a-b)<=tol,`${msg} ${a} != ${b} (tol ${tol})`);
const OPS=4000,LIMIT=64;

// ---- Independent exact interval keys (BigInt rational monzos) ----
const gcd=(a,b)=>{a=a<0n?-a:a;b=b<0n?-b:b;while(b){[a,b]=[b,a%b];}return a;};
function parseKey(s){
 const out=new Map();if(s==='')return out;
 for(const term of s.split(';')){const [p,e]=term.split(':'),[n,d]=e.split('/').map(BigInt);out.set(BigInt(p),[n,d]);}
 return out;
}
function addKey(a,b,scale=1n){
 const out=new Map(a);
 for(const [p,[n,d]] of b){const [n0,d0]=out.get(p)??[0n,1n];let nn=n0*d+n*scale*d0,dd=d0*d;const g=gcd(nn,dd)||1n;nn/=g;dd/=g;if(dd<0n){nn=-nn;dd=-dd;}if(nn===0n)out.delete(p);else out.set(p,[nn,dd]);}
 return out;
}
const formatKey=k=>[...k].sort((x,y)=>x[0]<y[0]?-1:1).map(([p,[n,d]])=>`${p}:${n}/${d}`).join(';');
const keyCents=k=>{let c=0;for(const [p,[n,d]] of k)c+=Number(n)/Number(d)*1200*Math.log2(Number(p));return c;};
const ratioKey=(n,d)=>{let k=new Map();const f=(x,s)=>{for(let p=2n;x>1n;p++)while(x%p===0n){x/=p;k=addKey(k,new Map([[p,[s,1n]]]));}};f(BigInt(n),1n);f(BigInt(d),-1n);return k;};

// ---- Independent wire pitch oracle ----
function resolveAnchorKey(wire,anchor){
 const ctx=wire.pitchContext;
 if(anchor.kind==='interval')return {rootId:anchor.rootId,key:parseKey(anchor.interval)};
 const ref=ctx.references.find(r=>r.id===anchor.referenceId),member=ref.source.members.find(x=>x.id===anchor.memberId);
 return {rootId:ref.rootId,key:addKey(parseKey(member.interval),parseKey(ref.source.period),BigInt(anchor.periodIndex))};
}
function anchorCents(wire,anchor){const {rootId,key}=resolveAnchorKey(wire,anchor);return cents(wire.pitchContext.roots.find(r=>r.id===rootId).hz)+keyCents(key);}
function oraclePitches(wire,e){
 if(e.pitch.kind==='absolute')return e.pitch.knots.map(k=>k.pitch);
 const origin=anchorCents(wire,e.pitch.anchor)+e.pitch.displacementCents;
 return e.pitch.knots.map(k=>origin+k.cents);
}
const byId=w=>new Map(w.music.events.map(e=>[e.id,e]));
const frac=s=>{const [n,d]=String(s).split('/').map(Number);return d===undefined?n:n/d;};

// ---- Independent analytic tempo integral for [linear-bpm, step] maps ----
function tempoFns(map){
 const [a,b]=map.points,b0=frac(a.beat),b1=frac(b.beat),A=frac(a.bpm),B=frac(b.bpm),t0=frac(map.startSeconds),k=(B-A)/(b1-b0);
 const seg=x=>k===0?60*(x-b0)/A:60/k*Math.log((A+k*(x-b0))/A),t1=t0+seg(b1);
 const seconds=x=>x<=b1?t0+seg(x):t1+60*(x-b1)/B;
 const beat=t=>t<=t1?(k===0?b0+(t-t0)*A/60:b0+A/k*Math.expm1(k*(t-t0)/60)):b1+(t-t1)*B/60;
 return {seconds,beat};
}
function trajectoryOracle(wire,realized,tolerance){
 const tempo=tempoFns(wire.music.tempoMap);let checked=0;
 for(const e of wire.music.events){
  if(e.time.kind!=='beats')continue;
  const pitches=oraclePitches(wire,e),offsets=e.pitch.knots.map(k=>frac(k.offsetBeats)),s=frac(e.time.startBeat);
  const r=realized.events.find(x=>x.id===e.id);
  near(r.start,tempo.seconds(s),1e-9,'onset '+e.id);near(r.duration,tempo.seconds(s+frac(e.time.durationBeats))-tempo.seconds(s),1e-9,'duration '+e.id);
  for(let j=0;j<=2000;j++){
   const tau=r.duration*j/2000,off=tempo.beat(r.start+tau)-s;
   let p=pitches.at(-1);
   for(let i=0;i<offsets.length-1;i++)if(off<=offsets[i+1]){p=off<=offsets[i]?pitches[i]:pitches[i]+(pitches[i+1]-pitches[i])*(off-offsets[i])/(offsets[i+1]-offsets[i]);break;}
   near(music.pitchAt(r,tau),p,tolerance,`trajectory ${e.id}@${j}`);checked++;
  }
 }
 return checked;
}

// Session projection uses the accepted default warp (0.1 cent); the protocol
// bound .025 cent + 1e-6 margin applies to an explicit .025 realization.
function trajectories(wire,h){
 const p=h.snapshot().value.project;
 return trajectoryOracle(wire,h.snapshot().realized,DEFAULT_WARP_ERROR_CENTS+1e-6)+trajectoryOracle(wire,music.realizePitchContourProject(p,{maxErrorCents:.025}),.025+1e-6);
}
// ---- Fixture: mixed time anchors, degree/interval/absolute, equal-Hz roots ----
const spec=(referenceId,rootId,members,newRoot,rootHz)=>({kind:'ratios',referenceId,rootId,newRoot,...(newRoot?{rootHz}:{}),period:'2/1',members});
function fixture(){
 let c=proposeTonalContext(null,{kind:'create',spec:spec('ji','R','a 1/1\nb 5/4\nc 10/8',true,240)}).context;
 c=proposeTonalContext(c,{kind:'create',spec:spec('other','S','a 1/1\nb 5/4',true,240)}).context;
 const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},{beat:4,bpm:120,interpolation:'step'}]});
 const glide=music.reconstructPitchContour({anchor:'beats',id:'glide',startBeat:'1/3',durationBeats:'2/1',amplitude:.2,pitchAnchor:m.degreePitchIdentity({referenceId:'ji',memberId:'c',periodIndex:0n}),knotIndex:1,displacementCents:cents(275/300),offsets:[{offsetBeats:'0/1',cents:cents(220/275)},{offsetBeats:'2/3',cents:0},{offsetBeats:'3/2',cents:cents(330/275)}]},c);
 const bell=music.reconstructPitchContour({anchor:'seconds',id:'bell',start:.5,duration:1,amplitude:.15,pitchAnchor:m.intervalPitchIdentity('S',parseTonalInterval('3/2')),knotIndex:0,displacementCents:7.25,offsets:[{offsetSeconds:0,cents:0},{offsetSeconds:.25,cents:-50},{offsetSeconds:.75,cents:30}]},c);
 const free=music.createSecondsEvent({id:'free',start:2,duration:1,amplitude:.2,pitchCurve:[{offsetSeconds:0,pitch:cents(300)},{offsetSeconds:.5,pitch:cents(320)}]});
 const pad=music.createBeatEvent({anchor:'beats',id:'pad',startBeat:'5/2',durationBeats:'1/1',amplitude:.1,pitchCurve:[{offsetBeats:'0/1',pitch:cents(200)},{offsetBeats:'1/2',pitch:cents(210)}]});
 return createPitchDocument({project:music.createPitchContourProject({context:c,tempoMap,events:[glide,bell,free,pad]}),rhythm:rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}])});
}
const TEMPI=[[60,120],[90,45]].map(([a,b])=>rhythm.createTempoMap({points:[{beat:0,bpm:a,interpolation:'linear-bpm'},{beat:4,bpm:b,interpolation:'step'}]}));
const GRIDS=[rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:2,levels:[{id:'pulse',role:'pulse',steps:['1/3','2/3','1/3','2/3']}]})}]),rhythm.createReferenceCollection([{id:'main',grid:rhythm.createReferenceGrid({period:3,levels:[{id:'pulse',role:'pulse',steps:['1/2','1/2','1/1','1/1']}]})}])];
const ALL_TARGETS=[{referenceId:'ji',memberId:'a'},{referenceId:'ji',memberId:'b'},{referenceId:'ji',memberId:'c'},{referenceId:'other',memberId:'a'},{referenceId:'other',memberId:'b'}];
const IDS=['glide','bell','free','pad'];

test('B.03.6g seeded >=4000-operation integrated oracle: tonal, rhythm, dependency, transform, history, load, save and recovery',async()=>{
 let effects=0,fx=0,seed=0x6a17;
 const random=n=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>8)%n;};
 const pick=a=>a[random(a.length)];
 const initial=fixture(),h=createPitchWorkstationSession(initial,{limit:LIMIT,onChange:()=>effects++}),other=createPitchWorkstationSession(initial);
 let raw=null;const store={read:async()=>raw,compareAndSwap:async(a,b)=>{if(raw!==a)return false;raw=b;return true;}};
 const recovery=await createTransactionalRecovery({store,nonce:()=>'n'+random(1e9),now:()=>42});
 const enc=()=>encodePitchDocument(h.snapshot().value);
 // History entries carry identity: dirty is entry identity, not byte equality
 // (bind then detach can reproduce saved bytes yet remains an edit).
 let cur=enc(),id=0,nextId=1,baseline=0,past=[],future=[],rev=0;const pool=[cur];
 const counts={};let trajectorySamples=0,recoveryChecks=0;
 const push=next=>{past.push([cur,id]);if(past.length>LIMIT)past.shift();future=[];cur=next;id=nextId++;rev++;if(pool.length<32&&!pool.includes(next))pool.push(next);};
 const unchanged=(before,effectsBefore,msg)=>{const s=h.snapshot();assert.equal(s.value,before.value,msg);assert.equal(s.revision,before.revision,msg);assert.equal(effects,effectsBefore,msg);};
 function targets(){if(h.configure({snapSource:'tonal',pitchTargets:ALL_TARGETS}))fx++;}
 // Commit a prepared plan and verify pitch/time/identity effects independently.
 function commitPitch(p,ids,expect){
  const W=JSON.parse(cur),before=byId(W),changed=h.commit(p),next=enc(),N=JSON.parse(next),after=byId(N);
  assert.equal(changed,next!==cur,'change flag');
  for(const id of IDS){
   const a=before.get(id),b=after.get(id);
   assert.deepEqual(b.time,a.time,'native time '+id);
   if(!ids.includes(id)){assert.deepEqual(b,a,'unselected '+id);continue;}
   const old=oraclePitches(W,a),now=oraclePitches(N,b),shift=expect.shift(id,a,old);
   assert.equal(now.length,old.length);for(let i=0;i<old.length;i++)near(now[i]-old[i],shift,1e-8,'shift '+id);
   expect.identity?.(id,a,b);
  }
  if(changed)push(next);return {W,N};
 }
 for(let i=0;i<OPS;i++){
  const kind=pick(['gain','cents','cents','interval','ed','quantize','tempo','rhythm','root','detach','bind','undo','undo','redo','save','load','malformed','stale','badcmd','precision']);
  counts[kind]=(counts[kind]??0)+1;
  const snap=h.snapshot(),e0=effects,W=JSON.parse(cur);
  const all=W.music.events.flatMap(e=>oraclePitches(W,e)),lo=Math.min(...all),hi=Math.max(...all);
  const sel=IDS.filter(()=>random(2));if(!sel.length)sel.push(pick(IDS));
  if(kind==='gain'){
   const id=pick(IDS),amp=(1+random(8))/20,p=h.prepare({kind:'gain',ids:[id],amplitude:amp}),changed=h.commit(p),next=enc(),N=byId(JSON.parse(next)),B=byId(W);
   assert.equal(changed,B.get(id).amplitude!==amp);assert.equal(N.get(id).amplitude,amp);
   for(const x of IDS)if(x!==id)assert.deepEqual(N.get(x),B.get(x));else assert.deepEqual(N.get(x).pitch,B.get(x).pitch);
   if(changed){push(next);fx++;}
  }else if(kind==='cents'){
   let d=pick([-37.125,12.5,150,-150,.75,-386.3]);if(hi+d>cents(2000)||lo+d<cents(60))d=-d;
   const p=h.prepare(transformationCommand(snap,sel,{kind:'cents',cents:String(d)}).command);
   commitPitch(p,sel,{shift:()=>d,identity:(id,a,b)=>{assert.equal(b.pitch.kind,a.pitch.kind);if(a.pitch.kind==='anchored')assert.deepEqual(b.pitch.anchor,a.pitch.anchor);}});fx++;
  }else if(kind==='interval'||kind==='ed'){
   let t,draft;
   if(kind==='interval'){const up=hi<cents(1400)&&(lo<cents(90)||random(2));t=up?ratioKey(3,2):ratioKey(2,3);draft={kind:'interval',interval:up?'3/2':'2/3',convert:true};}
   else{let k=(1+random(3))*(random(2)?1:-1);if(hi+k*cents(3)/13>cents(1800)||lo+k*cents(3)/13<cents(60))k=-k;t=new Map([[3n,[BigInt(k),13n]]]);draft={kind:'ed',period:'3/1',divisions:'13',steps:String(k),convert:true};}
   const delta=keyCents(t),p=h.prepare(transformationCommand(snap,sel,draft).command);
   commitPitch(p,sel,{shift:()=>delta,identity:(id,a,b)=>{
    assert.equal(b.pitch.kind,a.pitch.kind,'absolute stays absolute');if(a.pitch.kind!=='anchored')return;
    const {rootId,key}=resolveAnchorKey(W,a.pitch.anchor);
    assert.deepEqual(b.pitch.anchor,{kind:'interval',rootId,interval:formatKey(addKey(key,t))},'exact composition '+id);
    assert.equal(b.pitch.displacementCents,a.pitch.displacementCents);assert.equal(b.pitch.knotIndex,a.pitch.knotIndex);assert.deepEqual(b.pitch.knots,a.pitch.knots);
   }});fx++;
  }else if(kind==='quantize'){
   targets();const anchorId=pick(sel),ev=byId(W).get(anchorId),knot=random(ev.pitch.knots.length),old=oraclePitches(W,ev)[knot];
   const p=h.prepare(transformationCommand(h.snapshot(),sel,{kind:'quantize',eventId:anchorId,knotIndex:String(knot)}).command);
   // Independent nearest logarithmic target (ties higher) across all periods of all targets.
   const cands=[];for(const t of ALL_TARGETS){const ref=W.pitchContext.references.find(r=>r.id===t.referenceId),base=anchorCents(W,{kind:'degree',...t,periodIndex:'0'}),per=keyCents(parseKey(ref.source.period));for(let k=-8;k<=8;k++)cands.push(base+k*per);}
   let best=null;for(const c of cands)if(best===null||Math.abs(c-old)<Math.abs(best-old)-1e-9||(Math.abs(Math.abs(c-old)-Math.abs(best-old))<=1e-9&&c>best))best=c;
   const delta=best-old;
   const {N}=commitPitch(p,sel,{shift:()=>delta,identity:(id,a,b)=>{assert.equal(b.pitch.kind,a.pitch.kind);if(a.pitch.kind==='anchored'){assert.deepEqual(b.pitch.anchor,a.pitch.anchor);assert.deepEqual(b.pitch.knots,a.pitch.knots);}}});
   near(oraclePitches(N,byId(N).get(anchorId))[knot],best,1e-8,'quantized onto target');
   if(h.snapshot().revision!==snap.revision)fx++;
  }else if(kind==='tempo'||kind==='rhythm'){
   const op=kind==='tempo'?{kind,tempoMap:pick(TEMPI)}:{kind,rhythm:pick(GRIDS)};
   const changed=h.commit(h.prepare(op)),next=enc(),N=JSON.parse(next);
   assert.equal(changed,next!==cur);assert.deepEqual(N.music.events,W.music.events,'native events untouched');assert.deepEqual(N.pitchContext,W.pitchContext);
   if(kind==='tempo'){assert.deepEqual(N.rhythm,W.rhythm);trajectorySamples+=trajectories(N,h);}else assert.deepEqual(N.music.tempoMap,W.music.tempoMap);
   if(changed){push(next);fx++;}
  }else if(kind==='root'){
   const oldHz=W.pitchContext.roots.find(r=>r.id==='R').hz,hz=oldHz===240?250:240,proposal=proposeTonalContext(snap.value.project.context,{kind:'root-hz',rootId:'R',hz});
   const affected=affectedDependencies(snap.value.project,proposal),modes=new Map(affected.map(a=>[a.eventId,pick(['preserve','follow'])]));
   if(affected.length)assert.throws(()=>dependencyOptions(snap.value.project,proposal,affected.slice(1).map(a=>({eventId:a.eventId,kind:'retain',mode:'follow'}))),/every affected/);
   unchanged(snap,e0,'incomplete dependency choices');
   const p=h.prepareReference(proposal.context,dependencyOptions(snap.value.project,proposal,affected.map(a=>({eventId:a.eventId,kind:'retain',mode:modes.get(a.eventId)}))));
   const changed=h.commit(p),next=enc(),N=JSON.parse(next),B=byId(W),A=byId(N);assert.equal(changed,true);
   for(const id of IDS){
    const a=B.get(id),b=A.get(id),onR=a.pitch.kind==='anchored'&&resolveAnchorKey(W,a.pitch.anchor).rootId==='R';
    assert.deepEqual(b.time,a.time);
    if(!onR){assert.deepEqual(b,a,'unaffected '+id);continue;}
    const shift=modes.get(id)==='follow'?cents(hz/oldHz):0,o=oraclePitches(W,a),n=oraclePitches(N,b);
    for(let k=0;k<o.length;k++)near(n[k]-o[k],shift,1e-8,'root '+modes.get(id)+' '+id);
    assert.deepEqual(b.pitch.anchor,a.pitch.anchor);
   }
   push(next);fx++;
  }else if(kind==='detach'||kind==='bind'){
   const B=byId(W),boundIds=IDS.filter(id=>B.get(id).pitch.kind==='anchored'),freeIds=IDS.filter(id=>B.get(id).pitch.kind==='absolute');
   if(kind==='detach'&&boundIds.length){
    const id=pick(boundIds),p=h.prepare({kind:'detach',ids:[id]});
    commitPitch(p,[id],{shift:()=>0,identity:(x,a,b)=>assert.equal(b.pitch.kind,'absolute')});fx++;
   }else if(kind==='bind'&&freeIds.length){
    const id=pick(freeIds),value=pick(['3/2','5/4','4/3']),root=pick(['R','S']);
    const p=h.prepare({kind:'bind',id,identity:m.intervalPitchIdentity(root,parseTonalInterval(value)),knotIndex:0,mode:'preserve'});
    commitPitch(p,[id],{shift:()=>0,identity:(x,a,b)=>{assert.equal(b.pitch.kind,'anchored');assert.equal(b.pitch.anchor.rootId,root);assert.equal(b.pitch.anchor.interval,formatKey(parseKey(m.intervalValueKey(parseTonalInterval(value)))));}});fx++;
   }else unchanged(snap,e0,'no eligible event');
  }else if(kind==='undo'){
   const ok=h.undo();assert.equal(ok,past.length>0);if(ok){future.push([cur,id]);[cur,id]=past.pop();rev++;fx++;}
  }else if(kind==='redo'){
   const ok=h.redo();assert.equal(ok,future.length>0);if(ok){past.push([cur,id]);[cur,id]=future.pop();rev++;fx++;}
  }else if(kind==='save'){
   const t=h.beginSave(),success=random(4)>0;assert.equal(h.completeSave(t,{success}),success);if(success){baseline=id;fx++;}
  }else if(kind==='load'){
   const target=pick(pool),dirty=id!==baseline,t=h.beginLoad(),c=h.prepareLoad(t,target);
   if(dirty&&random(2)){assert.throws(()=>h.commitLoad(c),{code:'DIRTY'});unchanged(snap,e0,'dirty load rejected');h.cancelLoad(c);}
   else{h.commitLoad(c,{discardDirty:true});fx++;cur=target;id=baseline=nextId++;past=[];future=[];rev++;assert.equal(enc(),target);}
  }else if(kind==='malformed'){
   const bad=JSON.parse(cur),mut=random(5),anch=bad.music.events.find(e=>e.pitch.kind==='anchored');
   if(mut===0||!anch)bad.music.events[0].time=null;
   else if(mut===1)anch.pitch.displacementCents=anch.pitch.displacementCents===0?1e-20:anch.pitch.displacementCents;
   else if(mut===2)anch.pitch.knots.reverse();
   else if(mut===3)bad.pitchContext.roots=[];
   else bad.music.events.push(bad.music.events[0]);
   const text=anch&&mut===1&&anch.pitch.displacementCents!==1e-20?'{':JSON.stringify(bad),t=h.beginLoad();
   assert.throws(()=>h.prepareLoad(t,text));assert.equal(h.cancelLoad(t),true);unchanged(snap,e0,'malformed load '+mut);
  }else if(kind==='stale'){
   const id=pick(IDS),op={kind:'gain',ids:[id],amplitude:.33},p=h.prepare(op),how=random(5);
   // Every branch invalidates the plan: settings revision, forged copy,
   // cross-session token, cancellation, or undo/redo ABA (same value, new revision).
   if(how===0){assert.equal(h.configure({pitchVisible:snap.settings.pitchVisible.length?'none':'all'}),true);fx++;}
   else if(how===1){assert.throws(()=>h.commit({...p}),{code:'STALE'});h.cancel(p);}
   else if(how===2){assert.throws(()=>other.commit(p),{code:'STALE'});h.cancel(p);}
   else if(how===3)assert.equal(h.cancel(p),true);
   else if(past.length){assert.equal(h.undo(),true);assert.equal(h.redo(),true);fx+=2;rev+=2;}
   else h.cancel(p);
   assert.throws(()=>h.commit(p),{code:'STALE'});assert.equal(enc(),cur,'stale plan has no musical effect');
  }else if(kind==='badcmd'){
   for(const bad of [{kind:'move',ids:IDS,deltaCents:50000},{kind:'gain',ids:['glide','glide'],amplitude:.4},{kind:'gain',ids:['free'],amplitude:2},{kind:'gain',ids:['missing'],amplitude:.1},{kind:'transpose',ids:['free'],interval:null},{kind:'quantize-pitch',ids:['free'],anchor:{eventId:'free',knotIndex:99}},{kind:'tempo',tempoMap:null},{kind:'unknown'}])assert.throws(()=>h.prepare(bad));
   assert.throws(()=>transformationCommand(snap,sel,{kind:'ed',period:'1/2',divisions:'12',steps:'1'}));
   assert.throws(()=>transformationCommand(snap,sel,{kind:'cents',cents:'NaN'}));
   unchanged(snap,e0,'malformed command');
  }else if(kind==='precision'){
   assert.throws(()=>h.prepare(transformationCommand(snap,sel,{kind:'cents',cents:'1e-20'}).command),/precision/);unchanged(snap,e0,'precision rejection');
  }
  // Global invariants: byte-exact model, history, baseline, effects, coordinator/oracle agreement.
  const s=h.snapshot(),now=JSON.parse(enc());
  assert.equal(enc(),cur,'model document '+i+' '+kind);assert.equal(s.revision,rev,'revision '+kind);assert.equal(s.dirty,id!==baseline,'dirty '+kind);
  assert.equal(s.canUndo,past.length>0);assert.equal(s.canRedo,future.length>0);assert.equal(effects,fx,"effects "+kind);
  for(const e of now.music.events){const n=music.realizeNativePitchContour(h.snapshot().value.project.events.find(x=>(x.id??x.event?.id)===e.id),s.value.project.context),c=(n.anchor==='seconds'?n.event:n).pitchCurve.map(k=>k.pitch),o=oraclePitches(now,e);for(let k=0;k<o.length;k++)near(c[k],o[k],1e-8,'coordinator vs oracle '+e.id);}
  if(i%250===249){
   queuePitchRecovery(h,recovery);assert.equal(await recovery.flush(),true);
   const reopened=await createTransactionalRecovery({store,nonce:()=>'r'+i,now:()=>43}),ticket=await reopened.read('current');reopened.dispose();assert.equal(encodePitchDocument(ticket.value),cur);assert.equal(ticket.dirty,id!==baseline);recoveryChecks++;
   assert.ok(music.toPitchContourAudioEvents(s.value.project).length>0);
  }
 }
 trajectorySamples+=trajectories(JSON.parse(cur),h);
 console.log('INTEGRATED_ORACLE '+JSON.stringify({operations:OPS,seed:'0x6a17',counts,trajectorySamples,recoveryChecks,effects,fx,revision:rev}));
 assert.ok(trajectorySamples>=2001*2);assert.equal(Object.keys(counts).length,18,'every operation kind exercised');
});
