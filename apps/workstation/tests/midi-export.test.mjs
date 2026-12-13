// B.08.1 MIDI export. The files are read back with an independent Standard
// MIDI File and zip reader written here, not with the exporter's own writer.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as music from '../../../packages/xen-music/index.mjs';
import * as rhythm from '../../../packages/xen-rhythm/index.mjs';
import * as m from '../../../packages/xen-math/index.mjs';
import {createPitchDocument,decodePitchDocument,encodePitchDocument} from '../pitch-document.mjs';
import {planRail} from '../tuning-rail-model.mjs';
import {presetGrid} from '../rhythm-rail-model.mjs';
import {parseTonalInterval} from '../tonal-reference.mjs';
import * as D from '../sound-document.mjs';
import {instantiate} from '../../../packages/xen-audio/instruments.mjs';
import {bankEntry} from '../../../packages/xen-audio/synthesis.mjs';
const getPreset=id=>bankEntry(id).preset;
import {exportMidi,midiAvailability,describeReport,PPQ} from '../midi-export.mjs';

import {readSmf,notesOf,rpns,secondsAt,readZip} from './midi-reader.mjs';
const midiOf=n=>n.key+((n.bend-8192)/8192)*n.range;
const hzToMidi=hz=>69+12*Math.log2(hz/440);
const cents=hz=>1200*Math.log2(hz);

// ---- Fixtures -----------------------------------------------------------------
const tone=(id,start,duration,hz,amp=.1)=>music.createSecondsEvent({id,start,duration,amplitude:amp,pitchCurve:[{offsetSeconds:0,pitch:cents(hz)}]});
const doc=(events,{context=null,tempoMap=null,rhythm:r=null,sound=null}={})=>
 decodePitchDocument(encodePitchDocument(createPitchDocument({project:music.createPitchContourProject({context,tempoMap,events}),rhythm:r,sound})));

test('MPE: zone set-up, exact microtonal pitch and seconds at 120 BPM',()=>{
 const d=doc([tone('a',.5,1,220),tone('b',.5,1,220*2**(7/22)),tone('c',2,.5,440*2**(1/31))]);
 const out=exportMidi(d,{mode:'mpe'});
 assert.equal(out.download.name,'xen-workstation-mpe.mid');
 const smf=readSmf(out.download.bytes);
 assert.equal(smf.format,1);assert.equal(smf.division,PPQ);assert.equal(smf.tracks.length,2);
 const conductor=smf.tracks[0],t=smf.tracks[1];
 assert.deepEqual(conductor.filter(e=>e.meta===81).map(e=>e.data),[[7,161,32]],'one 500000 µs tempo');
 const r=rpns(t);
 assert.deepEqual(r.find(x=>x.ch===0),{ch:0,msb:0,lsb:6,value:15},'MPE Configuration Message: lower zone, 15 members');
 for(let ch=1;ch<=15;ch++)assert.deepEqual(r.find(x=>x.ch===ch),{ch,msb:0,lsb:0,value:48},'member channel bend range');
 const notes=notesOf(t).map(n=>({...n,range:48}));
 assert.equal(notes.length,3);
 const a=notes.find(n=>n.on===960&&n.key===57),b=notes.find(n=>n.on===960&&n!==a),c=notes.find(n=>n.on===3840);
 assert.equal(a.off,2880);assert.equal(a.bend,8192);
 assert.notEqual(a.ch,b.ch,'simultaneous notes take separate member channels');
 assert(Math.abs(midiOf(b)-hzToMidi(220*2**(7/22)))*100<.3,'22-EDO step within 0.3 cents');
 assert(Math.abs(midiOf(c)-hzToMidi(440*2**(1/31)))*100<.3,'31-EDO step within 0.3 cents');
 for(const n of notes)assert(n.ch>=1&&n.ch<=15);
});

test('MPE glide: bends follow a linear-in-cents curve and stay on the note channel',()=>{
 const glide=music.createSecondsEvent({id:'g',start:0,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:cents(220)},{offsetSeconds:1,pitch:cents(330)}]});
 const out=exportMidi(doc([glide]),{mode:'mpe'});
 const t=readSmf(out.download.bytes).tracks[1],bends=t.filter(e=>e.type===224);
 const n=notesOf(t)[0];
 const values=bends.map(e=>e.d1|e.d2<<7);
 assert(bends.length>=50,'at least one bend every 20 ms');
 assert(bends.every(e=>e.ch===n.ch));
 for(let i=1;i<values.length;i++)assert(values[i]>values[i-1],'monotonic rise');
 assert(Math.abs(n.key+(values.at(-1)-8192)/8192*48-hzToMidi(330))*100<.3,'glide ends on 330 Hz');
 assert.equal(out.report.glides,1);
});

