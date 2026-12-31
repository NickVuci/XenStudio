// A draft is independent of the song. The preview, the file and "Use on board"
// all take their keys from one XenCore map.
import {pitchToHz} from 'xencore';
import {createHexLayout,flipHexPlacement,hexScaleOptions} from 'xencore/project';
import {boardPicture,UNIT} from './hex-picture.mjs';
import {hexExport} from './hex-export.mjs';

const names={compact:'Compact · Miracle',compressed:'Compressed',bosanquet:'Bosanquet',wilson:'Wilson',period:'Period and generator',manual:'Custom musical axes'};
const series=(n,make)=>Array.from({length:n},(_,i)=>make(i));
const ordinal=n=>series(n,i=>[i,(i+1)+' / '+n]);
const signed=n=>(n>0?'+':'')+n;
const cents=n=>Number(n.toFixed(2))+'¢';
const rotations=n=>series(n,i=>[i,i*360/n+'°']);

export function installHexEditor({download,voice,wake,apply}){
 const dialog=document.getElementById('hex-editor'),get=id=>document.getElementById('hx-'+id);
 const controls=Object.fromEntries([...dialog.querySelectorAll('[name]')].map(el=>[el.name,el]));
 const use=get('apply'),save=get('export'),notice=get('warning'),preview=get('picture');
 let source,options,cfg,board,playing=null;
 const family=()=>cfg.style==='current'?source.quick.label:names[cfg.style];
 const setOptions=(field,list,value)=>{
  const select=controls[field];
  select.replaceChildren(...list.map(([id,text])=>new Option(text,id)));
  select.value=value;
 };
 const show=(field,visible)=>{controls[field].closest('label').hidden=!visible;};
 const generated=()=>cfg.style!=='current';
 const wrapped=()=>generated()&&cfg.periodWrapping;
 const bases=()=>options.sizes.filter(s=>s.kinds===2&&s.n<=cfg.target);
 const inOrder=()=>cfg.registerAlignment==='scale';
 function defaults(){
  const {quick,shift,tuning,quarters}=source;
  const preset=quick.id==='compact'&&quick.chain===undefined?'compressed':quick.id;
  const style=options&&['compressed','bosanquet','wilson','compact'].includes(preset)&&options.sizes[options.base-2].kinds===2?preset:'current';
  const root=source.quickBoard.keys.filter(k=>!k.degree).sort((a,b)=>Math.hypot(a.x,a.y)-Math.hypot(b.x,b.y))[0];
  return {style,current:{right:quick.right,upRight:quick.upRight,chain:quick.chain,shift},
   target:tuning.size,mode:options?.mode??0,base:options?.base??tuning.size,offset:options?.offset??0,
   rotation:['bosanquet','compressed'].includes(style)?2:0,deviceRotation:quarters,flipHorizontal:false,flipVertical:false,
   center:style==='current'?65:root?.index??65,register:style==='current'?0:root?.periodIndex??0,
   periodWrapping:true,periodPlacement:null,registerAlignment:'scale',copyPeriodStep:1,showPeriodLabels:false,
   outside:false,ap:1,ag:0,bp:0,bg:1};
 }

 // Keep a selected target visible if the filter changes. A new target can
 // invalidate a mode, the base MOS and the window in which that base can sit.
 function scaleFields(){
  if(!options)return;
  const matches=s=>controls.filter.value==='all'||s.kinds===Number(controls.filter.value);
  const scale=s=>[s.n,s.n+' · '+s.signature];
  const list=options.sizes.filter(s=>s.n===cfg.target||matches(s));
  setOptions('target',list.map(s=>matches(s)?scale(s):[s.n,scale(s)[1]+' · current (outside filter)']),cfg.target);
  setOptions('mode',ordinal(cfg.target),cfg.mode);
  const subset=bases();
  setOptions('base',subset.length?subset.map(scale):[[cfg.target,'Full scale']],cfg.base);
  setOptions('offset',ordinal(cfg.target-cfg.base+1),cfg.offset);
  controls.offset.disabled=cfg.target===cfg.base;
  controls.base.disabled=!subset.length;
  for(const option of controls.style.options)if(['compressed','bosanquet'].includes(option.value))option.disabled=!subset.length;
 }
 function sync(){
  for(const field of ['filter','target','mode','base','offset'])show(field,generated());
  get('family').classList.toggle('hx-full',!generated());
  get('axes').hidden=cfg.style!=='manual';
  get('anchor').textContent=generated()?'Tonic button':'Anchor button';
  get('scale-info').textContent=generated()?'Generator '+cents(options.generator)+' · Period '+cents(source.tuning.period):
   options?'Choose a generated layout family to set the scale and period mapping.':'This tuning uses its own pitch steps. Generated scales need a generator chain.';
  get('periods').hidden=!generated();
  get('placement').hidden=!wrapped();
  for(const field of ['column','row','registerAlignment','copyPeriodStep'])show(field,wrapped());
  show('outside',!wrapped());
  for(const [name,el] of Object.entries(controls)){
   if(!(name in cfg)||name==='copyPeriodStep')continue;
   if(el.type==='checkbox')el.checked=cfg[name];
   else el.value=name==='periodWrapping'?(cfg.periodWrapping?'on':'off'):cfg[name];
  }
  get('current').textContent=family();
  scaleFields();
  draw();
 }

 function stop(){playing?.finish();playing=null;}
 function draw(){
  stop();board=null;notice.textContent='';use.disabled=save.disabled=true;
  preview.setAttribute('aria-disabled','true');get('count').textContent='';get('note').textContent='';
  get('mapping').textContent='';
  try{
   board=createHexLayout(source.tuning,{...cfg,root:source.root});
   const {wrapping:w,keys,conflicts,target}=board;
   const picture=boardPicture(board,cfg.deviceRotation*Math.PI/2,source.labelsFor(board),{
    title:source.tuningName+' · '+family(),periodLabels:cfg.showPeriodLabels,outside:generated()?undefined:source.outside});
   const {image,across:[x,x2],down:[y,y2]}=picture;
   image.setAttribute('viewBox',[x-.1,y-.1,x2-x+.2,y2-y+.2].map(v=>v*UNIT).join(' '));
   image.style.setProperty('--letters',Math.min(14,54/picture.longest)+'px');
   preview.replaceChildren(image);preview.removeAttribute('aria-disabled');
   get('note').textContent='Press a key to hear it.';
   const represented=new Set(keys.map(k=>k.degree));
   get('count').textContent=keys.length+' / 133 keys · '+target.filter(i=>represented.has(i)).length+' / '+target.length+' degrees';
   if(w){
    controls.column.value=w.column;controls.row.value=w.row;
    const shifts=new Set([...series(17,i=>i-8),w.step]);
    setOptions('copyPeriodStep',[...shifts].sort((a,b)=>a-b).map(n=>[n,signed(n)+' · '+cents(n*source.tuning.period)]),w.step);
    controls.copyPeriodStep.disabled=inOrder();
    get('mapping').textContent=cfg.periodPlacement?'Manual placement':'Automatic placement';
    if(w.issue)notice.textContent=w.issue==='scale'?'This scale has no single degree order. Copy shifts set the registers.':'This placement breaks scale order. Use Reset / Auto or choose manual copy shifts.';
   }
   if(conflicts.length)notice.textContent=conflicts.length+' overlapping keys marked × are disabled. Change the shifts or use Reset / Auto.';
   else if(!keys.length)notice.textContent='No keys in playing range. Change the register or placement.';
   else use.disabled=save.disabled=false;
  }catch(error){notice.textContent=error.message;}
 }

 function resetPlacement(){cfg.periodPlacement=null;cfg.registerAlignment='scale';cfg.copyPeriodStep=1;}
 function change(el){
  const name=el.name;
  if(name==='filter'){scaleFields();return;}
  if(name==='column'||name==='row'){
   cfg.periodPlacement={column:controls.column.valueAsNumber,row:controls.row.valueAsNumber};
   draw();return;
  }
  // Keep the pitches of the physical buttons when just turning the board.
  if(name==='deviceRotation'&&(cfg.deviceRotation-Number(el.value))%2)
   [cfg.flipHorizontal,cfg.flipVertical]=[cfg.flipVertical,cfg.flipHorizontal];
  if(el.type==='checkbox')cfg[name]=el.checked;
  else if(name==='periodWrapping')cfg[name]=el.value==='on';
  else if(name==='style'||name==='registerAlignment')cfg[name]=el.value;
  else cfg[name]=el.type==='number'?el.valueAsNumber:Number(el.value);
  if(name==='style'){
   cfg.rotation=['compressed','bosanquet'].includes(cfg.style)?2:0;
   if(!generated()){cfg.register=0;cfg.center=65;}
   resetPlacement();
  }
  if(name==='target'){
   cfg.mode=cfg.target===source.tuning.size?options.mode:0;
   const valid=bases();
   if(!valid.some(s=>s.n===cfg.base))cfg.base=valid.at(-1)?.n??cfg.target;
   if(!valid.length&&['compressed','bosanquet'].includes(cfg.style))cfg.style='period';
  }
  if(name==='target'||name==='base'){
   cfg.offset=Math.min(cfg.offset,cfg.target-cfg.base);
   if(!cfg.periodPlacement)cfg.copyPeriodStep=1;
  }
  if(name==='flipHorizontal'||name==='flipVertical'){
   if(cfg.periodPlacement)cfg.periodPlacement=flipHexPlacement(cfg.periodPlacement,cfg.deviceRotation,name);
  }
  if(name==='registerAlignment'&&!inOrder()&&Math.abs(board?.wrapping?.step)<=8)cfg.copyPeriodStep=board.wrapping.step;
  if(el.type==='number')draw();else sync();
 }
 for(const el of Object.values(controls))el.addEventListener(el.type==='number'?'input':'change',()=>change(el));
 get('auto').onclick=()=>{resetPlacement();sync();};
 get('reverse').onclick=()=>{
  const w=cfg.periodPlacement??board?.wrapping;
  if(w){cfg.periodPlacement={column:-w.column,row:-w.row};sync();}
 };
 get('reset').onclick=()=>{cfg=defaults();controls.filter.value='all';sync();};
 get('close').onclick=()=>dialog.close();
 dialog.onclose=()=>{stop();preview.replaceChildren();source=options=board=null;};
 use.onclick=()=>{apply({...cfg},family());dialog.close();};
 save.onclick=()=>{
  try{
   const {file,fileName}=hexExport(board,{tuningName:source.tuningName,layoutName:family(),hz:source.hz,config:cfg});
   download(JSON.stringify(file,null,2),fileName);
  }catch(error){notice.textContent=error.message;}
 };

 preview.onpointerdown=e=>{
  const el=e.target.closest('.hex-key');
  if(e.button||!el||!board)return;
  e.preventDefault();stop();preview.setPointerCapture(e.pointerId);
  const key=board.keys.find(k=>k.index===Number(el.dataset.key)),hz=pitchToHz(key.pitch);
  get('note').textContent='Key '+key.index+' · '+signed(key.periodIndex)+'P · '+hz.toFixed(2)+' Hz';
  playing=voice(hz);
  if(!playing)void wake().then(()=>{
   if(!dialog.open)return;
   const note=voice(hz);setTimeout(()=>note?.finish(),300);
  }).catch(error=>{notice.textContent=error.message;});
 };
 preview.onpointerup=preview.onpointercancel=preview.onlostpointercapture=stop;
 return data=>{
  source=data;options=hexScaleOptions(data.tuning);
  cfg=data.advanced?{...data.advanced,deviceRotation:data.quarters}:defaults();
  get('tuning').textContent=data.tuningName+' · '+Number(data.hz.toFixed(2))+' Hz';
  const families=Object.entries(names).filter(([style])=>!['wilson','compact'].includes(style)||data.hasWilson);
  setOptions('style',[['current','As on board · '+data.quick.label],...(options?families:[])],cfg.style);
  for(const option of controls.filter.options)option.disabled=option.value!=='all'&&!options?.sizes.some(s=>s.kinds===Number(option.value));
  controls.style.disabled=!options;
  setOptions('rotation',rotations(6),cfg.rotation);setOptions('deviceRotation',rotations(4),cfg.deviceRotation);
  controls.filter.value='all';
  get('advanced').open=false;
  sync();
  dialog.showModal();
  get('advanced').scrollTop=0;
 };
}
