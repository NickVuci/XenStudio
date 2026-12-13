// The optional `tracks` section of xen-workstation-project-v1 (owner-approved
// schema extension). A track groups notes and carries their defaults: the
// tuning that is drawn and snapped to while the track is active, the rhythm
// lane that is snapped to, and the instrument that new notes on the track
// play with.
//
// "tracks": [
//   {"id":"t1","name":"Track 1","tuning":"tuning","rhythm":"main","instrument":"i1"},
//   {"id":"t2","name":"Bass","tuning":"edo22","events":["e4","e7"]}
// ]
//
// - The first track holds every note that no other track lists, so it never
//   stores `events`, and a project from before tracks is simply one track.
// - `tuning` is a tonal reference id (the Tuning rail's own is "tuning"),
//   `rhythm` a rhythm grid id and `instrument` a sound instrument id. They are
//   defaults, referenced loosely like guide styles: an id that no longer
//   exists is ignored, never an error.
// - Event ids that are not in the music are dropped, and an event listed by
//   two tracks stays with the first, so the section is always canonical.
// - Written only when there is more than one track or the one track has a
//   default, so a project without tracks is byte-identical to before.
// Tracks never change music, rhythm, tuning or sound by themselves.
import {record,reject} from '../../packages/xen-music/strict-json.mjs';

export const TRACK_LIMITS=Object.freeze({tracks:64,name:80,id:64});
const ID=/^[A-Za-z0-9_-]+$/;
const KEYS=['id','name','rootHz','tuning','rhythm','instrument','events'];
const DEFAULTS=['rootHz','tuning','rhythm','instrument'];
const freeze=Object.freeze;
const validated=new WeakSet();

function checkId(v,path,what){
 if(typeof v!=='string'||!v||v.length>TRACK_LIMITS.id||!ID.test(v))reject('ID',path,'invalid '+what+' id.');
 return v;
}
function refId(v,path){
 if(typeof v!=='string'||!v||v.length>128||/[\u0000-\u001f]/.test(v))reject('ID',path,'invalid id.');
 return v;
}
/**
 * Validate and canonicalise a tracks section against the live event ids.
 * Returns null when there is nothing to store.
 */
export function validateTracks(raw,eventIds){
 if(raw===null||raw===undefined)return null;
 const live=new Set(eventIds);
 if(validated.has(raw)){
  // Already canonical: only membership can have gone stale.
  if(raw.every(t=>(t.events??[]).every(id=>live.has(id))))return raw;
 }
 if(!Array.isArray(raw))reject('TYPE','$.tracks','expected a list of tracks.');
 if(raw.length>TRACK_LIMITS.tracks)reject('LIMIT','$.tracks','at most '+TRACK_LIMITS.tracks+' tracks.');
 const ids=new Set(),claimed=new Set(),out=[];
 raw.forEach((t,i)=>{
  const path='$.tracks['+i+']';record(t,['id','name'],KEYS.slice(2),path);
  const id=checkId(t.id,path+'.id','track');if(ids.has(id))reject('ID',path+'.id','duplicate track id.');ids.add(id);
  if(typeof t.name!=='string'||!t.name.trim()||t.name.length>TRACK_LIMITS.name||/[\u0000-\u001f]/.test(t.name))reject('STRING',path+'.name','expected a name of 1–'+TRACK_LIMITS.name+' characters.');
  const track={id,name:t.name};
  for(const k of DEFAULTS)if(Object.hasOwn(t,k)&&t[k]!==null){
   if(k==='rootHz'){
    if(!Number.isFinite(t[k])||t[k]<15||t[k]>16000)reject('RANGE',path+'.rootHz','Root must be 15–16000 Hz.');
    track.rootHz=t[k];
   }else track[k]=refId(t[k],path+'.'+k);
  }
  if(Object.hasOwn(t,'events')){
   if(!Array.isArray(t.events))reject('TYPE',path+'.events','expected a list of event ids.');
   const events=[];
   t.events.forEach((e,j)=>{if(typeof e!=='string')reject('TYPE',path+'.events['+j+']','expected an event id.');if(i>0&&live.has(e)&&!claimed.has(e)){claimed.add(e);events.push(e);}});
   if(events.length)track.events=freeze(events);
  }
  out.push(freeze(track));
 });
 if(!out.length||(out.length===1&&out[0].id==="t1"&&out[0].name==="Track 1"&&!DEFAULTS.some(k=>k in out[0])))return null;
 const result=freeze(out);validated.add(result);return result;
}

