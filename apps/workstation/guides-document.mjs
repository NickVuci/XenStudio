// The optional `guides` section of xen-workstation-project-v1: how the piano
// roll draws its guides. Display only: it never changes music, rhythm or
// tuning, never affects snapping or clicks, and a project without it is
// byte-identical to before (written only when it differs from the defaults).
//
// {
//   "grid": true,                                  // seconds/Hz lines (default off)
//   "rhythm": {"<grid id>": {color, opacity, line, hidden, levels}},
//   "tonal":  {"<reference id>": {color, opacity, line, hidden}}
// }
// Every style field is optional; `hidden` is only ever `true`.
// `levels` (rhythm lanes only, B.07.7d, owner-approved schema extension):
// {"<level id>": {"show": false, "snap": false, "click": true|false}} records
// only the choices that differ from the defaults (every level drawn and
// snapped; cycle and pulse levels clicked), so a project that keeps the
// defaults writes nothing new. These choices are what the lane's Show, Snap
// and Click toggles save; they never change music or rhythm.
import {record,reject} from '../../packages/xen-music/strict-json.mjs';

export const GUIDE_LINES=Object.freeze(['solid','dashed','dotted']);
export const GUIDE_LIMITS=Object.freeze({entries:256,idLength:128});
export const OPACITY_RANGE=Object.freeze({min:.05,max:1});
const STYLE_KEYS=['color','opacity','line','hidden'],RHYTHM_KEYS=[...STYLE_KEYS,'levels'],CHOICE_KEYS=['show','snap','click'];
const COLOR=/^#[0-9a-f]{6}$/;
const dangerous=new Set(['__proto__','constructor','prototype']);
const freeze=Object.freeze;
const validated=new WeakSet();

function checkLevels(raw,path){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))reject('FIELDS',path,'expected an object map.');
 const keys=Object.keys(raw);
 if(keys.length>GUIDE_LIMITS.entries)reject('LIMIT',path,'too many entries (at most '+GUIDE_LIMITS.entries+').');
 const out={};
 for(const k of keys.sort()){
  if(dangerous.has(k)||!k||k.length>GUIDE_LIMITS.idLength||/[\u0000-\u001f]/.test(k))reject('ID',path,'invalid level id.');
  const v=raw[k],p=path+'['+JSON.stringify(k)+']';record(v,[],CHOICE_KEYS,p);
  const choice={};
  for(const c of CHOICE_KEYS)if(Object.hasOwn(v,c)){if(typeof v[c]!=='boolean')reject('TYPE',p+'.'+c,'expected true or false.');choice[c]=v[c];}
  if(Object.keys(choice).length)out[k]=freeze(choice);
 }
 return Object.keys(out).length?freeze(out):null;
}
function checkStyle(raw,path,kind){
 record(raw,[],kind==='rhythm'?RHYTHM_KEYS:STYLE_KEYS,path);
 const out={};
 if(Object.hasOwn(raw,'color')){if(typeof raw.color!=='string'||!COLOR.test(raw.color))reject('STRING',path+'.color','expected a colour like #1a2b3c.');out.color=raw.color;}
 if(Object.hasOwn(raw,'opacity')){
  if(typeof raw.opacity!=='number'||!Number.isFinite(raw.opacity)||raw.opacity<OPACITY_RANGE.min||raw.opacity>OPACITY_RANGE.max)reject('RANGE',path+'.opacity','expected a number from 0.05 to 1.');
  out.opacity=raw.opacity;
 }
 if(Object.hasOwn(raw,'line')){if(!GUIDE_LINES.includes(raw.line))reject('ENUM',path+'.line','expected solid, dashed or dotted.');out.line=raw.line;}
 if(Object.hasOwn(raw,'hidden')){if(raw.hidden!==true)reject('TYPE',path+'.hidden','only true is stored; omit the field to show the guide.');out.hidden=true;}
 if(Object.hasOwn(raw,'levels')){const levels=checkLevels(raw.levels,path+'.levels');if(levels)out.levels=levels;}
 return Object.keys(out).length?freeze(out):null;
}
function checkMap(raw,path,kind){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))reject('FIELDS',path,'expected an object map.');
 const keys=Object.keys(raw);
 if(keys.length>GUIDE_LIMITS.entries)reject('LIMIT',path,'too many entries (at most '+GUIDE_LIMITS.entries+').');
 const out={};
 for(const k of keys.sort()){
  if(dangerous.has(k)||!k||k.length>GUIDE_LIMITS.idLength||/[\u0000-\u001f]/.test(k))reject('ID',path,'invalid guide id.');
  const s=checkStyle(raw[k],path+'['+JSON.stringify(k)+']',kind);if(s)out[k]=s;
 }
 return freeze(out);
}
/**
 * Validate and canonicalise a guides section. Returns null for the defaults
 * (no grid lines, no styles), so such a project writes no `guides` key.
 * Styles for ids that no longer exist are kept (they are harmless and come
 * back into use if the guide does); the editor prunes them when it writes.
 */
