import assert from 'node:assert/strict';
import {openRhythmRail} from './rhythm-rail-helpers.mjs';
import {parseReport} from '../src/evaluation/report.mjs';
import {readFile} from 'node:fs/promises';
import {reveal,editCommand,openCommands,muteDrawing,openMenu} from './reveal-helper.mjs';

export async function verifyEvaluation(browser, url, {portable = false, listening = false} = {}) {
  const context = await browser.newContext({viewport:{width:1100,height:850},acceptDownloads:true});
  const page = await context.newPage();
  const errors = [];
  const observeErrors = tab => tab.on('pageerror', error => errors.push(error.message));
  observeErrors(page);
  const q = id => page.locator('#' + id);
  try {
    await page.goto(url);
    await q('status').filter({hasText:'Ready.'}).waitFor();
    const network = [];
    if (portable) {
      await context.route(/^https?:/i, route => route.abort());
      context.on('request', request => { if (/^https?:/.test(request.url())) network.push(request.url()); });
    }
    if (!portable) {
      await openRhythmRail(page);
      await q('rhythm-bpm').fill('93');
      await q('rhythm-tempo-apply').click();
      await page.locator('#recovery-status[data-state=saved]').waitFor();
    }
    // Test Mode and Report feedback are not in the normal menu; Test Mode opens by URL.
    assert.equal(await q('evaluation-links').isHidden(), true);
    const lab = await page.context().newPage();
    await lab.goto(await q('open-test-mode').getAttribute('href'));
    observeErrors(lab);
    const l = id => lab.locator('#' + id);
    const menu = async id => {
      await reveal(lab, id);
      if (id !== 'selection-menu' && await l(id).evaluate(node => !!node.closest('#selection-menu')) && !await l('selection-menu').evaluate(node => node.open)) await menu('selection-menu');
      if (!await l(id).evaluate(node => node.open)) await l(id).locator(':scope > summary').click();
    };
    const start = async test => {
      await l('test-case').selectOption(test);
      // Properties is an overlay since eb6a367; a previous case may have left it open over the test controls.
      if (await l('selection-menu').evaluate(node => node.open)) { await openMenu(lab); await l('selection-menu').locator(':scope > summary').click(); }
      // So is the Instrument panel (XenSound Studio): a side panel or sheet that a previous case may have left open.
      if (await l('sound-picker').evaluate(node => node.open)) { await openMenu(lab); await l('sound-picker').locator(':scope > summary').click(); }
      await l('test-start').click();
      await l('test-title').waitFor();
    };
    const completed = () => l('test-objective-result').filter({hasText:'Pass'}).waitFor();
    const results = () => l('test-task-panel').locator('details > summary').first().click();
    async function download(id) {
      const pending = lab.waitForEvent('download');
      await l(id).click();
      return JSON.parse(await readFile(await (await pending).path(),'utf8'));
    }
    await l('test-panel').waitFor();
    assert.equal(await l('recovery-menu').isHidden(), true);
    await start('FREE-GLIDE');
    const canvas = l('canvas');
    await muteDrawing(lab);
    await lab.locator('#draw-tool').click();await lab.locator('[data-tool=curve]').click();
    await canvas.scrollIntoViewIfNeeded();
    const rect = await canvas.boundingBox();
    const point = (x,y) => [rect.x + x*rect.width,rect.y + y*rect.height];
    await lab.mouse.move(...point(.2,.65));await lab.mouse.down();
    await lab.mouse.move(...point(.4,.36),{steps:8});await lab.mouse.move(...point(.6,.6),{steps:8});await lab.mouse.up();
    await l('test-objective-result').filter({hasText:'1 / 3'}).waitFor();
    await l('undo').click();await l('redo').click();
    await completed();
    // CR-001/004: native Space activation and modal shortcut isolation.
    await editCommand(lab,'select-all');
    const selected=await lab.locator('.event.selected').count();
    assert.ok(selected>0,'a musical event is selected before opening feedback');
    await openCommands(lab);await l('report-feedback').press('Space');
    assert.equal(await l('feedback-dialog').isVisible(),true);
    await l('feedback-close').focus();
    await lab.keyboard.press('Delete');
    assert.equal(await lab.locator('.event.selected').count(),selected,'modal Delete must not edit the underlying project');
    const panels=new Set();
    for(const colorScheme of ['light','dark']){
      await lab.emulateMedia({colorScheme});
      const colors=await l('feedback-dialog').evaluate(el=>{
        const dialog=getComputedStyle(el),body=getComputedStyle(document.body),bar=getComputedStyle(document.querySelector('.roll-controls'));
        return {text:dialog.color,body:body.color,panel:dialog.backgroundColor,bar:bar.backgroundColor};
      });
      assert.equal(colors.text,colors.body);
      assert.equal(colors.panel,colors.bar);panels.add(colors.panel);
    }
    assert.equal(panels.size,2,'the dialog follows light and dark mode');
    await lab.emulateMedia({colorScheme:'light'});
    await l('feedback-close').press('Space');
    assert.equal(await l('feedback-dialog').isHidden(),true);
    await results();await l('test-pass').click();

    await start('TONAL-22');await menu('tonal-panel');await menu('tonal-create');
    await l('tonal-reference-id').fill('edo22');await l('tonal-kind').selectOption('equal');
    await l('tonal-root-choice').selectOption('');await l('tonal-new-root-id').fill('R');
    await l('tonal-new-root-hz').fill('240');await l('tonal-ed-preset').selectOption('22');
    await l('tonal-preview-create').click();await l('tonal-commit').click();await completed();
    if (!await l('test-pass').isVisible()) await results();
    await l('test-pass').click();

    await start('RHYTHM-TEMPO');await openRhythmRail(lab);
    await l('rhythm-bpm').fill('90');await l('rhythm-tempo-apply').click();
    assert.equal(await l('test-pass').isDisabled(),true,'wrong BPM must not pass');
    await l('rhythm-bpm').fill('60');await l('rhythm-tempo-apply').click();await completed();
    if (!await l('test-pass').isVisible()) await results();
    await l('test-pass').click();

    await start('AUDIO-PLAY');await menu('sound-picker');
    await l('sound-choice').selectOption('preset:xs.additive-harmonic');await l('sound-apply').click();
    await l('test-objective-result').filter({hasText:'1 / 3'}).waitFor();
    await l('play').click();
    await l('test-objective-result').filter({hasText:'2 / 3'}).waitFor({timeout:10000}).catch(async error => { throw Error('Playback checkpoint (' + url + '): ' + await l('playback-status').textContent(), {cause:error}); });
    await l('stop').click();await completed();
    await menu('test-report-menu');
    const report = await download('test-report');
    assert.equal(report.attempts.at(-1).manual.status,'not run');
    assert.equal(report.attempts.at(-1).objective.status,'pass');
    await l('test-skip').click();

    await lab.setViewportSize({width:360,height:820});
    await start('UX-FIT');
    assert.ok(await lab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await openMenu(lab);await l('view-menu').click();await l('fit').click();await completed();
    await openCommands(lab);await l('report-feedback').click();
    await l('feedback-actual').fill('Could not find viewport controls at first.');
    const defect = await l('feedback-dialog').locator('button[type=submit]').evaluate(el => el.textContent);
    assert.equal(defect,'Export defect');
    const preview = JSON.parse(await l('feedback-preview').inputValue());
    assert.equal(preview.evidence.case,'UX-FIT');assert.ok(preview.evidence.actions.length);
    assert.match(preview.evidence.build,/^(?:[a-f0-9]{40}(?:-working-tree)?|source-unidentified)$/);
    assert.equal(preview.attachments.length,0);
    if (!await l('feedback-snapshot').isVisible()) await lab.getByText('Optional attachments',{exact:true}).click();
    await l('feedback-snapshot').click();
    const pendingDefect = lab.waitForEvent('download');
    await l('feedback-dialog').locator('button[type=submit]').click();
    const defectReport = parseReport(await readFile(await (await pendingDefect).path(),'utf8')).defects[0];
    assert.equal(defectReport.attachments.length,1);
    assert.equal(defectReport.evidence.case,'UX-FIT');
    await l('feedback-close').click();
    if (!portable) {
      const independent = await context.newPage();
      await independent.goto(lab.url());
      await independent.locator('#test-case').selectOption('RHYTHM-TEMPO');
      await independent.locator('#test-start').click();
      await independent.close();
      await lab.reload();await l('test-resume').waitFor();await l('test-resume').click();
      assert.match(await l('test-title').textContent(),/Find the rest of the phrase/);
      assert.match(await l('test-objective-result').textContent(),/0 \/ 1/);
    }
    await l('test-skip').click();
    await menu('test-report-menu');
    const manifest = await download('test-export-retest');
    assert.equal(parseReport(JSON.stringify(manifest)).cases[0].defect,defectReport.id);
    await l('test-import-file').setInputFiles({name:'retest.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(manifest))});
    await l('test-storage').filter({hasText:'Imported retest.'}).waitFor();
    await l('test-start').click();
    assert.match(await l('test-retest-detail').textContent(),new RegExp(defectReport.id));
    const retestReport = await download('test-report');
    assert.equal(parseReport(JSON.stringify(retestReport)).attempts.at(-1).retestOf,defectReport.id);
    await l('test-skip').click();
    if (listening) {
      await l('test-suite').selectOption('Listening');
      await start('LISTEN-TIMBRE');
      await l('listen-prepare').click();
      await l('listen-message').filter({hasText:'Ready.'}).waitFor();
      assert.equal(await l('listen-reveal').textContent(),'');
      await l('listen-a').click();
      await l('listen-message').filter({hasText:'A finished.'}).waitFor();
      await l('listen-b').click();
      await l('listen-ratings').waitFor();
      for (const id of ['attack','release','clarity','consistency','fit']) for (const side of ['A','B'])
        await l('listen-' + side + '-' + id).selectOption('3');
      await l('listen-preference').selectOption('equal');
      await l('listen-notes').fill('Browser automation exercised the ratings form.');
      await l('listen-record').click();
      assert.match(await l('listen-reveal').textContent(),/A · .+ \/ B · /);
      const measured = parseReport(JSON.stringify(await download('test-report'))).attempts.at(-1);
      assert.equal(measured.listening.mode,'blind');
      assert.equal(measured.listening.order.length,2);
      assert.equal(measured.manual.status,'not run');
    }
    if (!portable) {
      // Restore on the foreground workstation after completing the other tab.
      // Activate the production recovery button through its keyboard workflow.
      await lab.close();
      await page.bringToFront();
      assert.equal(await q('rhythm-bpm').inputValue(),'93');
      await page.reload();await q('status').filter({hasText:'Ready.'}).waitFor();
      await page.locator('#recovery-status[data-state=restore]').waitFor();
      await openCommands(page);await q('recovery-menu').locator('summary').click();await q('restore-recovery').press('Enter');
      await q("status").filter({hasText:"Working copy restored."}).waitFor();
      assert.match(await q("rhythm-tempo-points").inputValue(), /93/);
      assert.equal(await q('report-feedback').isHidden(),true,'feedback is not offered outside Test Mode');
    }
    assert.deepEqual(network,[]);
    assert.deepEqual(errors,[]);
  } finally {
    await context.close();
  }
}
