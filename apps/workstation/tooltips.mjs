// Shared, dependency-free help overlays. All positions are CSS viewport pixels.
export function tooltipPosition(anchor,size,viewport,{gap=12,margin=8}={}){
 const right=anchor.right??anchor.x,bottom=anchor.bottom??anchor.y;
 const left=anchor.left??anchor.x,top=anchor.top??anchor.y;
 const maxX=Math.max(margin,viewport.width-size.width-margin);
 const maxY=Math.max(margin,viewport.height-size.height-margin);
 let x=right+gap,y=bottom+gap;
 if(x>maxX)x=left-size.width-gap;
 if(y>maxY)y=top-size.height-gap;
 return {x:Math.max(margin,Math.min(maxX,x)),y:Math.max(margin,Math.min(maxY,y))};
}
const field='Enter to apply · Escape to restore the current value.';
const help={
 save:'Export the current composition as a JSON project file.',
 load:'Open a saved JSON project. Unsaved changes are protected.',
 undo:'Undo the last committed edit · Ctrl/Cmd+Z',
 redo:'Redo the next edit · Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y',
 'restore-recovery':'Restore the previous locally saved working copy.',
 'discard-recovery':'Discard the previous local working copy after confirmation.',
 play:'Play or resume from the playhead · Space toggles play/pause',
 pause:'Pause without changing the playhead position · Space toggles play/pause',
 stop:'Stop playback and return to 0 seconds · Home',
 seek:'Playback position in seconds. '+field,
 'center-playhead':'Center the time view on the playhead without changing playback position.',
 'master-volume':'Adjust the master listening volume; does not change saved event gains.',
 'follow-playhead':'Keep the moving playhead within the visible time range.',
 'sync-delay':'Additional device delay in milliseconds. Delays the audible playhead estimate, not the notes. Apply while stopped or paused.',
 'apply-sync':'Apply extra device-delay compensation.',
 'reset-sync':'Return to automatic audio synchronization only.',
 'select-all':'Select every event, including offscreen events · Ctrl/Cmd+A',
 delete:'Delete the selected events in one undoable edit · Delete or Backspace',
 'cycle-selection':'Cycle through overlapping events at the last selection point.',
 audition:'Listen to pitches while drawing or moving a single event.',
 fit:'Fit every event in both time and pitch · F',
 'fit-selection':'Fit the complete selected events in time and pitch.',
 'reset-camera':'Restore the default time and pitch view without changing the composition.',
 'focus-canvas':'Expand the canvas or restore the panels · Shift+F',
 'view-start':'Visible time start in seconds. '+field,
 'view-end':'Visible time end in seconds. '+field,
 'view-high':'Highest visible frequency in Hz. '+field,
 'view-low':'Lowest visible frequency in Hz. '+field,
 'time-left':'Pan the view earlier in time · Left Arrow',
 'time-right':'Pan the view later in time · Right Arrow',
 'time-in':'Zoom in horizontally · Ctrl/Cmd+wheel over the time ruler',
 'time-out':'Zoom out horizontally · Ctrl/Cmd+wheel over the time ruler',
 'fit-time':'Fit the composition in time without changing the pitch range.',
 'axis-plus':'Zoom in vertically · Ctrl/Cmd+wheel over the frequency axis',
 'axis-minus':'Zoom out vertically · Ctrl/Cmd+wheel over the frequency axis',
 'fit-pitch':'Fit all event pitches without changing the visible time range.',
 'apply-view':'Apply the edited time and frequency bounds · Enter in a range field',
 'reset-view':'Discard unapplied range edits · Escape in a range field',
 'event-start':'Selected event start time in seconds. '+field,
 'event-duration':'Selected event length in seconds; changing it stretches the entire curve. '+field,
 'event-hz':'First pitch in Hz; changing it transposes the entire selected curve. '+field,
 'event-gain':'Selected event amplitude, from 0 to 1. '+field,
 'apply-event':'Commit selected event properties as one edit · Enter in an event field',
 'reset-event':'Discard unapplied event property edits · Escape in an event field'
};
const tools={
 note:'Draw a constant-pitch note by dragging horizontally · N',
 curve:'Draw a continuous pitch curve from left to right · C',
 select:'Select, move or resize events. Drag empty space for marquee selection; hold Shift to extend or toggle · V',
 pan:'Drag to pan the canvas; use two fingers to pinch zoom on touch devices · H'
};
export function installControlHelp(overlay,{delay=400}={}){
 const set=(el,description)=>{if(!el)return;el.dataset.help=description;el.removeAttribute('title');};
 for(const [id,description] of Object.entries(help)){
  const el=document.getElementById(id);
  if(!el)continue;
  set(el,el.dataset.help??description);
  if(el.matches('input,select'))set(el.closest('label'),description);
 }
 for(const el of document.querySelectorAll('[data-tool]'))set(el,tools[el.dataset.tool]);
 for(const [selector,description] of [
  ['#recovery-menu summary','Inspect local recovery status, or restore/discard a previous working copy.'],
  ['#audio-sync summary','Inspect reported audio buffering and calibrate additional device delay.'],
  ['#selection-menu > summary','Selected-event details, pitch identity and transformations.'],
  ['#shortcuts summary','Show the workstation keyboard shortcut reference.'],
  ['#time-navigator','Time viewport: click outside the window to center it.'],
  ['#pitch-navigator','Pitch viewport: click outside the window to center it.'],
  ['#time-navigator [data-nav-part=body]','Drag the time window to pan · Arrow keys or Page Up/Down'],
  ['#pitch-navigator [data-nav-part=body]','Drag the frequency window to pan · Arrow keys or Page Up/Down'],
  ['#time-navigator [data-nav-part=low]','Drag to change the visible start time · Arrow keys or Page Up/Down'],
  ['#time-navigator [data-nav-part=high]','Drag to change the visible end time · Arrow keys or Page Up/Down'],
  ['#pitch-navigator [data-nav-part=low]','Drag to change the lowest visible frequency · Arrow keys or Page Up/Down'],
  ['#pitch-navigator [data-nav-part=high]','Drag to change the highest visible frequency · Arrow keys or Page Up/Down']
 ])set(document.querySelector(selector),description);
 let active=null,timer=null,shown=false;
 function hide(){
  clearTimeout(timer);timer=null;
  if(active){
   const ids=(active.getAttribute('aria-describedby')??'').split(/\s+/).filter(id=>id&&id!==overlay.id);
   if(ids.length)active.setAttribute('aria-describedby',ids.join(' '));else active.removeAttribute('aria-describedby');
  }
  active=null;shown=false;overlay.hidden=true;
 }
 function place(el){
  const rect=el.getBoundingClientRect();
  const p=tooltipPosition(rect,{width:overlay.offsetWidth,height:overlay.offsetHeight},{width:innerWidth,height:innerHeight},{gap:7});
  overlay.style.left=p.x+'px';overlay.style.top=p.y+'px';
 }
 function show(el){
  if(active!==el||!el.isConnected||!el.getClientRects().length)return;
  overlay.textContent=el.dataset.help;
  overlay.hidden=false;shown=true;
  const ids=new Set((el.getAttribute('aria-describedby')??'').split(/\s+/).filter(Boolean));ids.add(overlay.id);
  el.setAttribute('aria-describedby',[...ids].join(' '));place(el);
 }
 function target(el){return el?.closest?.('[data-help]')??null;}
 function activate(el,immediate=false){
  if(el===active){if(shown){overlay.textContent=el.dataset.help;place(el);}return;}
  hide();if(!el)return;active=el;
  if(immediate)show(el);else timer=setTimeout(()=>show(el),delay);
 }
 document.addEventListener('pointermove',e=>{
  if(e.pointerType==='touch'||e.buttons){hide();return;}
  activate(target(document.elementFromPoint(e.clientX,e.clientY)));
 },{passive:true});
 document.addEventListener('pointerover',e=>{if(e.pointerType!=='touch'&&!e.buttons)activate(target(e.target));});
 document.addEventListener('focusin',e=>{if(e.target.matches?.(':focus-visible'))activate(target(e.target),true);});
 document.addEventListener('focusout',hide);
 document.addEventListener('pointerdown',hide,true);
 document.addEventListener('keydown',e=>{if(e.key==='Escape')hide();},true);
 document.addEventListener('pointerleave',hide);
 document.addEventListener('visibilitychange',hide);
 window.addEventListener('blur',hide);window.addEventListener('resize',hide);
 window.addEventListener('scroll',hide,true);
 return {hide};
}
