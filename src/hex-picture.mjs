// One physical grid for the piano roll, the layout preview and the chord pictures.
import {HEX_KEYS} from 'xencore/project';

const SVG='http://www.w3.org/2000/svg',CORNER=1/Math.sqrt(3),TALL=Math.sqrt(3)/2;
/** A key's width in a picture. */
export const UNIT=40;
const make=(ns,tag,attributes,...inside)=>{const n=ns?document.createElementNS(ns,tag):document.createElement(tag);for(const k in attributes)n.setAttribute(k,attributes[k]);n.append(...inside);return n;};
export const el=(tag,attributes={},...inside)=>make(null,tag,attributes,...inside),svg=(tag,attributes={},...inside)=>make(SVG,tag,attributes,...inside);
// The seven command buttons at the left play nothing, so they are left out, and the outline is close around the keys. The knob,
// which goes through the notes and plays them, has a tab at the left edge and shows which way round the board is. It is where the
// maker's drawing has it, but less than a row higher, in the gap beside a short row, so that the keys stay large: https://github.com/shapingthesilence/HexBoard/blob/main/web/src/manual/classic/generated/figures/board.svg
const KNOB={x:-5.06,y:2*TALL,r:.4,tab:.56};
const EDGE={left:-5.4,right:5.4,top:6*TALL+.95,bottom:-7*TALL-.95};
/** A place on the board once it is turned to the right by an angle. Both are in key widths; `y` is downwards after it. */
export const turned=(p,angle)=>({x:p.x*Math.cos(angle)+p.y*Math.sin(angle),y:p.x*Math.sin(angle)-p.y*Math.cos(angle)});
export const hexagon=(at,angle,r=CORNER)=>Array.from({length:6},(_,i)=>{const a=(i*60+30)*Math.PI/180-angle;return ((at.x+r*Math.cos(a))*UNIT).toFixed(2)+','+((at.y-r*Math.sin(a))*UNIT).toFixed(2);}).join(' ');
/** The outline of the board, with corners as round as `r`. */
function outline(angle,r){
 const corners=[[EDGE.left,EDGE.top],[EDGE.right,EDGE.top],[EDGE.right,EDGE.bottom],[EDGE.left,EDGE.bottom]].map(([x,y])=>turned({x,y},angle));
 const toward=(a,b)=>{const d=Math.hypot(b.x-a.x,b.y-a.y);return [(a.x+(b.x-a.x)*r/d)*UNIT,(a.y+(b.y-a.y)*r/d)*UNIT].map(n=>n.toFixed(2)).join(' ');};
 return corners.map((c,i)=>(i?'L':'M')+toward(c,corners.at(i-1))+'Q'+[c.x*UNIT,c.y*UNIT].map(n=>n.toFixed(2)).join(' ')+' '+toward(c,corners[(i+1)%4])).join('')+'Z';
}
/** The tab and the knob on it, as what lies under the outline of the board and what lies over it. */
function knob(angle){
 const at=turned(KNOB,angle),[cx,cy]=[at.x*UNIT,at.y*UNIT].map(n=>n.toFixed(2)),round=(k,r)=>svg('circle',{class:k,cx,cy,r:(r*UNIT).toFixed(2)});
 const [x1,y1,x2,y2]=[.3,.72].flatMap(d=>{const p=turned({x:KNOB.x,y:KNOB.y+d*KNOB.r},angle);return [p.x*UNIT,p.y*UNIT];}).map(n=>n.toFixed(2));
 return {under:round('hex-body',KNOB.tab),over:svg('g',{class:'hex-knob'},svg('title',{},'The knob of the board: turn it for the next notes, press it to play'),round('hex-tab',KNOB.tab-.01),round('hex-dial',KNOB.r),svg('line',{class:'hex-point',x1,y1,x2,y2}))};
}
 /** A key's name, in the middle of it. A ratio stands as a fraction. */
