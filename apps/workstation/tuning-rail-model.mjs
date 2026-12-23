// Pure model for the piano-roll tuning rail. The rail owns at most two tonal
// references, `tuning` and `scale`, bound to one stable root. Everything it
// needs to redisplay is derived from the document (member IDs and labels), so
// saved projects reopen with the same rail state. All changes are expressed as
// proposeTonalContext commands and committed through the coordinator.
import * as m from '../../packages/xen-math/index.mjs';
import {proposeTonalContext,parseTonalInterval} from './tonal-reference.mjs';
const freeze=Object.freeze;
export const RAIL_TUNING='tuning',RAIL_SCALE='scale';
export const MAX_RAIL_NOTES=512;

// ---- Presets -------------------------------------------------------------
export const PERIOD_PRESETS=freeze([
 freeze({id:'octave',label:'Octave',ratio:'2/1'}),
 freeze({id:'tritave',label:'Tritave',ratio:'3/1'}),
 freeze({id:'fifth',label:'Fifth',ratio:'3/2'})
]);
export const EDO_CHIPS=freeze([5,7,10,12,15,16,17,19,22,24,26,31,34,41,53,72]);
export const JI_PRESETS=freeze([
 freeze({id:'5-limit',label:'5-limit chromatic (12)',ratios:'1/1 16/15 9/8 6/5 5/4 4/3 45/32 3/2 8/5 5/3 9/5 15/8'}),
 freeze({id:'pythagorean',label:'Pythagorean (12)',ratios:'1/1 256/243 9/8 32/27 81/64 4/3 729/512 3/2 128/81 27/16 16/9 243/128'}),
 freeze({id:'7-limit',label:'7-limit chromatic (12)',ratios:'1/1 15/14 8/7 6/5 5/4 4/3 7/5 3/2 8/5 5/3 7/4 15/8'}),
 freeze({id:'harmonics-8',label:'Harmonics 8–16 (8)',ratios:'8/8 9/8 10/8 11/8 12/8 13/8 14/8 15/8'}),
 freeze({id:'harmonics-16',label:'Harmonics 16–32 (16)',ratios:Array.from({length:16},(_,i)=>(16+i)+'/16').join(' ')}),
 freeze({id:'subharmonics-8',label:'Subharmonics 8–16 (8)',ratios:'16/16 16/15 16/14 16/13 16/12 16/11 16/10 16/9'}),
 freeze({id:'bohlen-pierce',label:'Bohlen–Pierce (13, tritave)',period:'3/1',ratios:'1/1 27/25 25/21 9/7 7/5 75/49 5/3 9/5 49/25 15/7 7/3 63/25 25/9'})
]);
// Generators are exact: rational, or fractional prime exponents written as key:.
export const TEMPERAMENT_PRESETS=freeze([
 freeze({id:'meantone-quarter',label:'Meantone · ¼-comma',generator:'5^(1/4)',count:12,down:3}),
 freeze({id:'meantone-third',label:'Meantone · ⅓-comma',generator:'(10/3)^(1/3)',count:12,down:3}),
 freeze({id:'pythagorean',label:'Pythagorean · pure fifth',generator:'3/2',count:12,down:3}),
 freeze({id:'superpyth',label:'Superpyth · 22-EDO fifth',generator:'2^(13/22)',count:12,down:3}),
 freeze({id:'mavila',label:'Mavila · 16-EDO fifth',generator:'2^(9/16)',count:9,down:4}),
 freeze({id:'porcupine',label:'Porcupine · 22-EDO 3rd step',generator:'2^(3/22)',count:8,down:0}),
 freeze({id:'orwell',label:'Orwell · 31-EDO 7th step',generator:'2^(7/31)',count:9,down:0}),
 freeze({id:'magic',label:'Magic · 19-EDO 6th step',generator:'2^(6/19)',count:10,down:0})
]);
export function presetMappingKey(id){
 if(!TEMPERAMENT_PRESETS.some(p=>p.id===id)||id==='pythagorean')return '';
 return id.startsWith('meantone-')?'meantone':id;
}
export const NAMED_SCALES_12=freeze([
 freeze({id:'major',label:'Major',steps:[0,2,4,5,7,9,11]}),
 freeze({id:'minor',label:'Natural minor',steps:[0,2,3,5,7,8,10]}),
 freeze({id:'harmonic-minor',label:'Harmonic minor',steps:[0,2,3,5,7,8,11]}),
 freeze({id:'melodic-minor',label:'Melodic minor',steps:[0,2,3,5,7,9,11]}),
 freeze({id:'dorian',label:'Dorian',steps:[0,2,3,5,7,9,10]}),
 freeze({id:'mixolydian',label:'Mixolydian',steps:[0,2,4,5,7,9,10]}),
 freeze({id:'major-pentatonic',label:'Major pentatonic',steps:[0,2,4,7,9]}),
 freeze({id:'minor-pentatonic',label:'Minor pentatonic',steps:[0,3,5,7,10]}),
 freeze({id:'blues',label:'Blues',steps:[0,3,5,6,7,10]}),
 freeze({id:'whole-tone',label:'Whole tone',steps:[0,2,4,6,8,10]})
]);
const MOS_NAMES={'5L 2s':'diatonic','2L 5s':'antidiatonic','2L 3s':'pentic','3L 2s':'antipentic','5L 3s':'oneirotonic','4L 3s':'smitonic','3L 4s':'mosh','3L 5s':'checkertonic','7L 5s':'chromatic'};
const DIATONIC_MODES={LLLsLLs:'Lydian',LLsLLLs:'Ionian',LLsLLsL:'Mixolydian',LsLLLsL:'Dorian',LsLLsLL:'Aeolian',sLLLsLL:'Phrygian',sLLsLLL:'Locrian'};
export const NOTE_NAMES=freeze(['C','C♯','D','E♭','E','F','F♯','G','A♭','A','B♭','B']);

