// B.07.2 (B07-D15): rhythm controls moved from the Properties disclosure into
// the bottom rhythm rail with unchanged IDs. Tests open the rail instead of
// the old <details id="rhythm-panel">; nothing else about them changes.
export async function openRhythmRail(page){
 const rail=page.locator('#rhythm-panel');
 if(await rail.getAttribute('data-expanded')!=='true'){await page.locator('#studio-add').click();await page.locator('#add-rhythm').click();await page.locator('#more-beat').click();}
 await page.locator('#rhythm-rail-body').waitFor();
}
// B.07.7: per-level Show/Snap/Click sit under each lane's chevron, and the
// exact grid form under "Exact settings". Tests open them before using them.
export async function openLaneLevels(page,id){
 await openRhythmRail(page);
 const lanes=page.locator('[data-rhythm-section=references]');if(await lanes.getAttribute('aria-current')!=='true')await lanes.click();
 const ids=id?[id]:await page.locator('.rhythm-lane').evaluateAll(l=>l.map(x=>x.dataset.grid));
 for(const g of ids){const b=page.locator('.rhythm-lane[data-grid="'+g+'"] .rhythm-lane-chevron');if(await b.getAttribute('aria-expanded')!=='true')await b.click();}
}
export async function openLaneExact(page){
 await openRhythmRail(page);
 const lanes=page.locator('[data-rhythm-section=references]');if(await lanes.getAttribute('aria-current')!=='true')await lanes.click();
 const x=page.locator('#rhythm-exact');if(!await x.evaluate(e=>e.open))await x.locator(':scope > summary').click();
}
