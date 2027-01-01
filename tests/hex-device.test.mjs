// A real HexBoard: the messages to and from it, the colours of its lights, and connecting (src/hex-device.mjs, hex-lights.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import {BUTTONS,DARK,createHexDevice,enterMessage,exitMessage,lightOf,lightsMessage,readKey,readKnob} from '../src/hex-device.mjs';
import {hexLights} from '../src/hex-lights.mjs';
import {plugIn,shownBy} from './support/hexboard.mjs';

const far=(a,b)=>Math.hypot(...a.map((x,i)=>x-b[i])),strength=rgb=>Math.max(...rgb);
/** A board that is plugged in, and what the app is told about it. */
function plugged(options={}){
 const board=plugIn(),keys=[],turns=[],told=[];
 const device=createHexDevice({request:board.request,settle:0,pace:0,onKey:(...k)=>keys.push(k.slice(0,2)),onKnob:k=>turns.push(k),onStatus:(state,detail)=>told.push([state,detail]),...options});
 return {board,device,keys,turns,told,states:()=>told.map(([s])=>s).join(' ')};
}

test('messages are the ones that the firmware knows',()=>{
 assert.deepEqual(enterMessage('XenStudio'),[0xf0,0x7d,1,...'XenStudio'].map(x=>typeof x==='string'?x.charCodeAt(0):x).concat(0xf7));
 assert.deepEqual(exitMessage(),[0xf0,0x7d,2,0xf7]);
 assert.deepEqual(lightsMessage([[1,{h:10,s:20,v:30}],[130,{h:1,s:2,v:3}]]),[0xf0,0x7d,3,0,1,10,20,30,1,2,1,2,3,0xf7]);
 assert.throws(()=>enterMessage('a name that is far too long'),/20 plain letters/);assert.throws(()=>enterMessage('ünï'),/plain letters/);
 assert.throws(()=>lightsMessage([[140,DARK]]),/no key 140/);assert.throws(()=>lightsMessage([[0,{h:0,s:0,v:128}]]),/does not fit/);
});

test('keys come as notes, 100 to a channel, and the knob as its own message',()=>{
 assert.deepEqual(readKey([0x90,65,127]),{index:65,down:true});assert.deepEqual(readKey([0x91,30,100]),{index:130,down:true});
 assert.deepEqual(readKey([0x80,65,0]),{index:65,down:false});assert.deepEqual(readKey([0x90,65,0]),{index:65,down:false},'a note with no velocity is let go');
 for(const other of [[0x91,40,127],[0x93,60,127],[0xb0,1,2],[0x90,65],[],null,undefined])assert.equal(readKey(other),null);
 assert.deepEqual([1,2,3,4,9].map(what=>readKnob([0xf0,0x7d,6,what,0xf7])),['up','down','press','release',null]);
 for(const other of [[0xf0,0x7d,5,1,0xf7],[0xf0,0x7e,6,1,0xf7],[0x90,65,127],null])assert.equal(readKnob(other),null);
});

test('a colour comes out of the board as it was meant',()=>{
 for(const hex of ['#ff0000','#ff1020','#ff8c00','#ffc400','#d2ff00','#00d264','#1e4bff','#b032ff','#ff1eb4','#ffffff','#808080'])for(const level of [1,.55,.2]){
  const channels=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)),high=Math.max(...channels),light=lightOf(hex,level),shown=shownBy(light);
  // The channels keep their proportions, once the gamma has been through them.
  const wanted=channels.map(c=>(c/high)**2.6*high*level);for(const [i,x] of shown.entries())assert.ok(Math.abs(x-wanted[i])<=12,hex+' at '+level+': '+shown+' for '+wanted.map(Math.round));
  assert.ok(light.h>0&&light.h<127,'the firmware reads outside its table at hue 0');
 }
 assert.deepEqual(shownBy(DARK),[0,0,0]);
});

test('it finds the board among other devices and takes it over',async()=>{
 const {board,device,states,told}=plugged();assert.equal(device.connected,false);assert.equal(device.show(new Map([[1,DARK]])),0,'nothing goes out before');
 assert.equal(await device.connect(),true);assert.equal(states(),'connecting connected');assert.equal(told[1][1].name,'HexBoard');assert.equal(board.host,'XenStudio');
 assert.equal(await device.connect(),true);assert.equal(board.messages.length,1,'connecting again does nothing');
});

test('its keys and knob are heard until it is given back',async()=>{
 const {board,device,keys,turns,states}=plugged();await device.connect();
 board.key(65);board.key(131);board.key(65,false);board.hear([0xb0,1,2]);board.knob('press');board.knob('release');
 assert.deepEqual(keys,[[65,true],[131,true],[65,false]]);assert.deepEqual(turns,['press','release']);
 device.show(new Map([[7,lightOf('#ffffff')]]));assert.ok(strength(shownBy(board.lights[7]))>250);
 device.disconnect();assert.equal(board.host,null);assert.equal(states(),'connecting connected disconnected');assert.ok(board.lights.every(l=>strength(shownBy(l))===0));
 const off=board.messages.at(-2);assert.equal(off.bytes[2],3,'its lights go out before it is given back');
 board.key(3);assert.equal(keys.length,3);device.disconnect();assert.equal(states(),'connecting connected disconnected');
 assert.equal(await device.connect(),true,'and it can be taken again');
});