// ---- Small helpers -------------------------------------------------------
const gcd=(a,b)=>{while(b){[a,b]=[b,a%b];}return a;};
export function centsOf(interval){return m.evaluateIntervalValueCents(interval);}
export function noteToHz(note,octave){return 440*2**((note+12*(octave+1)-69)/12);}
export function nearestNote(hz){
 const midi=69+12*Math.log2(hz/440),n=Math.round(midi);
 return freeze({note:((n%12)+12)%12,octave:Math.floor(n/12)-1,cents:(midi-n)*100});
}
export function noteLabel(hz){
 if(!(hz>0))return '';const n=nearestNote(hz),off=Math.round(n.cents);
 return NOTE_NAMES[n.note]+n.octave+(off?(off>0?' +':' −')+Math.abs(off)+'¢':'');
}
export function periodName(text){
 const p=PERIOD_PRESETS.find(x=>x.ratio===text);return p?p.label:text;
}
function edSuffix(periodText){return periodText==='2/1'?'EDO':periodText==='3/1'?'EDT':periodText==='3/2'?'EDF':'ED('+periodText+')';}
export function periodText(interval){return formatInterval(interval);}
export function ratioText(interval){
 try{const r=m.intervalValueToRational(interval);return String(r.num)+'/'+String(r.den);}catch{return null;}
}
function parseRatioList(text){
 const items=String(text).split(/[\s,]+/).filter(Boolean);
 if(!items.length)throw RangeError('Enter at least one ratio, e.g. 1/1 5/4 3/2.');
 if(items.length>MAX_RAIL_NOTES)throw RangeError('At most '+MAX_RAIL_NOTES+' notes.');
 return items.map(s=>{try{return parseTonalInterval(s);}catch(e){throw RangeError('“'+s+'” is not an exact ratio.');}});
}
function reduceUnique(intervals,period){
 const seen=new Map();
 for(const value of intervals){
  const r=m.reduceIntervalValueToPeriod(value,period).remainder,key=m.intervalValueKey(r);
  if(!seen.has(key))seen.set(key,r);
 }
 return [...seen.values()].sort((a,b)=>m.compareIntervalValues(a,b));
}
// Exact interval text: ratios (5/4), powers (5^(1/4), (10/3)^(1/3), 2^(7/12)),
// products of those with * or ·, or the canonical key: form.
export const parseIntervalText=m.parseExactInterval;
export const formatInterval=m.formatExactInterval;
// Text proposeTonalContext accepts for the same exact value.
export function specText(interval){return ratioText(interval)??'key:'+m.intervalValueKey(interval);}
export function parsePeriod(text){
 const s=String(text??'').trim();if(!s)throw RangeError('Enter a period, e.g. 2/1.');
 let p;try{p=parseIntervalText(s);}catch(e){throw RangeError('Period: '+e.message);}
 if(m.compareIntervalValues(p,m.parseIntervalValueKey(''))<=0)throw RangeError('Period must be larger than 1/1.');
 return p;
}