export function validateGuides(raw){
 if(raw===null||raw===undefined)return null;
 if(validated.has(raw))return raw;
 record(raw,[],['grid','rhythm','tonal'],'$.guides');
 if(Object.hasOwn(raw,'grid')&&typeof raw.grid!=='boolean')reject('TYPE','$.guides.grid','expected true or false.');
 const rhythm=Object.hasOwn(raw,'rhythm')?checkMap(raw.rhythm,'$.guides.rhythm','rhythm'):freeze({});
 const tonal=Object.hasOwn(raw,'tonal')?checkMap(raw.tonal,'$.guides.tonal','tonal'):freeze({});
 const out={};
 if(raw.grid===true)out.grid=true;
 if(Object.keys(rhythm).length)out.rhythm=rhythm;
 if(Object.keys(tonal).length)out.tonal=tonal;
 if(!Object.keys(out).length)return null;
 const result=freeze(out);validated.add(result);return result;
}
export const EMPTY_GUIDES=freeze({});
/** Read access with defaults. */
export function readGuides(guides){
 const g=guides??EMPTY_GUIDES;
 return freeze({grid:g.grid===true,rhythm:g.rhythm??freeze({}),tonal:g.tonal??freeze({})});
}
/**
 * One change to a guides section: `{grid:boolean}` or
 * `{kind:'rhythm'|'tonal', id, style:{...}|null}` (null clears the style;
 * a style field set to undefined or null removes that field). `live` lists
 * the ids that exist now; styles for other ids are pruned.
 */
export function withGuideChange(guides,change,{rhythmIds,tonalIds}){
 const g=readGuides(guides),next={grid:g.grid,rhythm:{...g.rhythm},tonal:{...g.tonal}};
 if(Object.hasOwn(change,'grid'))next.grid=!!change.grid;
 if(change.kind){
  if(!['rhythm','tonal'].includes(change.kind))throw new RangeError('Unknown guide kind.');
  const map=next[change.kind],merged={...(map[change.id]??{})};
  if(change.style===null)delete map[change.id];
  else{
   for(const [k,v] of Object.entries(change.style)){if(v===undefined||v===null||v===false&&k==='hidden')delete merged[k];else merged[k]=v;}
   if(Object.keys(merged).length)map[change.id]=merged;else delete map[change.id];
  }
 }
 const prune=(map,ids)=>Object.fromEntries(Object.entries(map).filter(([k])=>ids.includes(k)));
 return validateGuides({grid:next.grid,rhythm:prune(next.rhythm,rhythmIds),tonal:prune(next.tonal,tonalIds)});
}

// ---- Display defaults ---------------------------------------------------------
// The first guide of each kind keeps the theme accent; later ones take a
// distinct colour so several guides read apart without any setup.
export const GUIDE_PALETTE=freeze(['#d9822b','#2aa876','#b04fc4','#c0392b','#7f8c2d','#1f9bb4','#8e6c3e','#d6458a']);
export const DEFAULT_OPACITY=freeze({rhythm:.7,tonal:.55});
/** Effective style for a guide at `index` among its kind (style fields win). */
export function effectiveStyle(style,index,kind){
 // Tunings start half-way round the palette so a second grid and a second
 // tuning never share a default colour.
 const offset=kind==='tonal'?GUIDE_PALETTE.length/2:0;
 return freeze({color:style?.color??(index>0?GUIDE_PALETTE[(index-1+offset)%GUIDE_PALETTE.length]:null),
  opacity:style?.opacity??null,line:style?.line??null,hidden:style?.hidden===true,defaultOpacity:DEFAULT_OPACITY[kind]});
}
/** SVG dash array for a chosen line style, in CSS pixels. */
export function dashFor(line){return line==='dashed'?'6 4':line==='dotted'?'1.5 3':line==='solid'?'none':null;}

// The tuning panel keeps its scale as a second reference over its tuning; both
// draw as one guide, so the scale is styled with its tuning.
const RAIL_TUNING='tuning',RAIL_SCALE='scale';
export function tonalStyleKey(referenceId,context){
 return referenceId===RAIL_SCALE&&context?.collection.references.some(r=>r.id===RAIL_TUNING)?RAIL_TUNING:referenceId;
}
/** Styleable tonal guides in reference order (one per tuning, scale folded in). */
export function tonalStyleKeys(context){
 return [...new Set((context?.collection.references??[]).map(r=>tonalStyleKey(r.id,context)))];
}