test('holding the knob for five seconds takes the board back',async()=>{
 const {board,device,turns,told}=plugged();await device.connect();const press=(what,at)=>board.hear([0xf0,0x7d,6,what,0xf7],at);
 press(3,1000);press(4,5800);assert.equal(device.connected,true,'letting go before that is a long press');
 const sent=board.messages.length;press(3,10000);press(4,15001);assert.equal(device.connected,false);assert.deepEqual(told.at(-1),['disconnected',{reason:'knob'}]);assert.equal(board.messages.length,sent,'it has left already');
 board.key(5);assert.deepEqual(turns,['press','release','press','release']);
});

test('only lights that change are sent, a few at a time',async()=>{
 const {board,device}=plugged({chunk:32,pace:4});await device.connect();board.messages.length=0;
 const all=new Map(Array.from({length:BUTTONS},(_,i)=>[i,lightOf('#1e4bff',.5)]));
 assert.equal(device.show(all),BUTTONS);assert.deepEqual(board.messages.map(m=>(m.bytes.length-4)/5),[32,32,32,32,12]);
 assert.equal(board.messages[0].at,undefined);const times=board.messages.slice(1).map(m=>m.at);assert.ok(times.every((t,i)=>!i||Math.abs(t-times[i-1]-4)<1e-6),'and 4 ms apart');
 assert.equal(device.show(all),0);all.set(40,lightOf('#ffffff'));assert.equal(device.show(all),1);assert.deepEqual(board.lights[40],lightOf('#ffffff'));
 // One that went missing is mended.
 Object.assign(board.lights[9],{h:0,s:0,v:0});device.show(all,{force:true});assert.deepEqual(board.lights[9],all.get(9));
});

test('what goes wrong is said in words, and it can be tried again',async()=>{
 const none=plugged();none.board.trouble='missing';assert.equal(await none.device.connect(),false);assert.equal(none.device.state,'error');assert.match(none.told.at(-1)[1].message,/No HexBoard found\. These are there: Some Keyboard\./);
 none.board.trouble=null;assert.equal(await none.device.connect(),true);
 for(const [trouble,words] of [['refused',/did not allow MIDI \(Permission denied\)\. Allow/],['broken',/MIDI did not start \(Platform dependent initialization failed\)\. Restart/],['busy',/did not open \(The port is in use\)\. Another program/]]){
  const {board,device,told}=plugged();board.trouble=trouble;assert.equal(await device.connect(),false);assert.equal(device.state,'error');assert.match(told.at(-1)[1].message,words);assert.equal(board.messages.length,0);
 }
 const without=plugged({request:()=>globalThis.navigator.requestMIDIAccess({sysex:true})});assert.equal(await without.device.connect(),false);assert.match(without.told.at(-1)[1].message,/no MIDI\. Use Chrome or Edge/);
});

test('pulling the cable is noticed, and so is stopping half way',async()=>{
 const {board,device,told}=plugged();await device.connect();board.unplug();
 assert.deepEqual(told.at(-1),['disconnected',{reason:'unplugged'}]);assert.equal(told.length,3,'once, though two ports went');assert.equal(device.show(new Map([[1,lightOf('#ffffff')]])),0);
 const early=plugged({settle:20}),done=early.device.connect();await new Promise(r=>setTimeout(r,5));early.device.disconnect();assert.equal(await done,false);assert.equal(early.board.host,null);assert.equal(early.device.connected,false);
});