// ---- Tuning recognition ---------------------------------------------------
// Rail tunings are recognised from member identities: step-k (equal division),
// j<k> (just intonation, label = ratio) and g-<n>/g-neg-<n> (generator chain).
// Validated reference objects are immutable. Guide labels may request this
// description many times per frame; exact reconstruction must run only once
// per reference identity, and replacements get their own cache entry.
const tuningDescriptions=new WeakMap();
export function describeTuning(ref){
 if(!ref||ref.source.kind!=='tuning')return null;
 if(!Object.isFrozen(ref)||!Object.isFrozen(ref.members))return describeUncachedTuning(ref);
 if(tuningDescriptions.has(ref))return tuningDescriptions.get(ref);
 const description=describeUncachedTuning(ref);
 tuningDescriptions.set(ref,description);
 return description;
}
function describeUncachedTuning(ref){
 const members=ref.members,n=members.length,pText=ref.period?periodText(ref.period):'';
 const d=m.divisionConstruction(ref.source.tuning);
 if(d&&(d.division.family!=='ED'||d.division.direction!=='ascending'||!ref.period)){
  const {family,direction,divisions}=d.division;
  return freeze({family:'division',size:n,period:pText,divisions,direction,label:divisions+' '+family+' · '+direction,division:family});
 }
 // Legacy projects used step IDs for OD and UD too. Prove the grid before naming it.
 if(ref.period&&members.every((x,i)=>x.id==='step-'+i&&m.equalIntervalValues(x.interval,m.powerIntervalValue(ref.period,m.BigRational.from(BigInt(i),BigInt(n)))))){
  return freeze({family:'equal',size:n,period:pText,divisions:n,label:n+'-'+edSuffix(pText),stepCents:centsOf(ref.period)/n});
 }
 if(members.length&&members.every(x=>/^g-(?:neg-)?\d+$/.test(x.id))){
  const exps=members.map(x=>(x.id.startsWith('g-neg-')?-1:1)*Number(x.id.replace(/^g-(?:neg-)?/,'')));
  let count=n,down=Math.max(0,-Math.min(...exps)),generatorValue=null;
  const stored=members.find(x=>x.label?.startsWith('rail-generator:'));
  const chain=members.every((x,i)=>x===ref.source.tuning.members[i])?m.chainConstruction(ref.source.tuning):undefined;
  if(chain){generatorValue=chain.generator;count=chain.count;down=chain.down;}
  else if(stored){
   // Legacy projects kept the unreduced generator in a member label.
   const match=/^rail-generator:(\d+):(\d+):(.*)$/.exec(stored.label);
   if(match)try{
    const c=Number(match[1]),d=Number(match[2]),g=m.parseIntervalValueKey(match[3]);
    if(!ref.period||!Number.isSafeInteger(c)||c<1||c>MAX_RAIL_NOTES||!Number.isSafeInteger(d)||d<0||d>=c)throw RangeError('Invalid generator metadata');
    const candidate=generatorMembers(ref.period,g,c,d);
    const existing=new Map(members.map(x=>[x.id,m.intervalValueKey(x.interval)]));
    if(candidate.length!==n||!candidate.every(x=>existing.get(x.id)===m.intervalValueKey(x.interval)))throw RangeError('Generator metadata does not match the tuning');
    generatorValue=g;count=c;down=d;
   }catch{/* Invalid metadata is not a licence to substitute a different generator. */}
  }else{
   // Legacy documents encode reduced generator powers, not the original period
   // displacement. Recover the canonical representative when a unit power exists.
   const one=members.find(x=>x.id==='g-1'),minusOne=members.find(x=>x.id==='g-neg-1');
   if(one)generatorValue=one.interval;
   else if(minusOne){
    const inverse=m.parseIntervalValueKey(m.intervalValueKey(minusOne.interval).split(';').filter(Boolean).map(term=>{
     const [prime,exponent]=term.split(':'),[num,den]=exponent.split('/');
     return prime+':'+String(-BigInt(num))+'/'+den;
    }).join(';'));
    generatorValue=ref.period?m.reduceIntervalValueToPeriod(inverse,ref.period).remainder:inverse;
   }
  }
  const generator=generatorValue?formatInterval(generatorValue):null;
  const preset=TEMPERAMENT_PRESETS.find(p=>generatorValue&&normalizeIntervalText(p.generator)===m.intervalValueKey(generatorValue));
  const mapping=chain?.mapping;
  const mappingKey=mapping?m.TEMPERAMENT_CATALOG.find(item=>
   item.basis.length===mapping.subgroup.dimension&&
   item.basis.every((prime,i)=>m.intervalValueKey(mapping.subgroup.basis[i])===prime+':1/1')&&
   item.mapping.every((row,i)=>row.every((x,j)=>mapping.matrix[i][j]===x)))?.key:'';
  if(mapping&&!mappingKey)return null; // A custom map needs the full reference editor.
  return freeze({family:'temperament',mappingKey,mapping:chain?.mapping,size:n,period:pText,generator:preset?preset.generator:generator,count,down,
   preset:preset?.id??'',label:(preset?preset.label.split(' · ')[0]:'Generator chain')+' · '+n});
 }
 if(members.some(x=>x.interval.terms.some(t=>t.exponent.den!==1n)))return null;
 const ratios=members.map(x=>x.label??ratioText(x.interval)??('key:'+m.intervalValueKey(x.interval)));
 const preset=JI_PRESETS.find(p=>{try{const list=reduceUnique(parseRatioList(p.ratios),ref.period??parsePeriod(p.period??'2/1'));return list.length===n&&list.every((v,i)=>m.intervalValueKey(v)===m.intervalValueKey(members[i].interval));}catch{return false;}});
 return freeze({family:'just',size:n,period:pText,ratios:ratios.join(' '),preset:preset?.id??'',label:(preset?preset.label.replace(/ \(.*\)$/,''):'Just intonation')+' · '+n});
}
function normalizeIntervalText(t){try{return m.intervalValueKey(parseIntervalText(t));}catch{return t;}}

