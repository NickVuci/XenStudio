// The companion app reads the same tuningBundle.v2 as Temperament Lab. The
// button map is already turned and mirrored. Only the physical orientation
// travels as a rotation, so the firmware never transforms a pitch twice.
import {hexBoardMap} from 'xencore/project';
import {keyColour} from './hex-lights.mjs';
import {hsvOf} from './hex-device.mjs';

const id=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
const ascii=s=>s.normalize('NFKD').replace(/[–−—·]/g,'-').replace(/[^ -~]/g,'').trim();
const menu=s=>ascii(s).slice(0,19).trim()||'XenStudio';

export function hexExport(board,{tuningName,layoutName,hz,config}){
 const {cents,steps,target,base}=hexBoardMap(board),cycleLength=cents.length;
 const all=Array.from({length:cycleLength},(_,i)=>i),byIndex=new Map(board.keys.map(k=>[k.index,k]));
 const buttonOverrides=steps.map((step,buttonIndex)=>{
  if(buttonIndex%20===0)return {buttonIndex,role:'command'};
  const key=byIndex.get(buttonIndex);
  if(!key)return {buttonIndex,role:'unused',stepsFromC:0,hueTenthDegrees:0,saturation:0,value:0};
  const {hue,saturation,value}=hsvOf(...keyColour(key));
  return {buttonIndex,role:'note',stepsFromC:step,hueTenthDegrees:Math.round(hue*10)%3600,
   saturation:Math.round(255*saturation),value:Math.round(255*value)};
 });
 const mode=config.style==='current'?'':' mode '+(config.mode+1);
 const title=tuningName+' ['+target.length+']'+mode+' · '+layoutName;
 const layout={objectIdHex:id(),name:menu(layoutName),centerButton:board.center,centerStepsFromC:0,acrossSteps:0,upRightSteps:0,
  deviceRotationSteps:config.deviceRotation,layoutRotationSteps:0,mirrorLeftRight:false,mirrorUpDown:false,buttonOverrides,offGridOverrides:[],chordActions:[]};
 const scales=[{objectIdHex:id(),name:'All Notes',includedDegrees:all},
  {objectIdHex:id(),name:menu('Target '+target.length+mode),includedDegrees:target}];
 if(base.length)scales.push({objectIdHex:id(),name:menu('Base '+base.length+(base.includes(0)?'':' + root')),includedDegrees:[...new Set([0,...base])]});
 const tuningBundle={objectIdHex:id(),folderPath:'/XenStudio',tuning:{
  kind:'scala',name:menu(tuningName+' ['+target.length+']'),description:title,cents,periodCents:cents.at(-1),cycleLength,
  referenceDegree:0,defaultKeyDegree:0,referenceMidiNote:Math.min(127,Math.max(0,Math.round(69+12*Math.log2(hz/440)))),
  referenceHz:Math.fround(hz),keyLabels:all.map(i=>target.includes(i)?String(target.indexOf(i)):'+')
 },palette:{defaultColorMode:1,degreeColors:[]},layouts:[layout],activeLayoutIdHex:layout.objectIdHex,scales,
 activeScaleIdHex:scales[!board.wrapping&&config.outside?0:1].objectIdHex};
 const fileName=ascii(title).replace(/[^a-zA-Z0-9]+/g,'-').replace(/^-|-$/g,'')+'-HexBoard.json';
 return {fileName,file:{format:'hexboard.tuningBundle.v2',title,tuningBundle,
  xenStudio:{version:1,layout:config,placement:board.wrapping,playableButtons:board.keys.length}}};
}
