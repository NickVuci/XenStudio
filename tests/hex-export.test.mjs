import test from 'node:test';
import assert from 'node:assert/strict';
import {hzToPitch} from 'xencore';
import {createHexLayout,hexLayouts,hexTuning,planRail} from 'xencore/project';
import {hexExport} from '../src/hex-export.mjs';

const hz=220,root=hzToPitch(hz);
const track=(tuning,period='2/1')=>hexTuning(planRail(null,{rootHz:hz,period,scale:null,tuning}).context.collection.references[0]);
function exported(t,config){
 const board=createHexLayout(t,{...config,root});
 const {file,fileName}=hexExport(board,{hz,config,tuningName:'Studio',layoutName:'Layout'});
 assert.match(fileName,/-HexBoard\.json$/);
 const {tuningBundle:bundle}=file,{tuning,layouts,scales}=bundle,layout=layouts[0];
 const ids=[bundle,...layouts,...scales].map(o=>o.objectIdHex);
 assert.equal(new Set(ids).size,ids.length);
 assert.ok(ids.every(id=>/^[a-f0-9]{32}$/.test(id)));
 assert.equal(bundle.activeLayoutIdHex,layout.objectIdHex);
 assert.equal(layout.deviceRotationSteps,config.deviceRotation);
 assert.equal(layout.layoutRotationSteps,0);assert.equal(layout.mirrorLeftRight||layout.mirrorUpDown,false);
 assert.equal(tuning.periodCents,Math.fround(t.period));
 assert.equal(tuning.cents.at(-1),tuning.periodCents);
 assert.equal(layout.buttonOverrides.length,140);
 const n=tuning.cycleLength,byIndex=new Map(board.keys.map(k=>[k.index,k]));
 for(const [i,b] of layout.buttonOverrides.entries()){
  const key=byIndex.get(i);
  assert.equal(b.buttonIndex,i);
  assert.equal(b.role,i%20===0?'command':key?'note':'unused');
  if(b.role==='unused')assert.equal(b.value,0);
  if(!key)continue;
  const period=Math.floor(b.stepsFromC/n),degree=b.stepsFromC-n*period;
  assert.equal(period,key.periodIndex);
  assert.ok(Math.abs(root+period*tuning.periodCents+(degree?tuning.cents[degree-1]:0)-key.pitch)<.001);
  assert.equal(b.saturation,key.degree?0:255);
  assert.ok(b.value>0&&b.value<=255);
 }
 return bundle;
}

test('a scale in 13 equal parts of 3/1 exports its own period, silent keys and optional extra notes',()=>{
 const t=track({family:'equal',divisions:13},'3/1');
 const config={style:'period',target:5,base:5,mode:1,rotation:4,flipHorizontal:true,deviceRotation:3,periodWrapping:false};
 const inside=exported(t,config),outside=exported(t,{...config,outside:true});
 assert.ok(inside.layouts[0].buttonOverrides.some(b=>b.role==='unused'));
 assert.equal(inside.activeScaleIdHex,inside.scales[1].objectIdHex);
 assert.equal(inside.tuning.cycleLength,5);
 assert.equal(outside.activeScaleIdHex,outside.scales[0].objectIdHex);
 assert.equal(outside.scales[1].includedDegrees.length,5);
 assert.ok(outside.tuning.cycleLength>5);
});

test('the original JI steps survive a shifted, turned and mirrored export',()=>{
 const t=track({family:'just',ratios:'1/1 9/8 5/4 3/2 7/4 11/6'});
 const bundle=exported(t,{style:'current',current:{...hexLayouts(t)[0],shift:-4},deviceRotation:1,rotation:3,flipVertical:true});
 assert.deepEqual(bundle.tuning.cents,[...t.cents.slice(1),t.period].map(Math.fround));
});
