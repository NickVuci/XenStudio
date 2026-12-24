// Panels that used to live in Properties now sit in the Tuning rail
// (tuning colours, Advanced references) and the Instrument panel's Mix tab
// (buses, mixer, expression). Open whichever holds the element.
export async function reveal(page,id){
 if(id==='recovery-menu')await openCommands(page);
 const where=await page.locator('#'+id).evaluate(el=>({rail:!!el.closest('#tuning-rail-panel'),railOpen:document.getElementById('tuning-rail').dataset.expanded==='true',
  picker:!!el.closest('#sound-picker'),pickerOpen:document.getElementById('sound-picker').open,
  mix:!!el.closest('#instrument-mix'),mixHidden:document.getElementById('instrument-mix').hidden}));
 if(where.rail&&!where.railOpen){await page.locator('#add-tuning').click();await page.locator('#pitch-settings').click();}
 if(where.picker&&!where.pickerOpen)await page.locator('#sound-picker > summary').click();
 if(where.mix&&where.mixHidden)await page.locator('#instrument-tab-mix').click();
}

// Follow the normal disclosure path, including when a previous action closed it.
export async function openCommands(page,id='more-menu'){
 const menu=page.locator('#'+id);
 if(!await menu.evaluate(element=>element.open))await menu.locator(':scope > summary').click();
}
export async function editCommand(page,id,touch=false){
 await openCommands(page,'selection-menu');
 const action=page.locator('#'+id);
 if(touch)await action.tap();else await action.click();
}
export async function muteDrawing(page){
 await openCommands(page);
 await page.locator('#audition').uncheck();
 await page.locator('#more-menu > summary').click();
}

// Seek lives in the View popover. Return to the roll after committing it.
export async function seekTo(page,seconds){
 const input=page.locator('#seek'),menu=page.locator('#view-menu');
 if(!await input.isVisible())await menu.click();
 await input.fill(String(seconds));
 await input.press('Enter');
 if(await input.isVisible())await menu.click();
}

// The bars that pan and zoom, with the exact ends of the view, are a choice on a phone.
export const showBars=page=>page.locator('#phone-bars').evaluate(box=>{if(!box.checked)box.click();});
