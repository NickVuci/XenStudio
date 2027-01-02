import {hzToPitch,pitchToHz,snapPitchReference} from 'xencore';
import {trackCollection,readTracks,MIN_PITCH,MAX_PITCH} from 'xencore/project';
import {tuningPairs} from './tracks-panel.mjs';
import {describeSystem} from './guide-editor.mjs';
import {detector,analyse,maxTakeSeconds,corrections,retune,pitchFollower,refineTrace,stableTarget} from './take-pitch.mjs';
import {capture,playTakes,takeEnd,monoWav} from './take-audio.mjs';

// Both brands encode the take offset in seconds in the same position.
export function recordingStart(name) {
  const match=/^Xen(?:Studio|Roll)-[0-9]+-(?:original|tuned)-([0-9]+[.][0-9]+)s[.]wav$/.exec(name);
  return match && Number(match[1]) <= 86400 ? Number(match[1]) : null;
}

export function createMicrophone({audio,host,panelTracks,track,transport,position,play,pause,clickOnly,
  roll,download,status}) {
  const $=id=>document.getElementById(id);
  const panel=$('mic-panel');
  // It opens beside its button, which is at the top, or in the bar at the bottom in focus view.
  panel.addEventListener('toggle',e=>{
    if(e.newState!=='open')return;
    const r=$('mic').getBoundingClientRect(),up=r.top>innerHeight/2;
    panel.style.margin='0';panel.style.inset='auto';panel.style.left=Math.max(8,Math.min(r.left,innerWidth-panel.offsetWidth-8))+'px';
    panel.style[up?'bottom':'top']=(up?innerHeight-r.top:r.bottom)+6+'px';
  });
  // Takes are drawn under the notes, and the pitch being sung on top of everything.
  const curves=roll.addOverlay(drawCurves,{place:'under'}), marker=roll.addOverlay(drawMarker,{place:'top',clip:false});
  curves.element.id='take-curves'; marker.element.id='mic-marker';
  const target=$('mic-target'), strength=$('mic-strength'), picker=$('mic-choose');
  let takes=[], selected=null, seq=0, pending=false, stream=null, closeTap=null, request=0;
  let autoOff=false, draft=null, rolling=null, detectorState=null, liveHz=null, lastFrame=0, tick=0;
  let follow,streamRate,goal=null,label='',labelAt=0;
  let collection, settingsRevision, lookup=null, defaultKey='', defaultAmount=1;
  const currentKey=()=>draft?.key??selected?.key??defaultKey;
  const amount=()=>draft?.amount??selected?.amount??defaultAmount;
  const row=id=>readTracks(host.snapshot().value.tracks).find(t=>t.id===id);
  const active=()=>takes.filter(t=>!t.muted&&row(t.track));
  let lastTracks;
  const busy=()=>!!(pending||stream||draft||takes.length);
  function note(s,error=false) {
    $('mic-note').textContent=s;
    $('mic-note').dataset.error=String(error);
    if (!panel.matches(':popover-open')) status(s,error);
  }
  // A take is a local session asset. Protect unsaved audio independently of
  // the project history (a project save does not include microphone PCM).
  function protect(e) {
    if (draft||takes.length) { e.preventDefault();e.returnValue=''; }
  }
  window.addEventListener('beforeunload',protect);

  function targetLookup(key,owner=track(),fallback=null) {
    if (!key||!collection) return null;
    const ref=collection.references.find(r=>'ref:'+r.id===key);
    const view=trackCollection(collection,owner?.rootHz);
    const pairs=owner?.tuning?tuningPairs(host.snapshot().value.project.context,owner.tuning):null;
    const selection=ref?ref.members.map(m=>({referenceId:ref.id,memberId:m.id})):
      key==='locks'?(pairs??fallback??host.snapshot().settings.pitchTargets):[];
    if (!selection.length) return null;
    const cache=new Map();
    return hz=>{
      const cents=hzToPitch(hz), bin=Math.round(cents*10);
      if (!cache.has(bin)) {
        if (cache.size>=8192) cache.clear();
        const point=snapPitchReference(view,cents,{selection,minPitch:MIN_PITCH,maxPitch:MAX_PITCH,tie:'higher'});
        cache.set(bin,point?pitchToHz(point.pitch):null);
      }
      return cache.get(bin);
    };
  }
  function tune(t) {
    const nearest=targetLookup(t.key,row(t.track),t.targets);
    t.tuned=null;t.samples=t.raw;
    if (!nearest||!t.amount) return;
    try {
      const curve=corrections(t.points,nearest,t.amount,t.trace);
      if (curve.some(p=>p.hz)) {
        t.samples=retune(t.raw,t.rate,t.points,curve);
        t.tuned=curve;
      }
    } catch(e) { note('Kept original audio. '+e.message,true); }
  }
  function syncTargets() {
    const s=host.snapshot(), c=s.value.project.context?.collection;
    if (collection===c&&s.settingsRevision===settingsRevision&&lastTracks===s.value.tracks) return;
    lastTracks=s.value.tracks;
    const changed=collection!==c;
    collection=c;settingsRevision=s.settingsRevision;
    const options=[new Option('Off · original','')];
    if ((s.settings.snapSource==='tonal'&&s.settings.pitchTargets.length)||takes.some(t=>t.key==='locks'))
      options.push(new Option('Locked pitch lanes','locks'));
    for (const ref of c?.references??[]) {
      const label=describeSystem(ref)?.label??ref.id;
      const name=label.replace(/^(\d+)-EDO$/,'$1edo');
      options.push(new Option(options.some(o=>o.text===name)?name+' · '+ref.id:name,'ref:'+ref.id));
    }
    target.replaceChildren(...options);
    target.disabled=options.length===1;
    $('mic-hint').hidden=!target.disabled;
    const valid=k=>options.some(o=>o.value===k);
    if (!valid(defaultKey)) defaultKey='';
    for (const t of takes) {
      const owner=row(t.track);
      if(!owner)continue;
      t.name=owner.name;
      const config=JSON.stringify([owner.rootHz,owner.tuning]);
      const retarget=config!==t.config;
      t.config=config;
      if (!t.key) continue;
      if (!valid(t.key)) { t.key='';t.tuned=null;t.samples=t.raw; }
      else if (changed||retarget) tune(t);
    }
    if (draft&&!valid(draft.key)) draft.key='';
    update();
  }
  function update() {
    const on=!!stream;
    $('mic').classList.toggle('listening',on);
    $('mic').classList.toggle('recording',!!draft);
    $('mic').classList.toggle('has-take',!!takes.length);
    $('mic-track').textContent='Mic · '+track().name;
    $('mic-listen').textContent=pending?'Cancel':on?'Turn mic off':'Turn mic on';
    $('mic-listen').setAttribute('aria-pressed',String(on));
    $('mic-record').disabled=pending;
    $('mic-record').textContent=draft?'■ Finish take':'● Record';
    $('mic-takes').hidden=$('mic-files').hidden=!selected||!!draft;
    $('mic-import').disabled=pending||!!draft;
    picker.replaceChildren(...takes.map(t=>new Option(t.name+' · '+(t.samples.length/t.rate).toFixed(1)+' s',String(t.id))));
    picker.value=String(selected?.id);
    $('mic-mute').textContent=selected?.muted?'Unmute':'Mute';
    $('mic-wet').disabled=!selected?.tuned;
    target.value=currentKey(); strength.value=Math.round(amount()*100);
    $('mic-blend').hidden=!currentKey();
    $('mic-percent').textContent=strength.value+'%';
    lookup=targetLookup(currentKey());goal=null;label='';
    marker.redraw();
  }
  function drawMarker(layer,{plot,x,y,node,text,pixel}) {
    const out=$('mic-hz');
    if (!stream) {out.textContent='Mic off';return;}
    if (!liveHz) {goal=null;label='';out.textContent=draft?'Recording…':'Listening…';return;}
    const px=Math.max(plot.left,Math.min(plot.right,x(position())));
    const py=y(hzToPitch(liveHz)), top=plot.top, bottom=plot.bottom;
    const dy=Math.min(bottom,Math.max(top,py));
    const before=goal;
    try {goal=stableTarget(liveHz,lookup?.(liveHz),goal);} catch {lookup=null;goal=null;}
    const now=performance.now();
    if (!label || before!==goal || now-labelAt>=100) {
      const cents=goal?Math.round(1200*Math.log2(liveHz/goal)):null;
      label=liveHz.toFixed(1)+' Hz'+(goal?'  '+(cents>0?'+':'')+cents+'¢':'');
      labelAt=now;
      out.textContent=label;
    }
    const color=draft?'var(--record)':'var(--accent)';
    const {x:sx,y:sy}=pixel;
    const dot=(v,r,fill,stroke)=>node('ellipse',{cx:px,cy:v,rx:r*sx,ry:r*sy,fill,stroke,
      'stroke-width':2,'vector-effect':'non-scaling-stroke'});
    if (goal) {
      const gy=y(hzToPitch(goal));
      if (gy>=top&&gy<=bottom) layer.append(dot(gy,8,'none','var(--target)'));
    }
    layer.append(node('line',{x1:plot.left,x2:plot.right,y1:dy,y2:dy,stroke:color,opacity:.6,'stroke-dasharray':'4 4'}),
      dot(dy,5,color,'var(--panel)'));
    const right=(plot.right-px)/sx<112&&(px-plot.left)/sx>112;
    layer.append(text(px,dy,(py<top?'↑ ':py>bottom?'↓ ':'')+label,
      {x:right?-10:10,y:dy-top>22*sy?-8:18,fill:color,'text-anchor':right?'end':'start'}));
  }
  function drawCurves(layer,{plot,x,y,node}) {
    syncTargets();
    $('mic-track').textContent='Mic · '+track().name;
    function path(t,points,color,alpha,width) {
      let data='',line=false;
      for (const p of points) {
        if (!p.hz) {line=false;continue;}
        const px=x(t.start+p.time);
        if (px<plot.left-100) continue;
        data+=(line?'L':'M')+px.toFixed(2)+' '+y(hzToPitch(p.hz)).toFixed(2);
        line=true;
        if (px>plot.right+100) break;
      }
      if (data) layer.append(node('path',{d:data,stroke:color,'stroke-width':width,
        'stroke-linecap':'round',opacity:alpha,fill:'none'}));
    }
    for (const t of draft?[...takes,draft]:takes) {
      if(t!==draft&&!row(t.track))continue;
      const alpha=t.muted ? .18 : t.track===track().id ? 1 : .48;
      const w=t===draft?Math.max(0,position()-t.start):t.raw.length/t.rate;
      const left=x(t.start), right=x(t.start+w);
      const color=t===draft?'var(--record)':'var(--accent)';
      layer.append(node('rect',{x:left,y:plot.bottom-5,width:Math.max(0,right-left),height:4,fill:color,opacity:.7*alpha}));
      path(t,t.trace??t.points,color,alpha*(t.tuned ? .46 : 1),2.3);
      if (t.tuned) path(t,t.tuned,'var(--selected)',alpha,2.5);
    }
  }
  function receive({frame,samples}) {
    const d=detectorState;
    if (!stream||!d) return;
    const shift=Math.min(samples.length,d.size);
    rolling.copyWithin(0,shift);
    rolling.set(samples.subarray(samples.length-shift),d.size-shift);
    if (draft&&draft.frame!==null) {
      const offset=frame-draft.frame;
      if (offset+samples.length>0&&offset<draft.raw.length) {
        const end=Math.min(samples.length,draft.raw.length-offset);
        draft.raw.set(samples.subarray(Math.max(0,-offset),end),Math.max(offset,0));
        draft.length=offset+end;
      }
      if (offset>=draft.raw.length) {pause();return;}
    }
    if (frame-lastFrame<d.hop) return;
    lastFrame=frame;
    const raw=d.read(rolling);
    liveHz=follow(raw,frame/streamRate);
    if (draft?.length) {
      draft.points.push({time:Math.max(0,(draft.length-d.size/2)/draft.rate),hz:raw?liveHz:null});
      if (++tick%2===0) curves.redraw();
    }
    marker.redraw();
  }
  function disconnect() {
    request++;pending=false;
    closeTap?.();closeTap=null;
    stream?.getTracks().forEach(t=>t.stop());stream=null;
    liveHz=null;rolling=null;detectorState=null;
    update();
  }
  async function enable() {
    if (stream) return true;
    if (pending) return false;
    const token=++request;
    pending=true;update();
    let input;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Use HTTPS or localhost and allow microphone access.');
      note('Allow microphone access to track your pitch.');
      const ready=audio.prepare({retryResume:true});
      const opened=navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:false,
        noiseSuppression:false,autoGainControl:false},video:false}).then(s=>{
          if (request!==token) s.getTracks().forEach(t=>t.stop());
          input=s;
        });
      await Promise.all([ready,opened]);
      if (request!==token) return false;
      const {context}=audio.getMixInput();
      const release=await capture(context,input,receive,()=>{
        if (request!==token) return;
        if (draft) pause();
        disconnect();note('Microphone disconnected.',true);
      });
      if (request!==token) {release();input.getTracks().forEach(t=>t.stop());return false;}
      stream=input;closeTap=release;pending=false;
      follow=pitchFollower();streamRate=context.sampleRate;
      detectorState=detector(context.sampleRate);rolling=new Float32Array(detectorState.size);lastFrame=0;
      update();note('Listening · sing or play one note at a time. Use headphones.');
      return true;
    } catch(e) {
      input?.getTracks().forEach(t=>t.stop());
      if (request===token) {
        disconnect();
        note(e.name==='NotAllowedError'?'Microphone blocked. Allow access in your browser and try again.':e.message,true);
      }
      return false;
    }
  }
  function makeTake(rate) {
    const activeTrack=track();
    if(readTracks(host.snapshot().value.tracks).length>=64)throw Error('Free a track before recording.');
    while(row('rec'+(++seq))||takes.some(t=>t.track==='rec'+seq)){}
    return {id:seq,track:'rec'+seq,from:activeTrack.id,name:'Recording '+seq,targets:host.snapshot().settings.pitchTargets,
      start:position(),rate,key:currentKey(),amount:amount(),points:[],muted:false};
  }
  function keep(t) {
    t.samples=t.raw;
    t.points=analyse(t.raw,t.rate);
    t.trace=refineTrace(t.points);
    takes.push(t);selected=t;
    const added=panelTracks.add(row(t.from)?.id??track().id,t.name,t.track);
    if(!added){
      t.samples=t.raw;
      note('No free track. Save the original WAV from the mic menu.',true);
      update();return;
    }
    panelTracks.render();
    update();roll.render();
    note(t.points.some(p=>p.hz)?'Take ready. Play to listen or choose a pitch lock.':'Audio kept. No clear single pitch detected.');
  }
  function finish() {
    if (!draft) return;
    const t=draft;draft=null;
    if (autoOff) disconnect();
    if (t.length<t.rate*.06) {update();curves.redraw();note('Too short to record.',true);return;}
    t.raw=t.raw.slice(0,t.length);
    keep(t);
  }
  async function record() {
    if (draft) {pause();return;}
    if (clickOnly()) {note('Turn off click-only playback before recording.',true);return;}
    if (takes.length>=8) {note('Save and remove a take before adding more than eight.',true);return;}
    pause();
    autoOff=!stream;
    if (!await enable()||!stream) return;
    pause();
    try {
      const rate=audio.getMixInput().context.sampleRate;
      draft={...makeTake(rate),frame:null,length:0,raw:new Float32Array(rate*maxTakeSeconds)};
      $('mic-note').textContent='Recording · press Stop to finish. Maximum 2 minutes.';
      update();panel.hidePopover();
      $('canvas').focus({preventScroll:true});
      await play();
      if (draft&&transport.snapshot().state!=='playing') finish();
    } catch(e) {draft=null;if (autoOff) disconnect();update();note(e.message,true);}
  }
  function start(anchor,from,trackMix) {
    if (!draft&&!takes.length) return null;
    const mix=audio.getMixInput();
    if (draft) draft.frame=Math.round(anchor*draft.rate);
    return playTakes(mix,active(),anchor,from,trackMix);
  }
  function retarget() {
    const key=target.value, amount=Number(strength.value)/100;
    if (draft) {draft.key=key;draft.amount=amount;}
    else if (selected) {
      pause();
      selected.targets=host.snapshot().settings.pitchTargets;
      selected.key=key;selected.amount=amount;
      tune(selected);
      note(!key||!amount?'Original audio.':selected.tuned?
        'The faint line is your input. The strong one is the corrected pitch.':'No voiced pitch to retune.');
    }
    defaultKey=key;defaultAmount=amount;
    update();curves.redraw();
  }
  function reset() {
    draft=null;takes=[];selected=null;defaultKey='';defaultAmount=1;
    disconnect();curves.redraw();panel.hidePopover();
  }
  $('mic-listen').onclick=()=>{
    if (pending||stream) {
      if (draft) pause();
      disconnect();note('Mic off. Recordings remain available.');
    } else void enable();
  };
  $('mic-record').onclick=record;
  picker.onchange=()=>{selected=takes.find(t=>String(t.id)===picker.value);update();};
  $('mic-mute').onclick=()=>{pause();selected.muted=!selected.muted;panelTracks.render();update();roll.render();};
  target.onchange=retarget;
  strength.oninput=()=>{$('mic-percent').textContent=strength.value+'%';};
  strength.onchange=retarget;
  $('mic-remove').onclick=()=>{
    if (!selected||!confirm('Delete this audio take from the session? Save its WAV first to keep it.')) return;
    pause();takes=takes.filter(t=>t!==selected);selected=takes.at(-1)??null;
    panelTracks.render();update();roll.render();note('Take removed.');
  };
  for (const kind of ['raw','wet']) $('mic-'+kind).onclick=()=>{
    if (!selected) return;
    const t=selected;
    download(monoWav(kind==='raw'?t.raw:t.samples,t.rate),
      'XenStudio-'+t.id+'-'+(kind==='raw'?'original':'tuned')+'-'+t.start.toFixed(3)+'s.wav','audio/wav');
  };
  $('mic-import').onclick=()=>$('mic-file').click();
  $('mic-file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';
    if (!file||draft||pending) return;
    if (file.size>32*1024*1024||takes.length>=8) {note('Limit of 32 MB per file and eight takes.',true);return;}
    pause();
    const token=request;
    try {
      await audio.prepare({retryResume:true});
      const ctx=audio.getMixInput().context;
      const buffer=await ctx.decodeAudioData(await file.arrayBuffer());
      if (token!==request||draft||takes.length>=8) return;
      if (buffer.duration>maxTakeSeconds) throw Error('Choose a recording up to 2 minutes.');
      const t=makeTake(buffer.sampleRate);
      t.start=recordingStart(file.name) ?? t.start;
      t.raw=buffer.getChannelData(0).slice();
      keep(t);
    } catch(e) {note('Load audio: '+e.message,true);}
  };
  panel.addEventListener('toggle',()=>{if (panel.matches(':popover-open')) {syncTargets();update();}});
  return {
    drawMarker:()=>{if (stream) marker.redraw();},start,reset,busy,active,
    selectTrack:id=>{
      const t=takes.find(t=>t.track===id);
      if(t){selected=t;update();}
    },
    recordingOn:id=>{
      const t=takes.find(t=>t.track===id);
      return t?{raw:t.raw,rate:t.rate,muted:t.muted,toggle:()=>{pause();t.muted=!t.muted;update();roll.render();}}:null;
    },
    hasTakes:()=>!!(draft||takes.length),
    recording:()=>!!draft,
    extents:()=>active().map(t=>{
      const pitchCurve=[];
      for (const p of [...t.trace,...(t.tuned??[])]) if (p.hz) pitchCurve.push({pitch:hzToPitch(p.hz)});
      if (!pitchCurve.length) pitchCurve.push({pitch:hzToPitch(110)},{pitch:hzToPitch(880)});
      return {start:t.start,duration:t.samples.length/t.rate,pitchCurve};
    }),
    end:()=>Math.max(draft?draft.start+maxTakeSeconds:0,takeEnd(active())),
    stopped:finish,
    hide:()=>{if (draft) pause();disconnect();}
  };
}
