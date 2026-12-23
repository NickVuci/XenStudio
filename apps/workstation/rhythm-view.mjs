// What the Rhythm bar remembers while the app is open, and how tall it may be. Never saved in a project,
// never in its history.
const freeze=Object.freeze;
export const DEFAULT_VIEW=freeze({guides:false,snap:false,click:false,newAnchor:'seconds',coincidence:'merge',clickOnly:false,clickEnd:60});
export function reconcileView(view,doc){
 const grids=(doc.rhythm?.grids.length??0)>0,mapped=!!doc.project.tempoMap;
 let next={...view};
 if(!grids)next={...next,guides:false,snap:false,click:false};
 if(!mapped)next.newAnchor='seconds';
 if(!next.click)next.clickOnly=false;
 return freeze(next);
}
export const RAIL_HEIGHT=freeze({min:140,initial:220,step:16});
export function clampRailHeight(px,viewportHeight){
 const max=Math.max(RAIL_HEIGHT.min,Math.min(420,Math.round(viewportHeight*.5)));
 // +Infinity means "the maximum" (End key, aria-valuemax); NaN falls back to the default.
 return Math.max(RAIL_HEIGHT.min,Math.min(max,Math.round(px===Infinity?max:Number.isFinite(px)?px:RAIL_HEIGHT.initial)));
}