test('Tempo map: ramps become stepped tempo events that keep clock time; beats land on ticks; metre becomes a time signature',()=>{
 const tempoMap=rhythm.createTempoMap({points:[{beat:0,bpm:60,interpolation:'linear-period'},{beat:8,bpm:180,interpolation:'step'},{beat:12,bpm:180,interpolation:'linear-bpm'},{beat:16,bpm:90,interpolation:'step'}]});
 const beat=(id,b,len,hz)=>music.createBeatEvent({anchor:'beats',id,startBeat:b,durationBeats:len,amplitude:.1,pitchCurve:[{offsetBeats:'0/1',pitch:cents(hz)}]});
 const events=[beat('b0','0/1','1/1',220),beat('b1','7/2','1/2',247),beat('b2','10/1','2/1',262),beat('b3','29/2','1/3',294),tone('s',3.25,.5,330)];
 const grids=rhythm.createReferenceCollection([{id:'main',grid:presetGrid('7/8','none')}]);
 const d=doc(events,{tempoMap,rhythm:grids});
 const out=exportMidi(d,{mode:'split'});
 const smf=readSmf(out.download.bytes),conductor=smf.tracks[0];
 assert.deepEqual(conductor.find(e=>e.meta===88).data,[7,3,24,8],'7/8');
 assert(conductor.filter(e=>e.meta===81).length>200,'ramps are stepped');
 const notes=smf.tracks.slice(1).flatMap(notesOf);
 const realized=music.realizePitchContourProject(d.project).events;
 for(const [id,b] of [['b0',0],['b1',3.5],['b2',10],['b3',14.5]]){
  const n=notes.find(x=>x.on===Math.round(b*PPQ));assert(n,id+' starts exactly on its beat');
  const r=realized.find(e=>e.id===id);
  assert(Math.abs(secondsAt(conductor,n.on,PPQ)-r.start)<.002,id+' plays at its clock time');
  assert(Math.abs(secondsAt(conductor,n.off,PPQ)-(r.start+r.duration))<.002,id+' ends at its clock time');
 }
 const s=notes.find(x=>Math.abs(secondsAt(conductor,x.on,PPQ)-3.25)<.002);assert(s,'seconds-anchored note keeps its clock time');
 assert.equal(out.report.signature,'7/8');assert.equal(out.report.steppedTempo,true);
});

test('Split tracks: one voice per track, no overlaps, its own channel and bend range',()=>{
 const chord=[220,275,330,385].map((hz,i)=>tone('c'+i,0,2,hz));
 const out=exportMidi(doc([...chord,tone('m',2,1,440),tone('n',2.5,1,495)]),{mode:'split'});
 const smf=readSmf(out.download.bytes);
 assert.equal(smf.tracks.length,1+4);assert.equal(out.report.voices,4);
 smf.tracks.slice(1).forEach((t,v)=>{
  const ns=notesOf(t);ns.slice(1).forEach((n,i)=>assert(n.on>=ns[i].off,'voice is monophonic'));
  assert(ns.every(n=>n.ch===v));assert.equal(rpns(t)[0].value,2,'default ±2 semitones');
  for(const n of ns)assert(Math.abs(n.bend-8192)<=4096,'within half a semitone after centring');
 });
 const all=smf.tracks.slice(1).flatMap(notesOf).map(n=>({...n,range:2}));
 for(const hz of [220,275,330,385])assert(all.some(n=>Math.abs(midiOf(n)-hzToMidi(hz))*100<.02),hz+' Hz exact at ±2');
});

test('Bend range exceeded is reported; MPE overflow spills to another track',()=>{
 const wide=music.createSecondsEvent({id:'w',start:0,duration:1,amplitude:.1,pitchCurve:[{offsetSeconds:0,pitch:cents(200)},{offsetSeconds:1,pitch:cents(800)}]});
 const r1=exportMidi(doc([wide]),{mode:'split'}).report;
 assert.equal(r1.bendClamped,1);assert.equal(r1.bendNeeded,13,'24 semitones about a whole-number key needs 12.35');
 assert.match(describeReport(r1),/exceed the bend range \(needs ±13\)/);
 const many=Array.from({length:17},(_,i)=>tone('x'+i,0,1,200+i*20));
 const out=exportMidi(doc(many),{mode:'mpe'}),smf=readSmf(out.download.bytes);
 assert.equal(out.report.stolen,0,'no note is cut short');assert.equal(out.report.mpeOverflow,1);
 assert.deepEqual(smf.tracks.slice(1).map(t=>notesOf(t).length),[15,2],'17 simultaneous notes spill onto a second MPE track');
 for(const t of smf.tracks.slice(1))assert.deepEqual(rpns(t).find(x=>x.ch===0),{ch:0,msb:0,lsb:6,value:15},'each overflow track is its own MPE zone');
 assert.match(describeReport(out.report),/1 extra MPE track/);
});