// ---- MOS -----------------------------------------------------------------
// Every coprime aL bs pattern (5–12 notes) that an N-note equal division can
// realise with integer steps L > s ≥ 1. Several hardnesses may exist.
export function mosOptions(n){
 const out=[];
 if(!Number.isSafeInteger(n)||n<5)return freeze(out);
 for(let size=5;size<=Math.min(12,n-1);size++)for(let a=1;a<size;a++){
  const b=size-a;if(gcd(a,b)!==1)continue;
  for(const {L,s} of m.mosEmbeddings(a,b,n)){
   const notation=a+'L '+b+'s';
   out.push(freeze({id:a+'-'+b+'-'+L+'-'+s,a,b,L,s,notation,name:MOS_NAMES[notation]??'',label:notation+(MOS_NAMES[notation]?' '+MOS_NAMES[notation]:'')+' · L'+L+' s'+s}));
  }
 }
 return freeze(out);
}
export function mosModes(a,b){
 return freeze(m.mosBrightness(m.createMosPattern(a,b)).map(({mode,rotation})=>{
  const steps=mode.degrees.map(d=>d.outgoing).join('');
  return freeze({rotation,steps,label:(a===5&&b===2?DIATONIC_MODES[steps]+' · ':'')+steps});
 }));
}
export function mosIndices(a,b,L,s,rotation){
 const steps=m.rotateMosPattern(m.createMosPattern(a,b),rotation).degrees.map(d=>d.outgoing==='L'?L:s);
 const out=[0];for(const step of steps.slice(0,-1))out.push(out.at(-1)+step);return out;
}
// Best hardness for a pattern in N: closest to the basic 2:1 ratio.
export function bestMos(n,a,b){
 let best=null;for(const o of mosOptions(n))if(o.a===a&&o.b===b){const d=Math.abs(Math.log(o.L/o.s/2));if(!best||d<best.d)best={o,d};}
 return best?.o??null;
}

