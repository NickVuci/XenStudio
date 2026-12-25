/** The whole Tuning panel, from the + that adds a tuning. On a phone that is behind More. */
export async function openTuningRail(page){
 await page.locator('#add-tuning').click();const more=page.locator('#tuning-panel').getByRole('button',{name:'More kinds of tuning'});
 if(await more.count())await more.click();
 await page.locator('#pitch-settings').click();
}
// Panels that used to live in Properties now sit in the Tuning rail
// (tuning colours, Advanced references) and the Instrument panel's Mix tab
// (buses, mixer, expression). Open whichever holds the element.
export async function reveal(page,id){
 if(id==='recovery-menu')await openCommands(page);
 const where=await page.locator('#'+id).evaluate(el=>({rail:!!el.closest('#tuning-rail-panel'),railOpen:document.getElementById('tuning-rail').dataset.expanded==='true',
  picker:!!el.closest('#sound-picker'),pickerOpen:document.getElementById('sound-picker').open,
  mix:!!el.closest('#instrument-mix'),mixHidden:document.getElementById('instrument-mix').hidden}));
 if(where.rail&&!where.railOpen){await openTuningRail(page);}
 if(where.picker&&!where.pickerOpen)await page.locator('#sound-picker > summary').click();
 if(where.mix&&where.mixHidden)await page.locator('#instrument-tab-mix').click();
}

// The tabs work once the app has started, which matters just after a reload.
const started=page=>page.waitForFunction(()=>!document.getElementById('commands')||document.getElementById('commands').dataset.open);
// The commands are under five tabs, and some of them in settings that close by themselves. Before any action on one of
// them, this opens its tab, and the settings it is in, as a person would. phone-browser.mjs and systems-browser.mjs check
// that the tabs can be reached.
export async function followMenus(browser){
 const page=await browser.newPage(),locator=Object.getPrototypeOf(page.locator('body'));await page.close();
 if(locator.followsMenus)return;
 locator.followsMenus=true;
 const open=async(target,settings)=>{
  if(!await target.count())return;
  await started(target.page());
  const at=await target.first().evaluate(el=>({tab:el.closest('.menu-pane[hidden]')&&!el.closest('.sound-picker-body')?el.closest('.menu-pane').id:'',
   set:el.closest('.menu-body')?.parentElement.open===false?el.closest('.menu-set').id:''}));
  const press=target.page().locator('[aria-controls='+at.tab+']');
  if(at.tab)await press.evaluate(tab=>tab.click());
  if(at.set&&settings)await target.page().locator('#'+at.set+' > summary').evaluate(summary=>summary.click());
 };
 for(const action of ['click','tap','check','uncheck','fill','selectOption','press']){
  const act=locator[action];
  locator[action]=async function(...args){await open(this,true);return act.apply(this,args);};
 }
}

export async function openCommands(page,id='more-menu'){
 await started(page);
 const menu=page.locator('#'+id),tabbed=await menu.evaluate(element=>element.matches('.menu-pane'));
 if(tabbed){if(await menu.evaluate(element=>element.hidden))await page.locator('[aria-controls='+id+']').click();}
 else if(!await menu.evaluate(element=>element.open))await menu.locator(':scope > summary').click();
}
export async function editCommand(page,id,touch=false){
 await openCommands(page,'selection-menu');
 const action=page.locator('#'+id);
 if(touch)await action.tap();else await action.click();
}
export async function muteDrawing(page){
 await openCommands(page);
 await page.locator('#audition').uncheck();
}

export async function seekTo(page,seconds){
 await openCommands(page,'view-menu');
 await page.locator('#seek').fill(String(seconds));
 await page.locator('#seek').press('Enter');
}

// The bars that pan and zoom, with the exact ends of the view, are a choice on a phone.
export const showBars=page=>page.locator('#phone-bars').evaluate(box=>{if(!box.checked)box.click();});