test('the page that connects last has the board alone',async()=>{
 // Two pages with one board between them. What one says on the channel, the other hears a moment later.
 const board=plugIn(),pages=[{},{}],told=[[],[]],keys=[[],[]];pages.forEach((p,i)=>p.postMessage=data=>setTimeout(()=>pages[1-i].onmessage?.({data})));
 const [one,two]=pages.map((page,i)=>createHexDevice({request:board.request,settle:5,pace:0,pages:page,onStatus:(...a)=>told[i].push(a),onKey:index=>keys[i].push(index)}));
 assert.equal(await one.connect(),true);one.show(new Map([[5,lightOf('#ffffff')]]));assert.equal(await two.connect(),true);
 assert.deepEqual([one.connected,two.connected],[false,true]);assert.deepEqual(told[0].at(-1),['disconnected',{reason:'elsewhere'}]);assert.ok(board.host,'it is not given back');
 const before=board.messages.length;assert.equal(one.show(new Map([[5,lightOf('#ff0000')]]),{force:true}),0);one.disconnect();assert.equal(board.messages.length,before,'and the first says nothing more');
 assert.equal(await one.connect(),true);await new Promise(r=>setTimeout(r,5));assert.deepEqual([one.connected,two.connected],[true,false],'it can be fetched back');one.disconnect();
});
test('a new light is never overtaken by an old one that is still on its way',async()=>{
 const {board,device}=plugged({pace:4});await device.connect();board.messages.length=0;
 const all=hex=>new Map(Array.from({length:BUTTONS},(_,i)=>[i,lightOf(hex)]));device.show(all('#ffffff'),{force:true});device.show(new Map([[139,lightOf('#ff0000')]]));device.show(new Map([[138,lightOf('#0000ff')]]));
 const now=performance.now(),times=board.messages.map(m=>m.at??0);assert.ok(times.every((t,i)=>!i||t>times[i-1]),times.join(' '));assert.ok(times.at(-1)-now<40,'and soon');
 await new Promise(r=>setTimeout(r,40));board.messages.length=0;device.show(new Map([[139,lightOf('#ffffff')]]));assert.equal(board.messages[0].at,undefined,'at once when nothing is on its way');
});

// ---- What the lights show ---------------------------------------------------------------------
// Ten keys: the tonic twice, then two in each of the four layers.
const keys=[0,0,5,6,12,13,20,21,28,29].map((degree,i)=>({index:i+1,degree,memberId:'d'+degree,layer:i<2?0:(i>>1)-1}));
const at=(lights,index,dimmer)=>shownBy(lights.get(index),dimmer);

test('at rest, the first notes are brightest and the tonic is gold',()=>{
 const lights=hexLights({keys});assert.equal(lights.size,BUTTONS);
 for(const dimmer of [255,110]){   // at full, and at the board's usual setting
  const [r,g,b]=at(lights,1,dimmer);assert.ok(r>g&&g>4*b,'gold: '+[r,g,b]);
  const layers=[3,5,7,9].map(i=>at(lights,i,dimmer));for(const l of layers)assert.ok(new Set(l).size===1,'white: '+l);
  for(let i=1;i<4;i++)assert.ok(layers[i][0]<=layers[i-1][0],'dimmer and dimmer: '+layers.map(l=>l[0]));assert.ok(layers[2][0]>0||dimmer<255);
 }
 assert.deepEqual(lights.get(0),DARK,'a command button');assert.deepEqual(lights.get(50),DARK,'a key without a note');
 assert.deepEqual(hexLights({keys,outside:new Set(['d6'])}).get(4),DARK,'a step that is not in the scale');
 assert.ok([...hexLights({keys:[]}).values()].every(l=>l===DARK));
});

test('notes have the colour of their track, and leave the rest of the board as it is',()=>{
 const rest=hexLights({keys}),note=voice=>hexLights({keys},[{kind:'now',voice,key:4},{kind:'part',voice,key:4},{kind:'part',voice,key:6}]),one=note(2);
 // To play now, and later on the screen: bright, and dimmer.
 for(const dimmer of [255,110]){const [now,later]=[4,6].map(i=>strength(at(one,i,dimmer)));assert.ok(now>3*later&&later>0,[now,later].join(' '));}
 for(const i of [4,6]){const [r,g,b]=at(one,i);assert.ok(g>3*Math.max(r,b),'in its colour: '+[r,g,b]);}
 for(const kind of ['now','part','chosen','chord','aim','down'])for(const held of [new Set(),new Set([4])]){
  const lit=hexLights({keys},[{kind,voice:2,key:4}],{held});for(const [index,l] of rest)if(index===4)assert.notDeepEqual(l,lit.get(4),kind);else assert.deepEqual(lit.get(index),l,kind+' leaves key '+index);
 }
 const colours=[1,2,3,4,5,6].map(v=>at(note(v),4,110)),chosen=at(hexLights({keys},[{kind:'chosen',key:4}]),4,110),all=[...colours,chosen,at(rest,1,110)];
 for(let i=0;i<all.length;i++)for(let j=0;j<i;j++)assert.ok(far(all[i],all[j])>5,'colours '+i+' and '+j+' can be told apart at the usual brightness: '+all[i]+' / '+all[j]);
});

test('a key that is down is white, whatever sounds, and everything can be turned down',()=>{
 const mark={kind:'now',voice:1,key:4},lights=hexLights({keys},[{kind:'down',key:3},mark],{held:new Set([3,60])});
 assert.deepEqual(lights.get(3),lightOf('#ffffff'));assert.deepEqual(lights.get(60),DARK,'but not one without a note');
 assert.deepEqual(hexLights({keys},[mark],{held:new Set([4])}).get(4),lightOf('#ffffff'));
 const low=hexLights({keys},[mark],{brightness:.3});for(const i of [1,3,4]){const high=hexLights({keys},[mark]);assert.ok(strength(at(low,i))<=strength(at(high,i))*.36+1);}
});