test('Instruments become separate tracks',()=>{
 const events=[tone('a',0,1,220),tone('b',0,1,330),tone('c',1,1,440)];
 const reed=instantiate(getPreset('xs.reed'),{instanceId:'reed'}),soft=instantiate(getPreset('xs.soft-sine'),{instanceId:'soft'});
 let sound=D.setDefaultInstrument(D.addInstrument(D.addInstrument(D.emptySound(),reed),soft),'reed');
 sound=D.assignInstrument(sound,['c'],'soft');
 const smf=readSmf(exportMidi(doc(events,{sound}),{mode:'mpe'}).download.bytes);
 const names=smf.tracks.slice(1).map(t=>new TextDecoder().decode(Uint8Array.from(t.find(e=>e.meta===3).data)));
 assert.deepEqual(names,['Reed (MPE)','Soft sine (MPE)']);
 assert.deepEqual(smf.tracks.slice(1).map(t=>notesOf(t).length),[2,1]);
});

test('Tuning files: 13-EDT keys are consecutive degrees; .scl, .kbm and .tun agree with the sounding pitches',()=>{
 const context=planRail(null,{rootHz:146.832,period:'3/1',tuning:{family:'equal',divisions:'13'},scale:null}).context;
 const deg=(k,o=0)=>m.degreePitchIdentity({referenceId:'tuning',memberId:'step-'+k,periodIndex:BigInt(o)});
 const bound=(id,t,k,o)=>music.reconstructPitchContour({anchor:'seconds',id,start:t,duration:.5,amplitude:.1,pitchAnchor:deg(k,o),knotIndex:0,displacementCents:0,offsets:[{offsetSeconds:0,cents:0}]},context);
 const free=tone('off',3,.5,300);
 const d=doc([bound('a',0,0,0),bound('b',.5,6,0),bound('c',1,10,0),bound('d',1.5,0,1),bound('e',2,12,-1),free],{context});
 assert.equal(midiAvailability(d).tuning,null);
 const out=exportMidi(d,{mode:'tuning'});
 assert.equal(out.download.name,'xen-workstation-tuning.zip');
 const files=readZip(out.download.bytes);
 assert.deepEqual(Object.keys(files).sort(),['README.txt','xen-workstation.kbm','xen-workstation.mid','xen-workstation.scl','xen-workstation.tun']);
 const scl=new TextDecoder().decode(files['xen-workstation.scl']).split('\n').filter(l=>!l.startsWith('!'));
 assert.equal(Number(scl[1]),13);assert.equal(scl[14].trim(),'3/1');
 assert(Math.abs(Number(scl[2])-1200*Math.log2(3)/13)<1e-5);
 const kbm=new TextDecoder().decode(files['xen-workstation.kbm']).split('\n').filter(l=>!l.startsWith('!'));
 const refKey=out.report.refKey;assert.equal(kbm[0],'13');assert.equal(Number(kbm[3]),refKey);assert.equal(Number(kbm[5]),146.832);
 const notes=notesOf(readSmf(files['xen-workstation.mid']).tracks[1]);
 assert.deepEqual(notes.map(n=>n.key-refKey),[0,6,10,13,-1,8],'degree, then period × 13; 300 Hz rounds to step 8');
 assert(notes.every(n=>n.bend===8192),'no pitch bend in tuning mode');
 const tun=new TextDecoder().decode(files['xen-workstation.tun']);
 const exact=new Map([...tun.split('[Exact Tuning]')[1].matchAll(/note (\d+) = ([-\d.]+)/g)].map(x=>[Number(x[1]),Number(x[2])]));
 const base=440*2**(-69/12);
 for(const [id,hz] of [['a',146.832],['b',146.832*3**(6/13)],['d',146.832*3],['e',146.832*3**(12/13)/3]]){
  const n=notes[['a','b','c','d','e'].indexOf(id)];assert(Math.abs(base*2**(exact.get(n.key)/1200)-hz)<1e-3,id+' key sounds at its pitch');
 }
 assert.equal(out.report.approximated,1,'the unbound 300 Hz note is reported');
 assert.match(describeReport(out.report),/1 note is not on the tuning/);
});

test('Availability: tuning mode needs the tuning panel; empty projects are refused',()=>{
 assert.match(midiAvailability(doc([tone('a',0,1,220)])).tuning,/tuning panel/);
 assert.throws(()=>exportMidi(doc([]),{mode:'mpe'}),/no notes/);
 assert.throws(()=>exportMidi(doc([tone('a',0,1,220)]),{mode:'mpe',bendRange:7}),/bend range/);
});
