import {createBeatEvent, createSecondsEvent, createPitchContourProject, reconstructPitchContour} from '../../../packages/xen-music/index.mjs';
import {degreePitchIdentity} from '../../../packages/xen-math/index.mjs';
import {createConstantTempoMap, createTempoMap, createReferenceCollection, createReferenceGrid, equalReferenceLevel} from '../../../packages/xen-rhythm/index.mjs';
import {createPitchDocument} from '../pitch-document.mjs';
import {proposeTonalContext} from '../tonal-reference.mjs';

const note = (id, start, duration, points, amplitude = .10) => createSecondsEvent({
  id, start, duration, amplitude,
  pitchCurve: points.map(([offsetSeconds, hz]) => ({offsetSeconds, pitch: 1200 * Math.log2(hz)}))
});
const pedal = () => note('pedal', 0, 4, [[0, 165]]);
const reply = () => note('reply', 1.2, 2.5, [[0, 330], [.6, 275], [1.6, 360]]);
const chord = () => [0, 7, 13].map((steps, index) =>
  note('chord-' + index, 0, 3, [[0, 240 * 2 ** (steps / 22)]], .075));

export const fixtures = {
  'pedal-v1': () => ({events: [pedal()]}),
  'answer-v1': () => ({events: [pedal(), reply()]}),
  'chord-22-v1': () => ({events: chord()}),
  'mixed-time-v1': () => ({
    tempoMap: createConstantTempoMap(120), events: [
      createBeatEvent({
        anchor: 'beats', id: 'beat', startBeat: '2/1', durationBeats: '2/1', amplitude: .1,
        pitchCurve: [{offsetBeats: '0/1', pitch: 9600}, {offsetBeats: '1/1', pitch: 9700}]
      }),
      note('clock', 1, 1, [[0, 220], [.5, 250]])
    ]
  }),
  'far-apart-v1': () => ({events: [pedal(), note('answer', 14, 1.5, [[0, 495]])]})
};

export function fixture(id) {
  const {rhythm, ...project} = fixtures[id]();
  return createPitchDocument({project: createPitchContourProject(project), rhythm});
}

function context(...specs) {
  return specs.reduce((prior, spec) => proposeTonalContext(prior, {kind:'create', spec}).context, null);
}
const equal = (referenceId, divisions, period = '2/1') => ({
  kind:'equal', referenceId, rootId:'R', rootHz:240, newRoot:true, period, divisions:String(divisions)
});
const ji = () => context({kind:'ratios', referenceId:'ji', rootId:'R', rootHz:240, newRoot:true, period:'2/1',
  members:'root 1/1\nthird 5/4\nalias 10/8\nfifth 3/2\nseventh 7/4'},
  {kind:'duplicate', referenceId:'independent', rootId:'S', rootHz:240, newRoot:true, source:'ji'});
const jiNotes = () => [240,300,360,420].map((hz, index) => note('harmony-' + index,.2 * index,2,[[0,hz]],.065));
const polyGrid = () => createReferenceCollection([
  {id:'additive',grid:createReferenceGrid({period:7,levels:[{id:'pulse',role:'pulse',steps:[2,2,3]}]})},
  {id:'triples',grid:createReferenceGrid({period:4,origin:'1/3',levels:[equalReferenceLevel(4,3)]})},
  {id:'quarters',grid:createReferenceGrid({period:4,levels:[equalReferenceLevel(4,4)]})}
]);
const tempoRamp = () => createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-bpm'},
  {beat:4,bpm:120,interpolation:'linear-period'},{beat:8,bpm:90,interpolation:'step'}]});
function mixedContour() {
  const references = ji();
  return {context:references, tempoMap:tempoRamp(), events:[
    reconstructPitchContour({anchor:'beats',id:'bound',startBeat:'1/3',durationBeats:'2/1',amplitude:.12,
      pitchAnchor:degreePitchIdentity({referenceId:'ji', memberId:'alias', periodIndex:0n}), knotIndex:1,
      displacementCents:0, offsets:[{offsetBeats:'0/1',cents:-120},{offsetBeats:'2/3',cents:0},{offsetBeats:'3/2',cents:190}]},references),
    ...jiNotes(), reply()
  ]};
}
Object.assign(fixtures, {
  'harmony-22-v1': () => ({context:context(equal('edo22',22),{
    kind:'mos',referenceId:'mos',rootId:'R',newRoot:false,period:'2/1',large:'5',small:'2',largeWeight:'4',smallWeight:'1',rotation:'0'
  }), events:[...chord(), reply()]}),
  'ji-texture-v1': mixedContour,
  'tritave-v1': () => ({context:context(equal('edt13',13,'3/1')),events:[
    ...[0,3,7,10,13].map((steps,index) => note('step-' + index,index*.56,.55,[[0,240*3**(steps/13)]])), pedal()
  ]}),
  'polymeter-v1': () => ({...mixedContour(), rhythm:polyGrid()}),
  'capacity-v1': () => ({...mixedContour(), rhythm:polyGrid(), events:Array.from({length:200},(_,i) => {
    const hz = 170 + i % 40 * 8, points = Array.from({length:10},(_,k) => [k*.05,hz * 2**(k/80)]);
    return note('voice-' + i,i*.15,.6,points,.03);
  })})
});
