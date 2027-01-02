import {editCommand,pickTuning} from './reveal-helper.mjs';
// Tracks: several tracks, each with its own tuning, rhythm lane and
// instrument default; drawing on the active track, undo, fading and save/load.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
export async function verifyTracks(browser,url){
 const page=await browser.newPage({viewport:{width:1400,height:950},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
 const q=id=>page.locator('#'+id);
 async function save(){const d=page.waitForEvent('download');await q('save').click();return JSON.parse(await readFile(await (await d).path(),'utf8'));}
 async function load(doc){await q('file').setInputFiles({name:'t.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(doc))});await q('status').filter({hasText:'Project loaded.'}).waitFor();}
 const menu=async open=>{
  if(await q('track-settings').isVisible()===open)return;
  if(open){await page.locator('.track-title[aria-pressed=true]').click();await q('phone-card').getByRole('button',{name:'More settings'}).click();}
  else await page.getByLabel('Close track settings').click();
 };
 // A click on a track goes to it and opens its card.
 const go=async name=>{await page.getByLabel('Edit '+name,{exact:true}).click();if(await q('phone-card').count())await page.keyboard.press('Escape');};
 try{
  await page.goto(url);await q('status').filter({hasText:'Ready.'}).waitFor();
  assert.equal(await q('tracks-active').textContent(),'Track 1');
  assert.equal((await save()).tracks,undefined,'a project without tracks writes none');
  // Two tunings: 12-EDO, the main one, and an added 22-EDO.
  await q('canvas').focus();await page.keyboard.press('t');
  await pickTuning(page,'Equal','12 equal');await pickTuning(page,'Equal','22 equal',{add:true,done:true});
  // Track 2 uses 22-EDO.
  await q('quick-track').click();await menu(true);
  assert.equal(await q('tracks-active').textContent(),'Track 2');
  const row=page.locator('.track-row[data-track-id=t2]');
  await row.getByLabel('Tuning of Track 2').selectOption('equal-1');
  await row.getByLabel('Name of Track 2').fill('Bass');await row.getByLabel('Name of Track 2').press('Enter');
  assert.equal(await q('tracks-active').textContent(),'Bass');
  assert.ok(await page.locator('.tonal-guide[data-tonal-key=equal-1]').count()>0);
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=tuning]').count(),0,'only the active track\'s tuning is drawn');
  await menu(false);
  await go('Track 1');
  await page.getByLabel('Mute Bass', {exact:true}).click();
  await page.getByLabel('Volume of Bass').fill('35');
  // The level goes along with the mouse, and a click sets it to that height. It is shown large in the corner meanwhile.
  const level=()=>page.getByLabel('Volume of Bass').inputValue().then(Number),fader=page.locator('.track-fader').nth(1),bar=await fader.boundingBox(),x=bar.x+bar.width/2,y0=bar.y+bar.height*.7;
  await page.mouse.move(x,y0);await page.mouse.down();assert.equal(await q('level-zoom').locator('b').textContent(),'35%');
  await page.mouse.move(x,y0-bar.height*.3,{steps:4});const up=await level();assert.ok(up>65&&up<90,'up to '+up);assert.equal(await q('level-zoom').locator('b').textContent(),up+'%');
  const zoom=await q('level-zoom').boundingBox();assert.ok(zoom.x+zoom.width>1380&&zoom.y<20,JSON.stringify(zoom));
  await page.mouse.move(x,bar.y+bar.height+300);assert.equal(await level(),0);await page.mouse.up();await q('level-zoom').waitFor({state:'detached'});
  await page.mouse.click(x,bar.y+bar.height/2);assert.ok(Math.abs(await level()-50)<4);
  await page.getByLabel('Volume of Bass').fill('35');
  assert.equal(await page.getByLabel('Mute Bass', {exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await q('tracks-active').textContent(),'Track 1');
  // A click on a track goes to it and opens its card: its name, instrument, tuning and rhythm, each changed right there.
  const card=q('phone-card'),block=page.locator('.track-title').nth(1),says=()=>block.locator('[data-what]').allTextContents();
  await block.click();await card.waitFor();assert.equal(await q('tracks-active').textContent(),'Bass');
  const shown=await says(),title=card.getByLabel('Name of the track');assert.equal(await title.inputValue(),'Bass');
  await title.fill('Low');await title.press('Enter');assert.equal(await block.locator('strong').textContent(),'Low');
  await q('undo').click();assert.equal(await block.locator('strong').textContent(),'Bass');
  if(!await card.count())await block.click();
  await card.getByLabel('Instrument',{exact:true}).selectOption({label:'Marimba'});assert.equal((await says())[0],'Marimba');
  await q('undo').click();assert.deepEqual(await says(),shown);
  await page.keyboard.press('Escape');assert.equal(await card.count(),0);
  assert.equal(await page.getByLabel('Mute Bass', {exact:true}).getAttribute('aria-pressed'),'true');
  await page.getByLabel('Mute Bass', {exact:true}).click();
  assert.equal(await page.getByLabel('Volume of Bass').inputValue(),'35');
  // A note drawn now is on Bass, in one undo step.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=note]').click();
  const box=await q('canvas').boundingBox(),y=box.y+box.height*.5;
  await page.mouse.move(box.x+box.width*.3,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.4,y,{steps:3});await page.mouse.up();
  const drawn=await save(),id=drawn.music.events[0].id;
  assert.deepEqual(drawn.tracks.find(t=>t.id==='t2'),{id:'t2',name:'Bass',tuning:'equal-1',events:[id]});
  await q('undo').click();
  assert.equal((await save()).tracks.find(t=>t.id==='t2').events,undefined,'undo removes the note and its membership together');
  await q('redo').click();
  // Back on Track 1, Bass's note is faded and its 12-EDO tuning returns when chosen.
  // Its settings are all that the panel shows. Another track's name turns the open panel to that track.
  await menu(true);assert.deepEqual(await page.locator('.track-row').evaluateAll(r=>r.map(x=>x.dataset.trackId)),['t2']);
  await go('Track 1');await menu(true);
  assert.deepEqual(await page.locator('.track-row').evaluateAll(r=>r.map(x=>x.dataset.trackId)),['t1']);
  await page.getByLabel('Tuning of Track 1').selectOption('tuning');
  assert.equal(await q('tracks-active').textContent(),'Track 1');
  assert.equal(await page.locator('.event.other-track').count(),1);
  const colour=(sel,property)=>page.locator(sel).evaluate((e,p)=>getComputedStyle(e)[p],property);
  const bass=await colour('.event.other-track','stroke');
  assert.equal(bass,await colour('.track-channel:nth-child(2) input','accentColor'),'a note has the colour of its track');
  assert.notEqual(bass,await colour('.track-channel:nth-child(1) input','accentColor'),'each track has its own colour');
  assert.ok(await page.locator('.tonal-guide[data-tonal-key=tuning]').count()>0);
  // Undo and redo of the active track's tuning also restore what is drawn and snapped to.
  await page.locator('.track-row[data-track-id=t1]').getByLabel('Tuning of Track 1').selectOption('equal-1');
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=tuning]').count(),0);
  await menu(false);await q('undo').click();
  await page.locator('.tonal-guide[data-tonal-key=tuning]').first().waitFor({state:'attached'});
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=equal-1]').count(),0,'undo restores the active track\'s tuning');
  await q('redo').click();await page.locator('.tonal-guide[data-tonal-key=equal-1]').first().waitFor({state:'attached'});
  assert.equal(await page.locator('.tonal-guide[data-tonal-key=tuning]').count(),0,'redo reapplies it');
  await q('undo').click();await page.locator('.tonal-guide[data-tonal-key=tuning]').first().waitFor({state:'attached'});
  // The card gives a track another tuning, as one edit, and its block says so.
  const locks=()=>page.locator('#pitch-list .guide-card').evaluateAll(a=>a.map(c=>[c.dataset.id,...[...c.querySelectorAll('[data-action]')].map(b=>b.getAttribute('aria-pressed'))].join(' ')));
  await go('Bass');const [tuned,other]=await page.locator('#pitch-list .system-tag').allTextContents(),bassUses=await says();
  assert.equal(bassUses[1],other);await block.click();
  const tuningList=card.getByLabel('Tuning',{exact:true}),chosenIn=()=>tuningList.evaluate(x=>x.selectedOptions[0].text);
  assert.equal(await chosenIn(),other);await tuningList.selectOption({label:tuned});assert.equal(await chosenIn(),tuned);
  assert.equal((await says())[1],tuned);await page.keyboard.press('Escape');
  assert.equal((await save()).tracks.find(t=>t.id==='t2').tuning,'tuning');
  await q('undo').click();assert.deepEqual(await says(),bassUses);await go('Track 1');
  // What is shown and locked on a track is still so after a visit to another.
  const first=await locks();
  await page.locator('#pitch-list [data-id=equal-1] [data-action=snap]').click();await page.locator('#pitch-list [data-id=tuning] [data-action=snap]').click();
  const chosen=await locks();assert.notDeepEqual(chosen,first);
  await go('Bass');assert.notDeepEqual(await locks(),chosen);
  await go('Track 1');assert.deepEqual(await locks(),chosen);
  await page.locator('#pitch-list [data-id=tuning] [data-action=snap]').click();await page.locator('#pitch-list [data-id=equal-1] [data-action=snap]').click();
  assert.deepEqual(await locks(),first);
  // Clicking or dragging Bass's faded note from Track 1 neither selects nor moves it.
  await page.locator('#draw-tool').click();await page.locator('[data-tool=select]').click();
  const before=(await save()).music.events[0];
  await page.mouse.move(box.x+box.width*.35,y);await page.mouse.down();await page.mouse.move(box.x+box.width*.45,y+20,{steps:3});await page.mouse.up();
  assert.equal(await page.locator('.event.selected').count(),0,'another track\'s note cannot be picked');
  assert.deepEqual((await save()).music.events[0],before,'another track\'s note cannot be dragged');
  const faded=await page.locator('.event.other-track').evaluate(el=>{
   const point=el.getPointAtLength(el.getTotalLength()/2).matrixTransform(el.getScreenCTM());
   return {x:point.x,y:point.y};
  });
  await page.mouse.click(faded.x,faded.y,{button:'right'});
  assert.deepEqual((await save()).music.events[0],before,'quick erase leaves other tracks intact');
  await menu(true);
  // Moving the note to Track 1, then save and reload.
  await menu(false);await editCommand(page,'select-all');
  assert.equal(await page.locator('.event.selected').count(),0,'Select all keeps to the active track');
  await editCommand(page,'select-all-tracks');assert.equal(await page.locator('.event.selected').count(),1);
  await menu(true);await q('tracks-move').click();
  assert.equal(await page.locator('.event.other-track').count(),0);
  const saved=await save();
  assert.deepEqual(saved.tracks,[{id:'t1',name:'Track 1',tuning:'tuning'},{id:'t2',name:'Bass',tuning:'equal-1'}]);
  await load({...saved,tracks:undefined});assert.equal(await page.locator('.track-channel').count(),1);
  await load(saved);
  assert.equal(await page.getByLabel('Volume of Bass').inputValue(),'100');
  assert.equal(await page.locator('.track-channel').count(),2);
  await go('Bass');await menu(true);
  await page.locator('.track-row[data-track-id=t2]').getByRole('button',{name:'Remove Bass'}).click();
  assert.equal(await page.locator('.track-channel').count(),1);assert.ok(await q('track-settings').isHidden());
  assert.equal(await page.locator('[data-voice]').count(),0,'one track alone keeps the plain colour');
  await menu(false);
  await page.keyboard.press('Control+a');
  await q('copy-notes').click();
  await q('duplicate-notes').click();
  assert.equal((await save()).music.events.length,2);
  await q('undo').click();
  await q('quick-track').click();
  await q('paste-notes').click();
  const pasted=await save();
  assert.equal(pasted.music.events.length,2);
  assert.equal(pasted.tracks[1].events.length,1);
  await q('undo').click();
  assert.equal((await save()).music.events.length,1);
  // The Instrument panel is about the active track, and sets its instrument with its notes in one undo step.
  await q('undo').click();
  await load({...saved,tracks:[{id:'t1',name:'Lead',tuning:'tuning'},{id:'t2',name:'Bass',tuning:'equal-1',events:[id]}]});
  await q('canvas').focus();await page.keyboard.press('Control+a');assert.equal(await page.locator('.event.selected').count(),0,'Lead has no notes');
  await page.keyboard.press('Control+Shift+a');assert.equal(await page.locator('.event.selected').count(),1);
  await page.keyboard.press('Escape');
  await go('Bass');
  await q('sound-picker').locator(':scope > summary').click();
  assert.match(await q('sound-assignment').textContent(),/^Bass: .*project default/);
  await q('sound-choice').selectOption('preset:xs.additive-harmonic');await q('sound-apply').filter({hasText:'Set for Bass'}).click();
  assert.equal(await q('sound-assignment').textContent(),'Bass: Harmonic partials');
  await q('instrument-tab-play').click();assert.ok(await page.locator('#instrument-play .ip-control').count()>0,'its controls are there');
  // Edits that were not applied don't follow to another track.
  const knob=page.locator('#instrument-play .ip-control').first().locator('input[type=number]');
  await knob.fill('0.8');await knob.press('Enter');assert.match(await q('instrument-dirty').textContent(),/Edited/);
  await go('Lead');
  assert.match(await q('sound-assignment').textContent(),/^Lead: .*project default/);assert.equal(await q('instrument-dirty').textContent(),'');
  await q('instrument-tab-library').click();await q('instrument-restore-draft').waitFor();
  assert.ok(!(await q('instrument-library').innerText()).includes('null'));
  await go('Bass');
  assert.equal(await q('sound-choice').evaluate(e=>e.selectedOptions[0].textContent),'Harmonic partials');
  await q('sound-picker').locator(':scope > summary').click();
  const sounding=await save(),player=sounding.tracks.find(t=>t.id==='t2');
  assert.equal(sounding.sound.events[id].instrument,player.instrument);assert.ok(!sounding.sound.defaultInstrument,'the project default stays');
  await q('undo').click();
  const silent=await save();assert.ok(!silent.sound&&!silent.tracks.find(t=>t.id==='t2').instrument,'one undo takes back the instrument and its notes');
  // The project's own title, instrument, tuning and rhythm. Every track without its own goes by them, a new one too, and undo takes each back.
  const project=async()=>{if(!await card.count())await q('project-button').click();await card.waitFor();},of=n=>page.locator('.track-title').nth(n).locator('[data-what]').evaluateAll(a=>a.map(x=>x.textContent+(x.hasAttribute('data-shared')?' *':'')));
  await load({...saved,tracks:[{id:'t1',name:'Lead'},{id:'t2',name:'Bass',tuning:'equal-1',events:[id]}]});
  assert.equal(await q('project-button').locator('strong').textContent(),'Untitled');assert.equal((await save()).song,undefined,'nothing is written without one');
  const [main,second]=await page.locator('#pitch-list .system-tag').allTextContents();assert.deepEqual(await of(0),['Default sound *',main+' *','No rhythm *']);
  await project();await card.getByLabel('Title of the project').fill('Nocturne');await card.getByLabel('Title of the project').press('Enter');assert.equal(await q('project-button').locator('strong').textContent(),'Nocturne');
  await tuningList.selectOption({label:main});
  await card.getByLabel('Instrument',{exact:true}).selectOption({label:'Marimba'});await page.keyboard.press('Escape');
  assert.deepEqual(await of(0),['Marimba *',main+' *','No rhythm *']);assert.deepEqual(await of(1),['Marimba *',second,'No rhythm *'],'Bass keeps its own tuning');
  assert.deepEqual(await q('project-button').locator('span').allTextContents(),['Marimba',main,'No rhythm'],'the button says what the defaults are');
  const locked=()=>page.locator('#pitch-list .guide-card[data-locked=true]').evaluateAll(a=>a.map(x=>x.textContent));assert.deepEqual(await locked(),[main],'the active track snaps to it');
  await go('Bass');await q('quick-track').click();assert.deepEqual(await of(2),['Marimba *',main+' *','No rhythm *'],'a new track takes the defaults, not those of the track before it');
  const song=await save();assert.deepEqual(song.song,{title:'Nocturne',tuning:'tuning'});assert.deepEqual(song.tracks[2],{id:'t3',name:'Track 3'});
  await project();await tuningList.selectOption({label:second});await page.keyboard.press('Escape');
  assert.deepEqual([(await of(0))[1],(await of(1))[1],(await of(2))[1]],[second+' *',second,second+' *']);assert.deepEqual(await locked(),[second]);
  await q('undo').click();assert.deepEqual([(await of(0))[1],(await of(2))[1]],[main+' *',main+' *']);assert.deepEqual(await locked(),[main]);
  await load(song);assert.equal(await q('project-button').locator('strong').textContent(),'Nocturne');assert.deepEqual(await of(2),['Marimba *',main+' *','No rhythm *']);assert.deepEqual(await save(),song);
  // An empty project has no tuning and no rhythm. Adding one from the project's lists goes to the tab that has them, and the project takes it up in the same step to undo.
  await load({...song,pitchContext:null,rhythm:null,tracks:undefined,song:undefined,sound:undefined,guides:undefined,music:{...song.music,events:[],tempoMap:null}});
  const defaults=()=>q('project-button').locator('span').allTextContents(),rhythmList=card.getByLabel('Rhythm',{exact:true}),panel=q('tuning-panel'),options=list=>list.locator('option').allTextContents();
  assert.deepEqual(await defaults(),['Default sound','No tuning','No rhythm']);
  await project();assert.deepEqual(await options(tuningList),['No tuning','Add tuning…']);assert.deepEqual(await options(rhythmList),['No rhythm','Add rhythm…']);
  await tuningList.selectOption('+');assert.equal(await card.count(),0);assert.ok(await q('guides-menu').isVisible());
  await panel.getByRole('button',{name:'22 equal'}).click();assert.deepEqual(await defaults(),['Default sound','22edo','No rhythm']);await panel.getByRole('button',{name:'19 equal'}).click();await panel.getByRole('button',{name:'Done'}).click();
  assert.deepEqual(await defaults(),['Default sound','19edo','No rhythm']);assert.deepEqual(await locked(),['19edo']);
  await project();await rhythmList.selectOption('+');await page.locator('[data-beats="5"]').click();assert.deepEqual(await defaults(),['Default sound','19edo','5/4']);
  assert.deepEqual((await save()).song,{tuning:'tuning',rhythm:'main'});
  await q('undo').click();assert.deepEqual(await defaults(),['Default sound','19edo','No rhythm']);await q('undo').click();assert.deepEqual(await defaults(),['Default sound','No tuning','No rhythm']);assert.ok(await q('undo').isDisabled());
  await q('redo').click();await q('redo').click();assert.deepEqual(await defaults(),['Default sound','19edo','5/4']);
  // Without one, its lines and its lock go, and it stays in the lists.
  await project();await tuningList.selectOption('');assert.deepEqual(await defaults(),['Default sound','No tuning','5/4']);assert.deepEqual(await locked(),[]);assert.equal(await page.locator('.tonal-guide').count(),0);
  await rhythmList.selectOption('');assert.deepEqual(await defaults(),['Default sound','No tuning','No rhythm']);assert.equal(await page.locator('.rhythm-guide').count(),0);
  assert.deepEqual(await options(tuningList),['No tuning','19edo','Add tuning…']);await tuningList.selectOption({label:'19edo'});await rhythmList.selectOption({label:'5/4'});
  assert.deepEqual(await locked(),['19edo']);assert.ok(await page.locator('.rhythm-guide').count()>0);await page.keyboard.press('Escape');
  // From a track's card it is the track's own, and one added from the tab is nobody's default.
  await page.locator('.track-title').first().click();await tuningList.selectOption('+');await panel.getByRole('button',{name:'12 equal'}).click();await panel.getByRole('button',{name:'Done'}).click();
  assert.deepEqual(await of(0),['Default sound *','12edo','5/4 *']);assert.deepEqual(await defaults(),['Default sound','19edo','5/4']);
  await q('add-tuning').click();await panel.getByRole('button',{name:'7 equal',exact:true}).click();await panel.getByRole('button',{name:'Done'}).click();assert.deepEqual(await defaults(),['Default sound','19edo','5/4']);assert.equal((await of(0))[1],'12edo');
  assert.deepEqual(errors,[]);
  console.log('Tracks passed: add, rename, per-track tuning, drawing on the active track in one undo step, fading, move, save/load, remove');
 }finally{await page.close();}
}