// ---- Scale specifications ------------------------------------------------
// {kind:'mos',a,b,L,s,rotation} | {kind:'named',id} | {kind:'custom',indices}
export function scaleIndices(spec,tuning){
 if(!spec||!tuning)return null;
 const n=tuning.size;
 if(spec.kind==='mos'){
  if(tuning.family!=='equal')return null;
  const fit=spec.L*spec.a+spec.s*spec.b===n?spec:bestMos(n,spec.a,spec.b);
  return fit?mosIndices(spec.a,spec.b,fit.L,fit.s,spec.rotation??0):null;
 }
 if(spec.kind==='named'){
  const named=NAMED_SCALES_12.find(x=>x.id===spec.id);if(!named)return null;
  return n===12?[...named.steps]:proportional(named.steps,12,n);
 }
 if(spec.kind==='custom')return spec.indices.filter(i=>Number.isSafeInteger(i)&&i>=0&&i<n);
 return null;
}
function proportional(indices,from,to){return [...new Set(indices.map(i=>Math.round(i*to/from)%to))].sort((a,b)=>a-b);}
// Carry a scale to a new tuning: MOS patterns re-fit, named scales re-map, and
// arbitrary selections scale proportionally to the nearest degree.
export function carryScale(spec,oldTuning,newTuning){
 if(!spec||!newTuning)return null;
 if(spec.kind==='custom'&&oldTuning&&oldTuning.size!==newTuning.size)return {kind:'custom',indices:proportional(spec.indices,oldTuning.size,newTuning.size)};
 if(spec.kind==='mos'&&newTuning.family!=='equal'){
  const idx=oldTuning?scaleIndices(spec,oldTuning):null;return idx?{kind:'custom',indices:proportional(idx,oldTuning.size,newTuning.size)}:null;
 }
 if(spec.kind==='mos'){const fit=bestMos(newTuning.size,spec.a,spec.b);return fit?{...spec,L:fit.L,s:fit.s}:null;}
 return spec;
}
// Recognise a saved selection so the rail can show its name again.
export function recognizeScale(indices,tuning){
 if(!indices||!tuning)return null;
 const key=indices.join(',');
 if(tuning.family==='equal')for(const o of mosOptions(tuning.size))for(const mode of mosModes(o.a,o.b))
  if(mosIndices(o.a,o.b,o.L,o.s,mode.rotation).join(',')===key)return freeze({kind:'mos',a:o.a,b:o.b,L:o.L,s:o.s,rotation:mode.rotation});
 if(tuning.size===12){const named=NAMED_SCALES_12.find(x=>x.steps.join(',')===key);if(named)return freeze({kind:'named',id:named.id});}
 return freeze({kind:'custom',indices:[...indices]});
}
export function scaleLabel(spec){
 if(!spec)return 'All notes';
 if(spec.kind==='named')return NAMED_SCALES_12.find(x=>x.id===spec.id)?.label??'Scale';
 if(spec.kind==='mos'){
  const notation=spec.a+'L '+spec.b+'s',modes=mosModes(spec.a,spec.b),mode=modes.find(x=>x.rotation===spec.rotation);
  const name=spec.a===5&&spec.b===2&&mode?DIATONIC_MODES[mode.steps]:MOS_NAMES[notation];
  return name?name[0].toUpperCase()+name.slice(1)+' ('+notation+')':notation;
 }
 return spec.indices.length+'-note scale';
}

// ---- Reading the document ------------------------------------------------
export function readRail(context){
 const refs=context?.collection.references??[];
 const tuningRef=refs.find(r=>r.id===RAIL_TUNING)??null,scaleRef=refs.find(r=>r.id===RAIL_SCALE)??null;
 const binding=id=>context?.bindings.find(b=>b.referenceId===id)?.rootId;
 // The rail's root is the one its tuning is bound to; other roots are never touched.
 const rootId=tuningRef?binding(RAIL_TUNING):null;
 const root=context?.roots.find(r=>r.id===rootId)??null;
 const described=describeTuning(tuningRef);
 const tuning=described?.family==='division'?null:described;
 let indices=null;
 if(tuning&&scaleRef){
  const order=new Map(tuningRef.members.map((x,i)=>[x.id,i]));
  const found=scaleRef.members.map(x=>order.get(x.id));
  if(found.every(i=>i!==undefined))indices=[...new Set(found)].sort((a,b)=>a-b);
 }
 const others=refs.filter(r=>r.id!==RAIL_TUNING&&r.id!==RAIL_SCALE).length;
 return freeze({root,rootId:root?.id??null,tuningRef,scaleRef,tuning,scaleIndices:indices,
  scale:recognizeScale(indices,tuning),foreignTuning:!!tuningRef&&!tuning,foreignScale:!!scaleRef&&!indices,others});
}