/** One default track, for projects without a tracks section. */
export const DEFAULT_TRACK=freeze({id:'t1',name:'Track 1'});
/** The tracks of a document (never empty). */
export function readTracks(tracks){return tracks??freeze([DEFAULT_TRACK]);}
/** The track that holds an event. */
export function trackOf(tracks,eventId){
 const list=readTracks(tracks);
 return list.find((t,i)=>i>0&&t.events?.includes(eventId))??list[0];
}
/** Event ids of one track, in project order. */
export function eventsOf(tracks,trackId,eventIds){
 return eventIds.filter(id=>trackOf(tracks,id).id===trackId);
}
function freshId(list){let n=list.length+1;while(list.some(t=>t.id==='t'+n))n++;return 't'+n;}

/**
 * Changes, each returning plain (unvalidated) tracks:
 *  {kind:'add', name?}            → appends a track with the active track's defaults
 *  {kind:'remove', id}            → its notes go back to the first track
 *  {kind:'rename', id, name}
 *  {kind:'set', id, field, value} → tuning / rhythm / instrument (null clears)
 *  {kind:'move', id, events}      → puts these events on track id
 *  {kind:'order', id, delta}      → moves a track up or down (the first stays first
 *                                   only if it is not moved; its notes move with it)
 */
export function withTrackChange(tracks,change){
 const list=readTracks(tracks).map(t=>({...t,events:[...(t.events??[])]}));
 const find=id=>{const t=list.find(x=>x.id===id);if(!t)throw RangeError('No track '+id+'.');return t;};
 switch(change.kind){
  case 'add':{
   if(list.length>=TRACK_LIMITS.tracks)throw RangeError('At most '+TRACK_LIMITS.tracks+' tracks.');
   const id=change.id??freshId(list),from=change.from?find(change.from):null,t={id,name:(change.name??'').trim()||'Track '+(list.length+1),events:[]};
   if(from)for(const k of DEFAULTS)if(from[k])t[k]=from[k];
   list.push(t);break;
  }
  case 'copy':{
   const source=find(change.id);
   for(const t of list)for(const k of DEFAULTS){
    if(k in source)t[k]=source[k];else delete t[k];
   }
   break;
  }
  case 'remove':{
   if(list.length<=1)throw RangeError('A project keeps at least one track.');
   const i=list.findIndex(t=>t.id===change.id);if(i<0)throw RangeError('No track '+change.id+'.');
   // Notes of a removed track are no longer listed, so they join the first track.
   list.splice(i,1);list[0].events=[];
   break;
  }
  case 'rename':{const name=String(change.name??'').trim();if(!name)throw RangeError('A track needs a name.');find(change.id).name=name.slice(0,TRACK_LIMITS.name);break;}
  case 'set':{
   if(!DEFAULTS.includes(change.field))throw RangeError('Unknown track default.');
   const t=find(change.id);if(change.value===null||change.value===undefined||change.value==='')delete t[change.field];else t[change.field]=change.field==='rootHz'?Number(change.value):String(change.value);break;
  }
  case 'move':{
   const t=find(change.id),ids=new Set(change.events);
   for(const x of list)x.events=x.events.filter(e=>!ids.has(e));
   if(list[0]!==t)t.events.push(...change.events);
   break;
  }
  case 'order':{
   const i=list.findIndex(t=>t.id===change.id),j=i+change.delta;
   if(i<0||j<0||j>=list.length)return tracks;
   // The first track owns every unlisted note: make the membership explicit
   // before reordering, then implicit again for the new first track.
   const all=change.eventIds??[];
   const owner=new Map();for(const e of all)owner.set(e,trackOf(tracks,e).id);
   [list[i],list[j]]=[list[j],list[i]];
   for(const t of list)t.events=all.filter(e=>owner.get(e)===t.id);
   list[0].events=[];
   break;
  }
  default:throw RangeError('Unknown track change.');
 }
 return list.map(t=>{const o={id:t.id,name:t.name};for(const k of DEFAULTS)if(t[k])o[k]=t[k];if(t.events.length)o.events=t.events;return o;});
}
/** Put newly created events on a track (used when notes are drawn). */
export function withNewEvents(tracks,trackId,newIds){
 if(!newIds.length)return tracks;
 const list=readTracks(tracks);
 if(!list.length||list[0].id===trackId||!list.some(t=>t.id===trackId))return tracks;
 return withTrackChange(tracks,{kind:'move',id:trackId,events:newIds});
}
