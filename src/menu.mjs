/* eslint-env browser */
// The menu in the top bar: five tabs, and the commands of one of them side by side. On a phone the commands lie over the
// row of tracks until the tab is pressed again. A command with settings is a <details class="menu-set">; they open under it.
const $=id=>document.getElementById(id);

export function installMenu({isPhone}){
 const line=document.querySelector('.command-line'),bar=$('commands'),tabs=[...$('menu-tabs').children];
 const sets=[...bar.querySelectorAll('.menu-set')],pane=tab=>$(tab.getAttribute('aria-controls'));
 let shown=null;
 // A preview is drawn on the roll. It stays while the roll is moved to see it, or the project saved, until other settings open.
 const previewing=set=>!!set.querySelector('#transform-preview:not([hidden]),#identity-preview:not([hidden])');
 const closeSets=()=>{for(const set of sets)if(!previewing(set))set.open=false;};
 function show(tab){
  if(tab!==shown)closeSets();
  shown=tab;
  for(const t of tabs){
   t.setAttribute('aria-selected',String(t===tab));t.tabIndex=t===(tab??tabs[0])?0:-1;
   pane(t).hidden=t!==tab;
  }
  bar.dataset.open=String(!!tab);bar.scrollLeft=0;
 }
 // Settings hang from the bar, under their command, and never past the edge of the window.
 function place(set){
  const body=set.lastElementChild,phone=isPhone(),top=(phone?bar:line).getBoundingClientRect().bottom+(phone?0:4);
  body.style.top=top+'px';
  body.style.maxHeight=(phone?innerHeight*.62:innerHeight-top-16)+'px';
  body.style.left=phone?'0':Math.max(8,Math.min(set.firstElementChild.getBoundingClientRect().left,innerWidth-body.offsetWidth-8))+'px';
 }
 for(const set of sets)set.addEventListener('toggle',()=>{if(!set.open)return;for(const other of sets)if(other!==set)other.open=false;place(set);});
 for(const tab of tabs)tab.onclick=()=>show(isPhone()&&tab===shown?null:tab);
 $('menu-tabs').addEventListener('keydown',e=>{
  const step={ArrowRight:1,ArrowLeft:-1}[e.key];if(!step)return;
  const next=tabs[(tabs.indexOf(e.target.closest('[role=tab]'))+step+tabs.length)%tabs.length];
  e.preventDefault();show(next);next.focus();
 });
 // What needs a selection stays in its place without one, and closes when the selection goes.
 for(const id of ['transform-panel','identity-panel']){
  const panel=$(id),summary=panel.querySelector('summary');
  const sync=()=>{
   summary.setAttribute('aria-disabled',String(panel.hidden));summary.tabIndex=panel.hidden?-1:0;
   if(panel.hidden)panel.querySelector('.menu-set').open=false;
  };
  new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['hidden']});sync();
 }
 document.addEventListener('pointerdown',e=>{
  const set=sets.find(s=>s.open);
  if(set&&!previewing(set)&&!set.contains(e.target)&&!e.target.closest('dialog,[popover]'))set.open=false;
 });
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||e.defaultPrevented||e.target.closest('input,select,textarea')||document.querySelector('dialog[open],[popover]:popover-open'))return;
  const set=sets.find(s=>s.open);
  if(!set&&!(isPhone()&&shown))return;
  e.preventDefault();e.stopPropagation();
  if(set){set.open=false;set.firstElementChild.focus();}else{const tab=shown;show(null);tab.focus();}
 },true);
 // The wider page always has one tab open. On a phone the tracks come first.
 const home=()=>show(isPhone()?null:shown??$('file-menu-tab'));
 matchMedia('(max-width:600px)').addEventListener('change',home);
 home();
 return {resize(){for(const set of sets)if(set.open)place(set);}};
}
