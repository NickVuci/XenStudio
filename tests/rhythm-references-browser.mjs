import {openMenu} from './reveal-helper.mjs';
// B.07.7 Lanes in the Rhythm bar (was B.07.3 References): one lane per grid
// with signature and subdivision chips, Show/Snap/Click saved in the project,
// aligned strips (accent clicks, drag offset), add/duplicate/rename/remove,
// exact settings, alignment, guide hierarchy and level-aware density.
// Musical data never changes through a lane edit.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {openRhythmRail,openLaneLevels,openLaneExact} from './rhythm-rail-helpers.mjs';
export async function verifyRhythmReferences(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),target=(g,l,k)=>page.locator('[data-grid-id="'+g+'"][data-level-id="'+l+'"][data-rhythm-target="'+k+'"]');
 const card=id=>page.locator('.rhythm-grid-card[data-grid="'+id+'"]'),action=(id,a)=>page.locator('[data-grid-action="'+a+'"][data-grid="'+id+'"]');
 const chip=(id,kind)=>page.locator('.rhythm-lane[data-grid="'+id+'"] [data-lane-chip="'+kind+'"]'),toggle=(id,kind)=>page.locator('[data-lane-toggle="'+kind+'"][data-grid="'+id+'"]');
 const pop=page.locator('.rhythm-lane-pop'),radio=name=>pop.getByRole('radio',{name,exact:true});
 async function save(){const d=page.waitForEvent('download');await openMenu(page);await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(doc){await q('file').setInputFiles({name:'references.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 const grid=(doc,id)=>doc.rhythm.grids.find(e=>e.id===id)?.grid;
 const undo=()=>q('undo').getAttribute('aria-label');
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await openRhythmRail(page);
  assert.match(await q('rhythm-targets').textContent(),/No lanes yet/);
  assert.equal(await page.locator('[data-rhythm-section=references]').textContent(),'Lanes');
  await q('rhythm-metre').selectOption('4/4');await q('rhythm-subdivision').selectOption('2');
  const base=await save();
  // Each lane reads as a time signature and subdivision; defaults write nothing to the file.
  assert.equal(await page.locator('.rhythm-grid-card').count(),1);
  assert.equal(await chip('main','signature').textContent(),'4/4');assert.equal(await chip('main','subdivision').textContent(),'÷2');
  assert.equal(base.guides,undefined,'default lane choices are not written');
  assert.equal(await toggle('main','show').getAttribute('aria-pressed'),'true');assert.equal(await toggle('main','snap').getAttribute('aria-pressed'),'true');
  assert.equal(await toggle('main','click').getAttribute('aria-pressed'),'mixed','subdivisions do not click by default');
  // R-021: every level is listed under the chevron; choices equal the defaults.
  assert.equal(await target('main','pulse','show').isVisible(),false,'levels start folded');
  await openLaneLevels(page,'main');
  for(const level of ['cycle','pulse','subdivision']){
   assert.equal(await target('main',level,'show').isChecked(),true);assert.equal(await target('main',level,'snap').isChecked(),true);
   assert.equal(await target('main',level,'click').isChecked(),level!=='subdivision');
  }
  assert.deepEqual(await card('main').locator('.rhythm-target-row > span').allTextContents(),['Bar','Beat','Subdivision']);
  assert.equal(await card('main').locator('.rhythm-grid-chain').textContent(),'pulse 4 › subdivision 8');
  assert.equal(await q('rhythm-alignment').textContent(),'Alignment: main repeats every 4 beats.');
  // The strip lines up with the piano roll: the bar line at 0 s sits at the canvas's 0 s.
  const strip=card('main').locator('.rhythm-lane-strip');
  const zero=await strip.locator('.rhythm-strip-tick.role-cycle[data-beat="0/1"]').evaluate(e=>e.getBoundingClientRect().left);
  const canvasZero=await page.locator('.rhythm-guide.role-cycle[data-beat="0/1"]').first().evaluate(e=>e.getBoundingClientRect().left);
  assert.ok(Math.abs(zero-canvasZero)<=1.5,'strip and canvas agree within 1.5 px ('+zero+' vs '+canvasZero+')');
  // R-022 polyrhythm: a ratio still adds equal-span grids, one undo step, literal onsets.
  await q('rhythm-poly-ratio').fill('3:2');await q('rhythm-poly-span').fill('4');await q('rhythm-poly-add').click();
  let doc=await save();
  assert.deepEqual(doc.rhythm.grids.map(e=>e.id),['main','poly3','poly2']);assert.deepEqual(grid(doc,'poly3').levels[0].steps,['4/3','4/3','4/3']);
  assert.equal(await undo(),'Undo: Add polyrhythm 3:2');
  assert.equal(await card('poly3').getAttribute('data-selected'),'true','the new grid is selected for editing');
  assert.equal(await chip('poly3','signature').textContent(),'3 in 4');
  assert.equal(await q('rhythm-alignment').textContent(),'Alignment: all 3 grids repeat together every 4 beats; their cycle starts coincide every 4 beats, first at beat 0.');
  assert.deepEqual(doc.music,base.music,'lane edits never move notes');
  // R-023: guide hierarchy by role, and later grids carry a distinct dash.
  assert.ok(await page.locator('.rhythm-guide.role-cycle').count()>0);assert.ok(await page.locator('.rhythm-guide.role-subdivision').count()>0);
  assert.ok(await page.locator('.rhythm-guide.alt-grid[data-grid-ids~="poly3"]').count()>0);
  assert.equal(await page.locator('.rhythm-guide.alt-grid[data-grid-ids~="main"]').count(),0);
  const dash=await page.locator('.rhythm-guide.role-pulse:not(.alt-grid)').first().evaluate(e=>getComputedStyle(e).strokeDasharray);
  const altDash=await page.locator('.rhythm-guide.alt-grid.role-pulse').first().evaluate(e=>getComputedStyle(e).strokeDasharray);
  assert.notEqual(dash,altDash,'not distinguished by colour alone');
  // One number against a lane adds one lane in that lane's bar.
  await q('rhythm-poly-ratio').fill('5');await q('rhythm-poly-against').selectOption('main');
  assert.equal(await q('rhythm-poly-span').inputValue(),'4');await q('rhythm-poly-add').click();
  doc=await save();assert.deepEqual(grid(doc,'poly5').levels[0].steps,['4/5','4/5','4/5','4/5','4/5']);assert.equal(await undo(),'Undo: Add lane 5 against main');
  assert.deepEqual(doc.rhythm.grids.map(e=>e.id),['main','poly5','poly3','poly2'],'added next to the lane it is against');
  await q('undo').click();await q('rhythm-poly-against').selectOption('');
  // Time signature popover: any top and bottom number, grouping chips and typed groupings.
  await q('rhythm-add-signature').click();
  assert.equal(await undo(),'Undo: Add lane 4/4');
  doc=await save();const lane=doc.rhythm.grids.at(-1).id;assert.equal(lane,'lane-4');
  assert.equal(await pop.getAttribute('data-pop'),'signature','the new lane opens its signature');
  await radio('8').click();assert.equal(await chip(lane,'signature').textContent(),'4/8');
  await pop.getByLabel('Beats in the bar (top number) of lane '+lane).fill('7');await pop.getByLabel('Beats in the bar (top number) of lane '+lane).press('Tab');
  assert.equal(await chip(lane,'signature').textContent(),'7/8');assert.equal(await undo(),'Undo: Time signature of '+lane+' 7/8');
  assert.equal(await q('rhythm-period').inputValue(),'7/2','chip edits refresh the selected lane exact fields');
  doc=await save();assert.equal(grid(doc,lane).period,'7/2');assert.deepEqual(grid(doc,lane).levels.find(l=>l.id==='group').steps,['1/1','1/1','3/2'],'7/8 defaults to 2+2+3');
  assert.deepEqual(await pop.locator('[aria-label="Grouping of the beats"] [role=radio]').allTextContents(),['none','2+2+3','2+3+2','3+2+2']);
  await radio('3+2+2').click();doc=await save();assert.deepEqual(grid(doc,lane).levels.find(l=>l.id==='group').steps,['3/2','1/1','1/1']);
  assert.equal(await chip(lane,'signature').textContent(),'7/8 3+2+2');
  await pop.getByRole('button',{name:'One more beat in the bar'}).click();await pop.getByRole('button',{name:'One more beat in the bar'}).click();
  assert.equal(await chip(lane,'signature').textContent(),'9/8','the default grouping follows a new top number');
  doc=await save();assert.deepEqual(grid(doc,lane).levels.find(l=>l.id==='group').steps,['3/2','3/2','3/2']);
  await pop.getByLabel('Other grouping of lane '+lane).fill('2+2+2+3');await pop.getByLabel('Other grouping of lane '+lane).press('Enter');
  assert.equal(await chip(lane,'signature').textContent(),'9/8 2+2+2+3');
  await pop.getByLabel('Other grouping of lane '+lane).fill('2+2');await pop.getByLabel('Other grouping of lane '+lane).press('Enter');
  assert.match(await q('rhythm-ref-message').textContent(),/must add up to 9/);assert.equal(await q('rhythm-ref-message').getAttribute('data-error'),'true');
  await pop.getByLabel('Offset in beats of lane '+lane).fill('1/2');await pop.getByLabel('Offset in beats of lane '+lane).press('Enter');
  assert.equal(await page.evaluate(()=>document.activeElement?.getAttribute('aria-label')),'Offset in beats of lane '+lane,'committed popover edits preserve focus');
  doc=await save();assert.equal(grid(doc,lane).origin,'1/2');assert.equal(await undo(),'Undo: Offset lane '+lane);
  await pop.getByLabel('Offset in beats of lane '+lane).press('Escape');assert.equal(await pop.count(),0,'Escape closes the popover');
  // Subdivision chip: ÷3 and swing on any lane, not only main.
  await chip('poly3','subdivision').click();await radio('Swing 2:1').click();
  doc=await save();assert.deepEqual(grid(doc,'poly3').levels.find(l=>l.id==='subdivision').steps.slice(0,2),['8/9','4/9']);
  assert.equal(await chip('poly3','subdivision').textContent(),'Swing 2:1');
  await radio('÷3').click();assert.equal(await chip('poly3','subdivision').textContent(),'÷3');
  assert.equal(await page.locator('.rhythm-lane-pop [data-sub="3"]').evaluate(e=>e===document.activeElement),true,'radio edits retain focus on the rebuilt control');
  await radio('None').click();assert.equal(await chip('poly3','subdivision').textContent(),'None');
  await pop.getByRole('button',{name:'Done'}).click();
  // Lane toggles: one undoable edit each, saved in the project, restored on reopen.
  await toggle('poly2','snap').click();assert.equal(await undo(),'Undo: No snap to lane poly2');
  assert.equal(await toggle('poly2','snap').getAttribute('aria-pressed'),'false');
  await toggle('main','click').click();assert.equal(await toggle('main','click').getAttribute('aria-pressed'),'true','a mixed toggle turns every level on');
  doc=await save();
  assert.deepEqual(doc.guides.rhythm.poly2,{levels:{cycle:{snap:false},pulse:{snap:false}}});
  assert.deepEqual(doc.guides.rhythm.main,{levels:{subdivision:{click:true}}});
  await toggle('poly2','show').click();
  assert.equal(await page.locator('.rhythm-guide[data-grid-ids="poly2"]').count(),0,'a hidden lane draws nothing of its own');
  await q('undo').click();assert.ok(await page.locator('.rhythm-guide[data-grid-ids~="poly2"]').count()>0,'undo shows it again');
  await load(base);assert.equal(await toggle('main','click').getAttribute('aria-pressed'),'mixed');
  await load(doc);assert.equal(await toggle('poly2','snap').getAttribute('aria-pressed'),'false','choices come back with the file');
  assert.equal(await toggle('main','click').getAttribute('aria-pressed'),'true');
  // Per-level choice under the chevron.
  await openLaneLevels(page,'main');await target('main','subdivision','click').uncheck();
  assert.equal(await undo(),'Undo: Mute subdivision of lane main');assert.equal(await toggle('main','click').getAttribute('aria-pressed'),'mixed');
  // Strip: click a beat to accent it, again to silence it; drag to offset.
  const beat=strip.locator('.rhythm-strip-tick[data-beat="1/1"]');
  await strip.scrollIntoViewIfNeeded();   // the level rows just used may have scrolled it away
  const box=await beat.boundingBox(),sbox=await strip.boundingBox();
  await page.mouse.click(box.x+box.width/2,sbox.y+sbox.height/2);
  assert.equal(await undo(),'Undo: Accent beat 2 of main');
  doc=await save();assert.deepEqual(grid(doc,'main').levels.find(l=>l.id==='pulse').accents,['1/1','2/1','1/1','1/1']);
  assert.equal(await strip.locator('.rhythm-strip-accent').count()>0,true);
  await page.mouse.click(box.x+box.width/2,sbox.y+sbox.height/2);assert.equal(await undo(),'Undo: Silence beat 2 of main');
  await page.mouse.click(box.x+box.width/2,sbox.y+sbox.height/2);
  doc=await save();assert.equal(grid(doc,'main').levels.find(l=>l.id==='pulse').accents,null,'back to normal clears accents');
  const twoBeats=await strip.locator('.rhythm-strip-tick[data-beat="2/1"]').boundingBox(),oneBeat=await strip.locator('.rhythm-strip-tick[data-beat="1/1"]').boundingBox();
  const perBeat=twoBeats.x-oneBeat.x;
  await page.mouse.move(oneBeat.x+30,sbox.y+sbox.height/2);await page.mouse.down();await page.mouse.move(oneBeat.x+30+perBeat/2,sbox.y+sbox.height/2,{steps:4});await page.mouse.up();
  doc=await save();assert.equal(grid(doc,'main').origin,'1/2','dragged half a beat, in subdivision steps');assert.equal(await undo(),'Undo: Offset lane main');
  await q('undo').click();
  // Selecting a lane loads its exact fields (audit F3); exact settings still edit anything.
  await openLaneExact(page);
  await action('poly2','edit').click();assert.equal(await q('rhythm-grid-id').inputValue(),'poly2');
  assert.equal(await q('rhythm-weights').inputValue(),'2,2');assert.equal(await q('rhythm-period').inputValue(),'4');assert.equal(await q('rhythm-subweights').inputValue(),'');
  assert.equal(await q('rhythm-grid-upsert').textContent(),'Replace poly2');
  await page.locator('#rhythm-phase-details > summary').click();
  await q('rhythm-shift').fill('1/3');await q('rhythm-shift-apply').click();
  const unshifted=doc;doc=await save();assert.equal(grid(doc,'poly2').origin,'1/3');assert.deepEqual(grid(doc,'poly2').levels,grid(unshifted,'poly2').levels,'spans unchanged');
  assert.match(await q('rhythm-alignment').textContent(),/never coincide/);
  // An impossible rotation reports and leaves the document alone.
  await action('main','edit').click();await q('rhythm-rotate').fill('1/2');await q('rhythm-rotate-apply').click();
  assert.match(await q('rhythm-ref-message').textContent(),/common explicit level boundary/);assert.equal(await q('rhythm-ref-message').getAttribute('data-error'),'true');
  assert.deepEqual(await save(),doc);
  // Accents as a list on the selected lane.
  await page.locator('#rhythm-accents-details > summary').click();await q('rhythm-accent-level').selectOption('pulse');
  await q('rhythm-accents').fill('2,1,1,1');await q('rhythm-accents').press('Enter');
  doc=await save();assert.deepEqual(grid(doc,'main').levels.find(l=>l.id==='pulse').accents,['2/1','1/1','1/1','1/1']);
  assert.equal(await card('main').locator('.rhythm-grid-chain').textContent(),'pulse 4 (accented) › subdivision 8');
  assert.equal(await chip('main','signature').textContent(),'4/4','accents keep the lane readable as 4/4');
  assert.match(await q('rhythm-exact-note').textContent(),/accents on pulse would be cleared/,'accent edits refresh the exact-settings loss warning');
  // Equal-count refinement through the level form makes the lane custom.
  await chip('main','signature').click();assert.equal(await pop.getAttribute('data-pop'),'signature');
  await q('rhythm-parent').fill('pulse');await q('rhythm-level-id').fill('tri');await q('rhythm-refinement-mode').selectOption('count');await q('rhythm-refinement').fill('3');
  await q('rhythm-level-add').click();
  doc=await save();assert.deepEqual(grid(doc,'main').levels.find(l=>l.id==='tri').steps.slice(0,3),['1/3','1/3','1/3']);
  assert.equal(await target('main','tri','show').count(),1,'new level has selectors');
  assert.equal(await chip('main','custom').textContent(),'Custom');
  assert.equal(await pop.count(),0,'signature popover closes when its lane becomes a custom grid');
  assert.match(await q('rhythm-exact-note').textContent(),/levels tri would be dropped/,'new levels refresh the loss warning');
  await q('undo').click();
  assert.equal(await chip('main','signature').textContent(),'4/4','undo refreshes the lane representation');
  assert.doesNotMatch(await q('rhythm-exact-note').textContent(),/levels tri would be dropped/);
  await q('redo').click();
  assert.equal(await chip('main','custom').textContent(),'Custom','redo refreshes the lane representation');
  assert.match(await q('rhythm-exact-note').textContent(),/levels tri would be dropped/);
  // Loaded fields say what they cannot express.
  await action('poly2','edit').click();await action('main','edit').click();
  assert.equal(await q('rhythm-weights').inputValue(),'1,1,1,1');assert.equal(await q('rhythm-subweights').inputValue(),'1/2,1/2');
  assert.match(await q('rhythm-exact-note').textContent(),/cannot express all of main: levels tri would be dropped; accents on pulse would be cleared/);
  const source=await save(),differentRole=JSON.parse(JSON.stringify(source));
  differentRole.rhythm.grids.find(e=>e.id==='main').grid.levels.find(l=>l.id==='pulse').role='meter';
  await load(differentRole);await openLaneExact(page);await action('main','edit').click();
  assert.match(await q('rhythm-exact-note').textContent(),/level roles or parent relationships on pulse would change/);
  await load(source);
  assert.match(await q('rhythm-exact-note').textContent(),/levels tri would be dropped/,'loading refreshes selected-lane loss warnings');
  await q('rhythm-period').fill('99');
  await toggle('poly2','snap').click();
  assert.equal(await q('rhythm-period').inputValue(),'99','unrelated settings edits preserve an exact-settings draft');
  await q('undo').click();assert.equal(await q('rhythm-period').inputValue(),'99','undoing unrelated settings preserves the draft');
  await action('main','edit').click();assert.equal(await q('rhythm-period').inputValue(),'4','selecting the lane reloads its exact fields');
  // Rename keeps the lane's place, style and choices, as one edit.
  await page.locator('.rhythm-lane[data-grid="poly2"] .rhythm-lane-swatch').click();
  await page.locator('.guide-row[data-guide-kind=rhythm][data-guide-id=poly2] [data-guide-field=line]').selectOption('dotted');
  assert.equal(await undo(),'Undo: Line style of grid poly2');
  await pop.getByLabel('Name of lane poly2').fill('halves');await pop.getByLabel('Name of lane poly2').press('Enter');
  assert.equal(await undo(),'Undo: Rename lane poly2 to halves');
  assert.equal(await q('rhythm-grid-id').inputValue(),'halves');
  assert.equal(await q('rhythm-weights').inputValue(),'2,2','renaming selects and loads the renamed lane');
  assert.equal(await q('rhythm-subweights').inputValue(),'');
  doc=await save();assert.deepEqual(doc.rhythm.grids.map(e=>e.id),['main','poly3','halves',lane]);
  assert.deepEqual(doc.guides.rhythm.halves,{line:'dotted',levels:{cycle:{snap:false},pulse:{snap:false}}});assert.equal(doc.guides.rhythm.poly2,undefined);
  await pop.getByLabel('Name of lane halves').fill('main');await pop.getByLabel('Name of lane halves').press('Enter');
  assert.match(await q('rhythm-ref-message').textContent(),/already called main/);
  await pop.getByRole('button',{name:'Done'}).click();
  // Duplicate, then remove with an inline confirmation naming the lane.
  await action('main','duplicate').click();doc=await save();
  assert.equal(JSON.stringify(grid(doc,'main-2')),JSON.stringify(grid(doc,'main')));
  await action('main-2','remove').click();
  assert.match(await q('rhythm-confirm-text').textContent(),/^Remove lane main-2 \(levels cycle, pulse, subdivision, tri\)/);
  await q('rhythm-confirm-cancel').click();assert.equal(await card('main-2').count(),1);
  await action('main-2','remove').click();await q('rhythm-confirm-apply').click();
  assert.equal(await card('main-2').count(),0);assert.equal(await page.locator('[data-grid-id="main-2"]').count(),0,'its selectors are gone');
  assert.equal(await undo(),'Undo: Remove rhythmic grid');
  await action('halves','remove').click();await q('rhythm-confirm-apply').click();
  assert.equal((await save()).guides?.rhythm?.halves,undefined,'its style and choices go with it');
  await q('undo').click();assert.deepEqual((await save()).guides.rhythm.halves.line,'dotted','Undo restores both');
  // No lane snaps: the Snap switch is flagged rather than silently inert.
  await openLaneLevels(page);
  for(const el of await page.locator('[data-rhythm-target="snap"]').all())await el.uncheck();
  assert.equal(await q('rhythm-snap').locator('xpath=..').getAttribute('data-empty'),'true');
  assert.match(await q('rhythm-snap').locator('xpath=..').getAttribute('title'),/No lane has Snap on/);
  // Level-aware density: zoomed far out, only the finest levels drop.
  await q('view-start').fill('0');await q('view-end').fill('400');await q('apply-view').click();
  await page.waitForFunction(()=>document.getElementById('rhythm-density').textContent.startsWith('Finest guides hidden'),null,{timeout:10000}).catch(async e=>{
   const state=await page.evaluate(()=>({density:document.getElementById('rhythm-density').textContent,status:document.getElementById('status').textContent,
    view:[document.getElementById('view-start').value,document.getElementById('view-end').value],show:document.querySelectorAll('[data-rhythm-target="show"]:checked').length,guides:document.querySelectorAll('.rhythm-guide').length,guidesOn:document.getElementById('rhythm-show').checked}));
   throw new Error('Dense view did not report hidden levels: '+JSON.stringify(state),{cause:e});
  });
  assert.ok(await page.locator('.rhythm-guide').count()>0,'coarser guides remain');
  assert.equal(await page.locator('.rhythm-guide.role-subdivision').count(),0);
  assert.ok(await strip.locator('.rhythm-strip-tick').count()>0,'the strip keeps its coarser ticks too');
  // Custom main: the quick strip points to Lanes.
  assert.equal(await q('rhythm-metre').inputValue(),'custom');assert.equal(await q('rhythm-edit-main').isVisible(),true);
  await q('rhythm-rail-close').click();assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'false');
  await page.locator('#beat-list .system-tag[data-id=main]').click();assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true');
  assert.equal(await q('rhythm-grid-id').inputValue(),'main');assert.equal(await card('main').getAttribute('data-selected'),'true');
  assert.deepEqual((await save()).music,base.music,'no lane edit moved a note');
  // The tempo lane opens from the top of the lane stack.
  await q('rhythm-lanes-tempo').click();
  assert.equal(await q('rhythm-lanes-tempo').getAttribute('aria-pressed'),'true');assert.equal(await q('rhythm-tempo-lane').isVisible(),true);
  await q('rhythm-lanes-tempo').click();assert.equal(await q('rhythm-tempo-lane').isVisible(),false);
  // Strips are redrawn when Lanes is activated after document changes in another section.
  await page.locator('[data-rhythm-section="tempo"]').click();
  await q('rhythm-bpm').fill('121');await q('rhythm-bpm').press('Enter');
  await q('rhythm-bpm').fill('120');await q('rhythm-bpm').press('Enter');
  await page.locator('[data-rhythm-section="references"]').click();
  await page.waitForFunction(()=>document.querySelector('.rhythm-lane[data-grid="main"] .rhythm-strip-ticks .rhythm-strip-tick'));
  // Escape cancels an active drag even though the strip itself is not focused.
  const dragStrip=card('main').locator('.rhythm-lane-strip'),dragBox=await dragStrip.boundingBox(),beforeEscape=grid(await save(),'main').origin;
  await q('rhythm-rail-close').focus();
  await page.mouse.move(dragBox.x+30,dragBox.y+dragBox.height/2);await page.mouse.down();
  await page.mouse.move(dragBox.x+50,dragBox.y+dragBox.height/2);await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(grid(await save(),'main').origin,beforeEscape,'Escape cancels a lane drag without committing');
  // A rail layout change also releases capture and cancels the gesture.
  await page.mouse.move(dragBox.x+30,dragBox.y+dragBox.height/2);await page.mouse.down();
  await page.mouse.move(dragBox.x+50,dragBox.y+dragBox.height/2);
  await q('rhythm-rail-close').press('Enter');await page.mouse.up();
  assert.equal(grid(await save(),'main').origin,beforeEscape,'collapsing the rail cancels a lane drag');
  await openRhythmRail(page);
  // Legacy whole-lane hiding becomes explicit per-level choices when one level is shown.
  const legacy=await save();legacy.guides??={};legacy.guides.rhythm??={};legacy.guides.rhythm.main={hidden:true};
  await load(legacy);await openLaneLevels(page,'main');
  assert.equal(await toggle('main','show').getAttribute('aria-pressed'),'false');
  for(const level of ['cycle','pulse','subdivision','tri'])assert.equal(await target('main',level,'show').isChecked(),false);
  await target('main','pulse','show').check();
  const legacyShown=await save(),legacyStyle=legacyShown.guides.rhythm.main;
  assert.equal(legacyStyle.hidden,undefined);assert.deepEqual(legacyStyle.levels,{cycle:{show:false},subdivision:{show:false},tri:{show:false}});
  assert.equal(await target('main','pulse','show').isChecked(),true);
  // Dense pulse levels still accent a visible bar tick without enumerating the timeline.
  await q('rhythm-poly-against').selectOption('');await q('rhythm-poly-ratio').fill('256');await q('rhythm-poly-span').fill('4');await q('rhythm-poly-add').click();
  await q('view-start').fill('0');await q('view-end').fill('16');await q('apply-view').click();
  const denseStrip=card('poly256').locator('.rhythm-lane-strip'),bar=denseStrip.locator('.rhythm-strip-tick.role-cycle[data-beat="4/1"]');
  assert.equal(await bar.count(),1,'the simplified strip still renders the bar tick');
  await bar.scrollIntoViewIfNeeded();
  const barBox=await bar.boundingBox();await page.mouse.click(barBox.x+barBox.width/2,barBox.y+barBox.height/2);
  const denseUndo=await undo(),denseMessage=await q('rhythm-ref-message').textContent();
  assert.equal(denseUndo,'Undo: Accent beat 1 of poly256','dense tick click commits its accent: '+denseMessage);
  assert.equal(grid(await save(),'poly256').levels[0].accents[0],'2/1','the clicked bar resolves directly to its dense pulse boundary');
  // At 1024 px, the selected panel fits the available width.
  await page.setViewportSize({width:1024,height:768});
  const columns=await page.locator('.rhythm-section-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length);
  assert.equal(columns,1,'the selected panel uses one column');
  await page.locator('[data-rhythm-section="metronome"]').click();
  const reachable=await page.evaluate(()=>{
   const grid=document.querySelector('.rhythm-section-grid').getBoundingClientRect(),control=document.querySelector('#rhythm-click-end').getBoundingClientRect();
   return control.left>=grid.left&&control.right<=grid.right&&control.top>=grid.top&&control.bottom<=grid.bottom;
  });
  assert.equal(reachable,true,'Metronome controls remain reachable after selecting their section');
  // Narrow layout: no horizontal page overflow with the lanes open.
  await page.locator('[data-rhythm-section="references"]').click();
  await page.setViewportSize({width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  await verifyLaneReview(browser,url);
  console.log('Rhythm lanes passed: lane chips and defaults, folded levels, strip alignment, polyrhythm and pulses against a lane, signature/grouping/offset popover, subdivision chip, saved Show/Snap/Click with undo and reload, per-level choice, strip accents and drag offset, exact settings (F3 load, shift, rotation error, accents, refinement, limits), rename with style, duplicate, confirmed remove with style, empty Snap flag, level-aware density, custom main, Guides pointer, narrow layout, review pass (exact fields follow chip edits/undo/rename with drafts kept, Escape cancels a drag, strips redraw on return, keyboard focus kept, dense accent click, legacy hide)');
 }finally{await page.close();}
}
// PR #34 review: exact fields follow the lane, Escape cancels a strip drag,
// strips redraw when Lanes returns, keyboard focus survives a rebuild,
// accent clicks resolve one boundary, and an older whole-grid hide reads as Show off.
async function verifyLaneReview(browser,url){
 const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id),card=id=>page.locator('.rhythm-grid-card[data-grid="'+id+'"]');
 const chip=(id,kind)=>page.locator('.rhythm-lane[data-grid="'+id+'"] [data-lane-chip="'+kind+'"]'),toggle=(id,kind)=>page.locator('[data-lane-toggle="'+kind+'"][data-grid="'+id+'"]');
 const pop=page.locator('.rhythm-lane-pop'),undo=()=>q('undo').getAttribute('aria-label');
 async function save(){const d=page.waitForEvent('download');await openMenu(page);await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(doc){await q('file').setInputFiles({name:'review.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  await openRhythmRail(page);await q('rhythm-metre').selectOption('4/4');
  await q('rhythm-poly-ratio').fill('3:2');await q('rhythm-poly-add').click();
  // A copied signature shares every boundary with main: its colour is still drawn, as interleaved dashes.
  await q('rhythm-add-signature').click();await pop.getByRole('button',{name:'Done'}).click();
  assert.ok(await page.locator('.rhythm-guide-share[data-grid-id="lane-4"]').count()>0,'the second lane is visible where it coincides');
  const shareColour=await page.locator('.rhythm-guide-share[data-grid-id="lane-4"]').first().evaluate(e=>getComputedStyle(e).stroke);
  const mainColour=await page.locator('.rhythm-guide[data-grid-ids~="lane-4"]').first().evaluate(e=>getComputedStyle(e).stroke);
  assert.notEqual(shareColour,mainColour);
  await q('undo').click();assert.equal(await page.locator('.rhythm-guide-share[data-grid-id="lane-4"]').count(),0);
  // Selecting a note opens nothing under the piano roll, so the roll never shifts.
  const canvasBefore=await q('canvas').boundingBox(),box0=canvasBefore;
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  await page.mouse.move(box0.x+box0.width*.3,box0.y+box0.height*.5);await page.mouse.down();await page.mouse.move(box0.x+box0.width*.4,box0.y+box0.height*.5,{steps:3});await page.mouse.up();
  assert.deepEqual(await q('canvas').boundingBox(),canvasBefore,'drawing and selecting a note does not move the piano roll');
  assert.equal(await page.locator('#instrument-mix #sound-expression').count(),1,'the expression editor lives in the Instrument panel');
  await q('undo').click();
  await openLaneExact(page);await page.locator('[data-grid-action=edit][data-grid=main]').click();
  assert.equal(await q('rhythm-period').inputValue(),'4');
  // A chip edit reloads the selected lane's exact fields, so Replace cannot restore the old grid.
  await chip('main','signature').click();await pop.getByRole('radio',{name:'8',exact:true}).click();
  const top=pop.getByLabel('Beats in the bar (top number) of lane main');await top.fill('7');await top.press('Tab');
  assert.equal(await q('rhythm-period').inputValue(),'7/2');assert.equal(await q('rhythm-weights').inputValue(),'1/2,1/2,1/2,1/2,1/2,1/2,1/2');assert.equal(await q('rhythm-groups').inputValue(),'2,2,3');
  await q('undo').click();assert.equal(await q('rhythm-period').inputValue(),'2','undo reloads them too (4/8)');assert.equal(await q('rhythm-weights').inputValue(),'1/2,1/2,1/2,1/2');
  await q('undo').click();assert.equal(await q('rhythm-period').inputValue(),'4');assert.equal(await q('rhythm-weights').inputValue(),'1,1,1,1');
  await pop.getByRole('button',{name:'Done'}).click();
  // Typed drafts survive changes to other lanes.
  await q('rhythm-period').fill('5');await toggle('poly2','snap').click();
  assert.equal(await q('rhythm-period').inputValue(),'5','an unrelated edit keeps the draft');await q('undo').click();
  // Renaming another lane through its swatch selects it with its own fields.
  await page.locator('.rhythm-lane[data-grid="poly3"] .rhythm-lane-swatch').click();
  await pop.getByLabel('Name of lane poly3').fill('threes');await pop.getByLabel('Name of lane poly3').press('Enter');
  assert.equal(await q('rhythm-grid-id').inputValue(),'threes');assert.equal(await q('rhythm-weights').inputValue(),'4/3,4/3,4/3');
  assert.equal(await q('rhythm-grid-upsert').textContent(),'Replace threes');
  // Keyboard focus stays on the control that was used, and Escape still closes the popover.
  await pop.getByRole('button',{name:'Done'}).click();
  await chip('main','subdivision').focus();await page.keyboard.press('Enter');
  await pop.getByRole('radio',{name:'÷3',exact:true}).focus();await page.keyboard.press('Enter');
  assert.equal(await chip('main','subdivision').textContent(),'÷3');
  assert.equal(await page.evaluate(()=>document.activeElement?.textContent),'÷3','focus returns to the rebuilt control');
  await page.keyboard.press('Escape');assert.equal(await pop.count(),0);
  assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true','Escape closed the popover, not the rail');
  // Escape cancels a strip drag without committing, and the rail stays open.
  const before=await save(),strip=card('main').locator('.rhythm-lane-strip'),sbox=await strip.boundingBox();
  await page.mouse.move(sbox.x+sbox.width*.3,sbox.y+sbox.height/2);await page.mouse.down();await page.mouse.move(sbox.x+sbox.width*.45,sbox.y+sbox.height/2,{steps:4});
  await page.keyboard.press('Escape');await page.mouse.up();
  assert.deepEqual(await save(),before,'nothing committed');assert.equal(await q('rhythm-panel').getAttribute('data-expanded'),'true');
  assert.equal(await strip.locator('.rhythm-strip-ticks').getAttribute('transform'),null,'the preview offset is gone');
  // Strips redraw when Lanes shows again after an edit made from another tab.
  await page.locator('[data-rhythm-section=tempo]').click();await q('rhythm-bpm').fill('60');await q('rhythm-bpm').press('Enter');
  await page.locator('[data-rhythm-section=references]').click();
  assert.ok(await strip.locator('.rhythm-strip-tick').count()>0,'strip drawn after returning to Lanes');
  const tick=await strip.locator('.rhythm-strip-tick[data-beat="1/1"]').boundingBox(),zero=await strip.locator('.rhythm-strip-tick[data-beat="0/1"]').boundingBox();
  const canvasOne=await page.locator('.rhythm-guide[data-beat="1/1"]').first().boundingBox(),canvasZero=await page.locator('.rhythm-guide[data-beat="0/1"]').first().boundingBox();
  assert.ok(Math.abs((tick.x-zero.x)-(canvasOne.x-canvasZero.x))<=1.5,'strip spacing follows the new tempo');
  // A dense lane in a wide view: clicking a drawn bar tick accents its first beat without a guide-limit error.
  await q('rhythm-poly-ratio').fill('256');await q('rhythm-poly-span').fill('4');await q('rhythm-poly-add').click();
  await q('view-start').fill('0');await q('view-end').fill('64');await q('apply-view').click();
  const dense=card('poly256').locator('.rhythm-lane-strip');
  assert.equal(await dense.locator('.rhythm-strip-tick.role-pulse').count(),0,'pulses dropped to fit');
  await dense.scrollIntoViewIfNeeded();
  const bar=await dense.locator('.rhythm-strip-tick.role-cycle[data-beat="4/1"]').boundingBox(),dbox=await dense.boundingBox();
  await page.mouse.click(bar.x+bar.width/2,dbox.y+dbox.height/2);
  assert.equal(await undo(),'Undo: Accent beat 1 of poly256');assert.equal(await q('rhythm-ref-message').getAttribute('data-error'),'false');
  const accented=await save();assert.equal(accented.rhythm.grids.find(e=>e.id==='poly256').grid.levels[0].accents[0],'2/1');
  // An older file whose Guides panel hid a grid: Show reads off, and turning it on clears the old flag.
  const legacy={...before,guides:{rhythm:{main:{hidden:true,color:'#112233'}}}};
  await load(legacy);await openRhythmRail(page);
  assert.equal(await toggle('main','show').getAttribute('aria-pressed'),'false');
  await toggle('main','show').click();assert.equal(await toggle('main','show').getAttribute('aria-pressed'),'true');
  assert.deepEqual((await save()).guides,{rhythm:{main:{color:'#112233'}}});
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
}
