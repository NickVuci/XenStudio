// MIDI export menu beside Save/Load (B.08.1). Reads the current document,
// never edits it. All MIDI logic lives in midi-export.mjs.
import {exportMidi,midiAvailability,describeReport,DEFAULT_BEND,BEND_RANGES} from 'xencore/project';

const MODE_HELP={
 mpe:'Each note on its own channel with pitch bend: exact pitches and glides. Use an MPE synth (Surge XT, Vital, Pigments…) in Bitwig, Live or Reaper.',
 split:'One ordinary track per voice, each with its own pitch bend. Works with any VST: one instance per track.',
 tuning:'Plain notes plus .scl, .kbm and .tun files of the tuning panel\'s tuning (a .zip). For Scala- or MTS-ESP-aware synths.'
};

export function createMidiPanel({$,getDocument,download,status}){
 const menu=$('midi-options'),help=$('midi-mode-help'),range=$('midi-bend'),rangeRow=$('midi-bend-row'),result=$('midi-result'),button=$('midi-export');
 const radios=[...menu.querySelectorAll('input[name=midi-mode]')];
 let rangeTouched=false;
 const mode=()=>radios.find(r=>r.checked)?.value??'mpe';
 function sync(){
  const doc=getDocument(),why=midiAvailability(doc);
  for(const r of radios){
   r.disabled=!!why[r.value]&&r.value==='tuning'&&!why.mpe;
   r.closest('label').title=why[r.value]??'';
  }
  if(radios.find(r=>r.checked)?.disabled)radios[0].checked=true;
  const m=mode();
  help.textContent=MODE_HELP[m]+(why[m]?' '+why[m]:'');
  rangeRow.hidden=m==='tuning';
  if(!rangeTouched)range.value=String(DEFAULT_BEND[m]??2);
  return why[m];
 }
 for(const r of radios)r.addEventListener('change',()=>{result.textContent='';sync();});
 range.addEventListener('change',()=>{rangeTouched=true;});
 menu.addEventListener('toggle',()=>{if(menu.open){result.textContent='';sync();}});
 button.addEventListener('click',()=>{
  const why=sync();
  if(why){status('MIDI export: '+why,true);return;}
  try{
   const m=mode(),out=exportMidi(getDocument(),{mode:m,bendRange:m==='tuning'?undefined:Number(range.value)});
   download(out.download.bytes,out.download.name,out.download.type);
   const text=describeReport(out.report);
   result.textContent=text+(m==='tuning'?'':' Set the synth\'s pitch-bend range to ±'+out.report.bendRange+'.');
   result.dataset.error='false';
   status('MIDI export requested: '+out.download.name+'. '+text);
  }catch(e){result.textContent='Export failed: '+e.message;result.dataset.error='true';status('MIDI export failed: '+e.message,true);}
 });
 range.replaceChildren(...BEND_RANGES.map(n=>{const o=document.createElement('option');o.value=String(n);o.textContent='±'+n+' semitones';return o;}));
 sync();
 return {sync};
}