// ---- Building commands ---------------------------------------------------
function freshRootId(context){const ids=new Set(context?.roots.map(r=>r.id)??[]);let i=1;while(ids.has('R'+i))i++;return 'R'+i;}
function generatorMembers(period,generator,count,down){
 const chain=m.createGeneratorScale({id:RAIL_TUNING,period,generator,seed:m.parseIntervalValueKey(''),start:BigInt(-down),count});
 const seen=new Set(),members=[];
 for(const d of chain.degrees){const key=m.intervalValueKey(d.interval);if(seen.has(key))continue;seen.add(key);members.push(d);}
 return members;
}
export function tuningSpec(tuning,period,rootChoice,referenceId=RAIL_TUNING){
 const base={referenceId,...rootChoice};
 if(tuning.family==='equal'){
  const n=Number(tuning.divisions);if(!Number.isSafeInteger(n)||n<1||n>MAX_RAIL_NOTES)throw RangeError('Divisions must be a whole number from 1 to '+MAX_RAIL_NOTES+'.');
  return {...base,kind:'equal',period:specText(period),divisions:String(n)};
 }
 if(tuning.family==='just'){
  const values=reduceUnique(parseRatioList(tuning.ratios),period);
  const rows=values.map((v,i)=>{const r=ratioText(v);return 'j'+i+' '+(r??'key:'+m.intervalValueKey(v))+(r?' '+r:'');});
  return {...base,kind:'ratios',period:specText(period),members:rows.join('\n')};
 }
 if(tuning.family==='temperament'){
  const count=Number(tuning.count),down=Number(tuning.down);
  if(!Number.isSafeInteger(count)||count<1||count>MAX_RAIL_NOTES)throw RangeError('Note count must be 1–'+MAX_RAIL_NOTES+'.');
  if(!Number.isSafeInteger(down)||down<0||down>=count)throw RangeError('Generators below root must be 0–'+(count-1)+'.');
  let generator;try{generator=parseIntervalText(tuning.generator);}catch(e){throw RangeError('Generator: '+e.message);}
  return {...base,kind:'chain',period:specText(period),generator:specText(generator),count:String(count),down:String(down),mappingKey:tuning.mappingKey??''};
 }
 throw RangeError('Unknown tuning family.');
}
// target: {rootHz, period:text, tuning:{family,...}|null, scale:spec|null}
export function planRail(context,target){
 const now=readRail(context),commands=[];
 const rootHz=Number(target.rootHz);
 if(!(rootHz>=15&&rootHz<=16000))throw RangeError('Root must be between 15 and 16000 Hz.');
 let ctx=context,retain=new Set(),added=[];
 const run=cmd=>{const p=proposeTonalContext(ctx,cmd);ctx=p.context;for(const id of p.options.retainReferenceIds)retain.add(id);added.push(...p.added);commands.push(cmd);};
 if(!target.tuning){
  if(now.scaleRef)run({kind:'remove-reference',referenceId:RAIL_SCALE});
  if(now.tuningRef)run({kind:'remove-reference',referenceId:RAIL_TUNING});
  if(now.root&&!ctx.bindings.some(b=>b.rootId===now.root.id))run({kind:'remove-root',rootId:now.root.id});
 }else{
  const period=parsePeriod(target.period);
  if(now.root&&now.root.hz!==rootHz)run({kind:'root-hz',rootId:now.root.id,hz:rootHz});
  const rootChoice=now.root?{newRoot:false,rootId:now.root.id}:{newRoot:true,rootId:freshRootId(context),rootHz};
  const spec=tuningSpec(target.tuning,period,rootChoice);
  const sameTuning=now.tuningRef&&same(now.tuningRef,spec,period);
  if(!sameTuning){
   // A scale embeds its source; remove it first so a replaced tuning never
   // leaves a stale scale, then rebuild it below.
   if(now.scaleRef)run({kind:'remove-reference',referenceId:RAIL_SCALE});
   if(now.tuningRef&&now.tuningRef.source.kind==='tuning'&&(context.bindings.find(b=>b.referenceId===RAIL_TUNING)?.rootId===spec.rootId))run({kind:'replace',continuity:true,spec});
   else{if(now.tuningRef)run({kind:'remove-reference',referenceId:RAIL_TUNING});run({kind:'create',spec});}
  }
  const tuningRef=ctx.collection.references.find(r=>r.id===RAIL_TUNING),info=describeTuning(tuningRef);
  // Keep a chosen scale meaningful when the tuning underneath changes size or kind.
  const scale=!sameTuning&&now.tuning&&(now.tuning.size!==info.size||now.tuning.family!==info.family)?carryScale(target.scale,now.tuning,info):target.scale;
  const indices=scaleIndices(scale,info);
  const hadScale=ctx.collection.references.some(r=>r.id===RAIL_SCALE);
  if(indices&&indices.length&&indices.length<info.size){
   const memberIds=indices.map(i=>tuningRef.members[i].id).join(' ');
   const current=hadScale?ctx.collection.references.find(r=>r.id===RAIL_SCALE).members.map(x=>x.id).join(' '):null;
   if(current!==memberIds){
    const s={referenceId:RAIL_SCALE,kind:'scale',newRoot:false,rootId:ctx.bindings.find(b=>b.referenceId===RAIL_TUNING).rootId,source:RAIL_TUNING,memberIds};
    if(scale?.kind==='mos'){
     const fit=scale.a*scale.L+scale.b*scale.s===info.size?scale:bestMos(info.size,scale.a,scale.b);
     Object.assign(s,{kind:'mos-selection',large:String(scale.a),small:String(scale.b),largeWeight:String(fit.L),smallWeight:String(fit.s),rotation:String(scale.rotation??0)});
    }
    run(hadScale?{kind:'replace',continuity:true,spec:s}:{kind:'create',spec:s});
    // Removing the embedded source temporarily does not destroy a surviving scale's
    // nominal identity. The dependency evaluator separately checks each member.
    if(!hadScale&&now.scaleRef?.source.kind==='scale'&&!now.foreignScale&&retain.has(RAIL_TUNING)&&
       context.bindings.find(b=>b.referenceId===RAIL_SCALE)?.rootId===s.rootId)retain.add(RAIL_SCALE);
   }
  }else if(hadScale)run({kind:'remove-reference',referenceId:RAIL_SCALE});
 }
 if(!commands.length)return null;
 const before=new Set(context?.collection.references.map(r=>r.id)??[]),after=new Set(ctx.collection.references.map(r=>r.id));
 const retainIds=[...retain].filter(id=>before.has(id)&&after.has(id));
 return freeze({context:ctx,options:freeze({retainReferenceIds:freeze(retainIds)}),added:freeze(added.filter(id=>after.has(id)&&!retain.has(id))),commands:freeze(commands)});
}
function same(ref,spec,period){
 // Compare by rebuilding the candidate; equal member keys and period mean no-op.
 try{
  const p=proposeTonalContext(null,{kind:'create',spec:{...spec,newRoot:true,rootId:'cmp',rootHz:440}});
  const c=p.context.collection.references[0];
  if(spec.kind==='chain'){
   const a=m.chainConstruction(ref.source.tuning),b=m.chainConstruction(c.source.tuning);
   if(!a||!b||a.count!==b.count||a.down!==b.down||!m.equalIntervalValues(a.generator,b.generator)||
      (!!a.mapping!==!!b.mapping)||a.mapping&&(a.mapping.matrix.some((row,i)=>row.some((x,j)=>x!==b.mapping.matrix[i][j]))||!m.mappingsEquivalent(a.mapping,b.mapping)))return false;
  }
  return m.intervalValueKey(ref.period??m.parseIntervalValueKey(''))===m.intervalValueKey(period)&&c.members.length===ref.members.length&&
   c.members.every((x,i)=>x.id===ref.members[i].id&&m.intervalValueKey(x.interval)===m.intervalValueKey(ref.members[i].interval)&&
    (!x.label?.startsWith('rail-generator:')||x.label===ref.members[i].label));
 }catch{return false;}
}