export function keyName(text,at,period){
  const x=(at.x*UNIT).toFixed(2),y=(at.y*UNIT).toFixed(2),ratio=/^(\d+)\/(\d+)$/.exec(text);
  if(period!==undefined){
   const label=svg('text',{x,y,class:'hex-with-period'},svg('tspan',{x,dy:'-.03em'},text),
    svg('tspan',{x,dy:'1.17em',class:'hex-period'},(period>0?'+':'')+period+'P'));
   if(text.length>3)label.firstChild.setAttribute('font-size',(3.7/text.length)+'em');
   return label;
  }
  if(!ratio)return svg('text',{x,y,dy:'.36em'},text);
  return svg('text',{x,y,class:'ratio'},svg('tspan',{x,dy:'-.27em'},ratio[1]),svg('tspan',{x,dy:'.06em'},'_'.repeat(Math.max(ratio[1].length,ratio[2].length))),svg('tspan',{x,dy:'1.01em'},ratio[2]));
 }

export function boardPicture(map,angle,labels,{title,level=false,outside=new Set(),periodLabels=false}){
  const spots=new Map(map.keys.map(k=>[k.index,turned(k,angle)]));
  // The labels are for one octave, which can be several periods.
  const labelOf=k=>labels[((k.step%labels.length)+labels.length)%labels.length];
  const keys=map.keys.map(k=>{
   const at=spots.get(k.index),g=svg('g',{class:'hex-key'+(k.root?' root':k.degree?'':' start')+(outside.has(k.memberId)?' out':''),
    'data-key':k.index,'data-layer':k.layer,'data-period':k.periodIndex,'data-step':k.step},svg('polygon',{points:hexagon(at,angle)}));
   if(labelOf(k))g.append(keyName(labelOf(k),at,periodLabels?k.periodIndex:undefined));
   return g;
  });
  const silent=map.conflicts?HEX_KEYS.filter(k=>!spots.has(k.index)).map(k=>{
   const at=turned(k,angle),conflict=map.conflicts.includes(k.index);
   const g=svg('g',{class:'hex-silent'+(conflict?' conflict':'')},svg('polygon',{points:hexagon(at,angle)}));
   if(conflict)g.append(keyName('×',at));
   return g;
  }):[];
  const lines=svg('g',{class:'hex-lines'}),others=svg('g',{class:'hex-marks'}),marks=svg('g',{class:'hex-marks'}),wheel=knob(angle),board=svg('g',{},
   wheel.under,svg('path',{class:'hex-body',d:outline(angle,level?1.7:.8)}),wheel.over,...silent,...keys.filter(k=>!k.matches('.start')),...keys.filter(k=>k.matches('.start')),others);
  const top=svg('g',{},marks),image=svg('svg',{class:'hex-picture',role:'img','aria-label':title},board,lines,top);
  // What has to fit: all of the board as it lies, but only its keys when it is level with the notes.
  const corners=[[EDGE.left,EDGE.top],[EDGE.right,EDGE.top],[EDGE.right,EDGE.bottom],[EDGE.left,EDGE.bottom]].map(([x,y])=>turned({x,y},angle)),places=level?[...spots.values()]:corners,room=level?.6:0,dial=turned(KNOB,angle);
  // The height of a level board is that of its notes alone.
  const range=k=>{const own=k==='x'||!level?[dial[k]-KNOB.tab,dial[k]+KNOB.tab]:[];return [Math.min(...places.map(p=>p[k]-room),...own),Math.max(...places.map(p=>p[k]+room),...own)];};
  const long=text=>/^\d+\/\d+$/.test(text)?Math.max(...text.split('/').map(t=>t.length)):text.length;
  return {periodLabels,angle,spots,labels,labelOf,image,board,top,lines,others,marks,across:range('x'),down:range('y'),longest:Math.max(1,...labels.map(long)),ratios:labels.some(t=>/^\d+\/\d+$/.test(t))};
}
