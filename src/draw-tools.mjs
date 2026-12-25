// A tap immediately after a touch stroke may never produce a click. Handle
// pointer release once and keep native mouse and keyboard activation.
export function onToolTap(button,action){
 // Touch release can hide the button and expose another action under it.
 button.addEventListener("touchend",e=>{if(e.cancelable)e.preventDefault();},{passive:false});
 let touch=null,handled=false;
 button.addEventListener('pointerdown',e=>{
  handled=false;
  touch=e.pointerType==='touch'&&e.isPrimary?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
 });
 button.addEventListener('pointercancel',()=>{touch=null;});
 button.addEventListener('pointerup',e=>{
  const down=touch;touch=null;
  if(down?.id!==e.pointerId||button.disabled)return;
  handled=true;
  if(Math.hypot(e.clientX-down.x,e.clientY-down.y)<=10&&button.contains(document.elementFromPoint(e.clientX,e.clientY)))action();
 });
 button.addEventListener('click',e=>{
  const skip=handled&&e.detail;handled=false;
  if(!skip)action();
 });
}

// A tap opens the same choices as a press, slide and release. Capture on the
// trigger keeps a finger moving through the menu from starting a canvas edit.
export function installDrawTools(choose){
 const trigger=document.getElementById('draw-tool'),erase=document.getElementById('erase');
 const panel=document.getElementById('draw-choices'),choices=[...panel.querySelectorAll('[data-tool]')];
 let current='note',last='note',press=null,ignoreClick=false;
 const opened=()=>panel.matches(':popover-open');
 const hit=(x,y)=>document.elementFromPoint(x,y)?.closest('#draw-choices [data-tool]');
 function position(){
  const r=trigger.getBoundingClientRect();
  panel.style.left=Math.max(6,Math.min(innerWidth-panel.offsetWidth-6,r.left+(r.width-panel.offsetWidth)/2))+'px';
  panel.style.top=Math.max(6,r.top-panel.offsetHeight-6)+'px';
 }
 function open(keyboard=false){
  if(!opened())panel.showPopover();
  position();
  trigger.setAttribute('aria-expanded','true');
  if(keyboard)choices.find(b=>b.dataset.tool===last).focus({preventScroll:true});
 }
 function cancelPress(){
  if(press){
   clearTimeout(press.timer);
   const {id}=press;
   press=null;
   if(trigger.hasPointerCapture(id))trigger.releasePointerCapture(id);
  }
  for(const b of choices)b.classList.remove('aim');
 }
 function close(){
  cancelPress();
  if(opened())panel.hidePopover();
  trigger.setAttribute('aria-expanded','false');
 }
 function sync(tool){
  close();
  current=tool;
  const active=choices.find(b=>b.dataset.tool===tool);
  if(active){
   last=tool;
   trigger.querySelector('svg').replaceWith(active.querySelector('svg').cloneNode(true));
   trigger.querySelector('small').textContent=active.querySelector('span').textContent;
  }
  trigger.setAttribute('aria-label','Draw · '+trigger.querySelector('small').textContent);
  trigger.setAttribute('aria-pressed',String(!!active));
  erase.setAttribute('aria-pressed',String(tool==='erase'));
  for(const b of choices)b.setAttribute('aria-pressed',String(b===active));
 }
 trigger.addEventListener('contextmenu',e=>e.preventDefault());
 trigger.addEventListener('pointerdown',e=>{
  if(e.button!==0||!e.isPrimary||press)return;
  ignoreClick=false;
  if(opened()){close();ignoreClick=true;return;}
  trigger.setPointerCapture(e.pointerId);
  press={id:e.pointerId,timer:setTimeout(()=>open(),280)};
 });
 trigger.addEventListener('pointermove',e=>{
  if(e.pointerId!==press?.id)return;
  if(!opened()&&e.clientY<trigger.getBoundingClientRect().top-3){
   clearTimeout(press.timer);open();
  }
  if(!opened())return;
  const target=hit(e.clientX,e.clientY);
  for(const b of choices)b.classList.toggle('aim',b===target);
 });
 trigger.addEventListener('pointerup',e=>{
  if(e.pointerId!==press?.id)return;
  cancelPress();
  ignoreClick=true;
  if(!opened()){
   if(trigger.contains(document.elementFromPoint(e.clientX,e.clientY))){
    if(current==='erase')choose(last);
    else open();
   }
   return;
  }
  const target=hit(e.clientX,e.clientY);
  if(target)choose(target.dataset.tool);
  else if(!trigger.contains(document.elementFromPoint(e.clientX,e.clientY)))close();
 });
 for(const name of ['pointercancel','lostpointercapture'])trigger.addEventListener(name,e=>{
  if(e.pointerId===press?.id)close();
 });
 trigger.addEventListener('click',e=>{
  if(e.detail&&ignoreClick){ignoreClick=false;return;}
  if(opened())close();
  else if(current==='erase')choose(last);
  else open(!e.detail);
 });
 trigger.addEventListener('keydown',e=>{
  if(['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();open(true);}
 });
 document.addEventListener('pointerdown',e=>{
  if((opened()||press)&&!panel.contains(e.target)&&!trigger.contains(e.target))close();
 },true);
 document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&(opened()||press)){
   e.preventDefault();close();trigger.focus({preventScroll:true});
  }
 },true);
 document.addEventListener('focusin',e=>{
  if(opened()&&!panel.contains(e.target)&&!trigger.contains(e.target))close();
 });
 panel.addEventListener('keydown',e=>{
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  const shown=choices.filter(b=>b.offsetParent!==null||b.getClientRects().length),next=shown.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1);
  shown[(next+shown.length)%shown.length].focus();
 });
 for(const b of choices)onToolTap(b,()=>{choose(b.dataset.tool);trigger.focus({preventScroll:true});});
 onToolTap(erase,()=>choose(current==='erase'?last:'erase'));
 window.addEventListener('resize',()=>{if(opened())position();});
 window.addEventListener('blur',close);
 sync(current);
 return sync;
}