// ---- Display -------------------------------------------------------------
// Visible and snap-target members: the scale if present, else the tuning.
// Members of references the rail does not own are left as they are.
export function railSelection(context,settings){
 const r=readRail(context),own=new Set([RAIL_TUNING,RAIL_SCALE]);
 const active=r.scaleRef??r.tuningRef,pairs=active?active.members.map(x=>({referenceId:active.id,memberId:x.id})):[];
 const keep=list=>list.filter(p=>!own.has(p.referenceId)).map(p=>({referenceId:p.referenceId,memberId:p.memberId}));
 const pitchTargets=[...keep(settings.pitchTargets),...pairs];
 return {pitchVisible:[...keep(settings.pitchVisible),...pairs],pitchTargets,
  ...(!active&&!pitchTargets.length&&settings.snapSource==='tonal'?{snapSource:'off'}:{})};
}
// A member's own label. Generator chains once kept their metadata in one.
export function memberLabel(member){
 return member?.label&&!member.label.startsWith('rail-generator:')?member.label:null;
}
// A label that is a note name in some notation, not the member's ratio.
export function memberName(member){
 const label=memberLabel(member);return label&&!/^\d+\/\d+$/.test(label)?label:null;
}
// The name of the pitch target a note is bound to. A rail scale takes its names
// from the rail tuning. Null for free and interval pitch, and unnamed members.
export function anchorName(context,anchor){
 if(anchor?.kind!=='degree')return null;
 const {referenceId,memberId}=anchor.position,id=referenceId===RAIL_SCALE?RAIL_TUNING:referenceId;
 return memberName(context?.collection.references.find(r=>r.id===id)?.members.find(x=>x.id===memberId));
}
// Gutter label for a guide member of any tuning: its own label if it has one,
// else the step as i\N for equal divisions (with the period when it is not 2/1),
// otherwise the degree number. Null for non-tuning references.
export function guideLabelFor(context,member){
 const own=member.referenceId===RAIL_TUNING||member.referenceId===RAIL_SCALE;
 const ref=context?.collection.references.find(r=>r.id===(own?RAIL_TUNING:member.referenceId));if(!ref)return null;
 const info=describeTuning(ref);if(!info)return null;
 const index=ref.members.findIndex(x=>x.id===member.memberId);if(index<0)return null;
 const text=memberLabel(ref.members[index])??(info.family==='division'?info.division+' '+(info.direction==='descending'?'−':'')+member.memberId.slice(5)+'/'+info.divisions:info.family==='equal'?index+'\\'+info.divisions+(info.period&&info.period!=='2/1'?'<'+info.period+'>':''):
  String(index));
 return {text,index,root:index===0,family:info.family,referenceId:ref.id,...(memberName(ref.members[index])?{named:true}:{})};
}
// The rail's equal tuning, and its scale when only some steps are named, with a
// label on each named step. Returns a new context for a new project; labels do
// not change any interval or identity.
export function nameRailMembers(context,labels){
 const {tuningRef,scaleRef,root}=readRail(context);
 const members=tuningRef.members.map((x,i)=>labels.has(i)?{id:x.id,interval:x.interval,label:labels.get(i)}:x);
 const tuning=m.createTuningReference({id:tuningRef.source.tuning.id,rootHz:root.hz,period:tuningRef.period,members});
 const refs=[m.createTuningPitchReference(RAIL_TUNING,tuning,tuningRef.origin)];
 if(scaleRef)refs.push(m.createScalePitchReference(RAIL_SCALE,m.createScaleFromTuning(RAIL_SCALE,tuning,scaleRef.members.map(x=>x.id)),root.hz));
 return m.createPitchIdentityContext(context.roots,m.createPitchReferenceCollection(refs),refs.map(r=>({referenceId:r.id,rootId:root.id})));
}

