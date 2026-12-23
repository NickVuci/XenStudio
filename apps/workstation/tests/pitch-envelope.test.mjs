// The project file's outer envelope, read strictly before anything is interpreted.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import {encodePitchContext,PitchPersistenceError} from '../../../packages/xen-music/index.mjs';
import {inspectPitchWorkstationEnvelope} from '../pitch-envelope.mjs';
const v=(n,d=1n)=>m.normalizeIntervalValue(m.makeRationalExpr(m.BigRational.from(n,d)));
const ed=(n,d,p=2n)=>m.powerIntervalValue(v(p),m.BigRational.from(n,d));
const rootHz=240;
const tune=m.createTuningReference({id:'historical',rootHz:432,period:v(2n),members:[{id:'a',interval:v(1n),label:''},{id:'b',interval:v(3n,2n)},{id:'c',interval:v(3n,2n),label:'alias'}]});
const live=m.createTuningReference({id:'live',rootHz,period:v(3n),members:[{id:'low',interval:v(1n)},{id:'hi',interval:ed(7n,13n,3n)}]});
const intervals=m.createExactScale({id:'explicit',period:v(2n),members:[{id:'minus',interval:v(3n,4n)},{id:'higher',interval:v(3n)},{id:'base',interval:v(3n,2n)}]});
const historical=m.createScaleFromTuning('selected',tune,['c','b','a']);
const generator=m.createGeneratorScale({id:'chain',period:v(3n),generator:ed(4n,12n,3n),seed:ed(1n,12n,3n),start:-3n,count:9});
const subgroup=m.createTemperamentSubgroup([v(2n),v(3n),v(5n)]);
const mapping=m.createRegularTemperamentMapping(subgroup,[[1n,1n,0n],[0n,1n,4n]]);
const tuning=m.createTemperamentGeneratorTuning(mapping,[v(2n),m.powerIntervalValue(v(5n),m.BigRational.from(1n,4n))]);
const tempered=m.createScaleFromTemperament({id:'meantone',period:v(2n),tuning,members:[{id:'just',interval:v(5n,4n)},{id:'pyth',interval:v(81n,64n)},{id:'root',interval:v(1n)}]});
const finite=m.createExactScale({id:'finite',period:null,members:[{id:'below',interval:v(2n,3n)},{id:'above',interval:v(3n,2n)}]});
const refs=[
 m.createTuningPitchReference('t',live,v(5n,4n)),
 m.createScalePitchReference('i',m.transposeExactScale(intervals,v(3n,2n)),rootHz),
 m.createScalePitchReference('h',historical,rootHz),
 m.createScalePitchReference('g',m.createExactScaleMode(m.transposeExactScale(generator,v(5n,4n)),generator.degrees[1].id),rootHz),
 m.createScalePitchReference('m',tempered,rootHz),
 m.createScalePitchReference('f',m.createExactScaleMode(finite,'above'),rootHz)
];
const context=m.createPitchIdentityContext([{id:'root',hz:rootHz},{id:'other',hz:rootHz}],m.createPitchReferenceCollection(refs),refs.map(r=>({referenceId:r.id,rootId:r.id==='f'?'other':'root'})).reverse());
const text=encodePitchContext(context);
const wire=()=>JSON.parse(text);
const clone=x=>JSON.parse(JSON.stringify(x));
function envelope(){
 return {format:'xen-workstation-project-v1',pitchContext:wire(),music:{format:'xen-music-contour-v1',tempoMap:{format:'xen-tempo-map-v1',startSeconds:'0/1',points:[{beat:'0/1',bpm:'60/1',interpolation:'linear-bpm'},{beat:'2/1',bpm:'120/1',interpolation:'step'}]},events:[
 {id:'glide',time:{kind:'beats',startBeat:'0/1',durationBeats:'2/1'},amplitude:.2,pitch:{kind:'anchored',anchor:{kind:'degree',referenceId:'t',memberId:'low',periodIndex:'-1'},knotIndex:1,displacementCents:12.5,knots:[{offsetBeats:'0/1',cents:-300},{offsetBeats:'1/1',cents:0}]}},
 {id:'free',time:{kind:'seconds',start:2,duration:1},amplitude:.2,pitch:{kind:'absolute',knots:[{offsetSeconds:0,pitch:10000}]}},
 {id:'symbolic',time:{kind:'seconds',start:3,duration:1},amplitude:.2,pitch:{kind:'anchored',anchor:{kind:'interval',rootId:'other',interval:'2:-1/1;3:1/1'},knotIndex:0,displacementCents:0,knots:[{offsetSeconds:0,cents:0}]}}]},
 rhythm:{format:'xen-rhythm-collection-v1',grids:[{id:'main',grid:{format:'xen-rhythm-reference-v1',period:'2/1',origin:'0/1',levels:[{id:'pulse',role:'pulse',parentId:null,steps:['1/1','1/1'],accents:null}]}}]}};
}
test('project envelope is strict wire inspection, not a playable or migrated document',()=>{
 const e=envelope(),r=inspectPitchWorkstationEnvelope(JSON.stringify(e));
 assert.equal(r.nativeValidationPending,true);assert.ok(Object.isFrozen(r.wire.music.events[0].pitch.knots[0]));
 assert.equal(encodePitchContext(r.context),text);assert.equal('reference' in r.wire,false);
 assert.equal(r.wire.music.events[0].pitch.anchor.periodIndex,'-1');
 const a=envelope();a.pitchContext=null;a.music.events=[a.music.events[1]];a.music.tempoMap=null;a.rhythm=null;
 assert.equal(inspectPitchWorkstationEnvelope(JSON.stringify(a)).context,null);
 for(const mutate of [x=>x.format='xen-workstation-v5',x=>x.music.format='xen-music-anchored',x=>x.music.events[0].pitch.anchor.memberId='missing',
 x=>x.music.events[0].pitch.anchor.periodIndex='-0',x=>x.music.events[0].pitch.knotIndex=0,x=>x.music.events[0].pitch.knots[0].anchor={kind:'degree'},
 x=>x.music.events[0].pitch.knots[0].offsetBeats='2/2',x=>x.music.events[0].time.startBeat='1/'+ '9'.repeat(2000),
 x=>x.music.events[2].pitch.anchor.interval='4:1/1',x=>x.music.tempoMap=null,x=>x.rhythm.grids[0].grid.levels[0].steps[0]='1/0',
 x=>x.music.events.push(x.music.events[0]),x=>x.music.events[1].pitch.anchor={},x=>x.reference={rootHz:220},x=>x.history=[]]){
  const bad=clone(e);mutate(bad);assert.throws(()=>inspectPitchWorkstationEnvelope(JSON.stringify(bad)),PitchPersistenceError);
 }
});