// ---- Extra tuning guides (Guides panel) -----------------------------------
// An additional tuning drawn alongside the rail's own. It is an ordinary
// reference with a fresh ID (edo19, just1 …) on the rail's root (or the first
// root, or a new root at C4), so the rail and its scale are never touched.
export function planExtraTuning(context,{family,value,period:periodText}){
 const period=parsePeriod(periodText);
 const tuning=family==='equal'?{family,divisions:String(value).trim()}:family==='just'?{family,ratios:String(value)}:null;
 if(!tuning)throw RangeError('Choose equal divisions or just ratios.');
 const ids=new Set(context?.collection.references.map(r=>r.id)??[]);
 const base=family==='equal'?'edo'+tuning.divisions.replace(/[^0-9]/g,''):'just';
 let id=base,i=2;if(family==='just'){id='just1';i=2;while(ids.has(id))id='just'+(i++);}else while(ids.has(id))id=base+'-'+(i++);
 const railRoot=readRail(context).rootId,root=railRoot??context?.roots[0]?.id??null;
 const rootChoice=root?{newRoot:false,rootId:root}:{newRoot:true,rootId:freshRootId(context),rootHz:noteToHz(0,4)};
 const spec=tuningSpec(tuning,period,rootChoice,id);
 const p=proposeTonalContext(context,{kind:'create',spec});
 const ref=p.context.collection.references.find(r=>r.id===id);
 return freeze({context:p.context,options:p.options,referenceId:id,pairs:freeze(ref.members.map(x=>({referenceId:id,memberId:x.id})))});
}
