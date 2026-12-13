import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogue, findCase} from '../evaluation/catalogue.mjs';
import {fixture} from '../evaluation/fixtures.mjs';
import {createAttempt} from '../evaluation/engine.mjs';
import {createPitchWorkstationSession} from '../pitch-workstation-session.mjs';
import {createConstantTempoMap} from '../../../packages/xen-rhythm/index.mjs';

const fakeState = (host, sense = {}) => {
  const s = host.snapshot();
  return {doc: s.value, realized: s.realized, ...sense};
};
const attempt = (test, baseline, now = () => 1) => createAttempt({test, baseline, mode:'unassisted', id:'test', build:'test', now});

test('fixtures satisfy case preconditions through the workstation model', () => {
  assert.equal(new Set(catalogue.map(c => c.id)).size, catalogue.length);
  for (const task of catalogue) {
    const s = fakeState(createPitchWorkstationSession(fixture(task.fixture)), {view: task.view});
    if (task.precondition) assert.ok(task.precondition(s), task.id);
    assert.equal(new Set(task.steps.map(p => p.id)).size, task.steps.length);
  }
});

test('an incorrect tempo or a missing transition cannot generate a passing checkpoint', () => {
  const task = findCase('RHYTHM-TEMPO'), host = createPitchWorkstationSession(fixture(task.fixture));
  const exercise = attempt(task, fakeState(host));
  assert.equal(exercise.finish({status:'pass'}),false);
  host.commit(host.prepare({kind:'tempo', tempoMap:createConstantTempoMap(90)}));
  exercise.observe('edit',fakeState(host));
  assert.equal(exercise.snapshot().objective.status,'not run');
  assert.equal(exercise.lastObservation().actual.beatStart, 2 / 1.5);
  assert.equal(exercise.finish({status:'pass'}),false);
  assert.ok(exercise.finish({status:'fail',reason:'Entered 60; the beat was still early.'}));
  assert.equal(exercise.snapshot().objective.status,'fail');
  assert.equal(exercise.snapshot().objective.observedFailure.id,'retime');
});

test('manual results stay unperformed and active time excludes a hidden tab', () => {
  const task = findCase('UX-FIT');
  const host = createPitchWorkstationSession(fixture(task.fixture));
  let time = 0;
  const exercise = attempt(task,fakeState(host,{view:task.view}),() => time);
  time = 20;exercise.visibility(false);
  time = 500;exercise.visibility(true);
  time = 540;exercise.action();
  exercise.observe('view', fakeState(host,{view:{start:0,span:20,low:8000,range:4000}}));
  assert.equal(exercise.snapshot().objective.status,'pass');
  assert.equal(exercise.snapshot().manual.status,'not run');
  assert.equal(exercise.finish({status:'pass'}),false);
  assert.equal(exercise.snapshot().metrics.firstActionMs,60);
  assert.equal(exercise.snapshot().completeMs,60);
  assert.equal(exercise.finish({status:'pass',manual:{status:'pass',ease:3,expectations:'',notes:'Found Fit all'}}),true);
});

test('reports round-trip and evidence-free results cannot import as passing', async () => {
  const {parseReport, reportCSV, reportOf} = await import('../evaluation/report.mjs');
  const task = findCase('RHYTHM-TEMPO');
  const host = createPitchWorkstationSession(fixture(task.fixture));
  const exercise = attempt(task,fakeState(host));
  host.commit(host.prepare({kind:'tempo',tempoMap:createConstantTempoMap(60)}));
  exercise.observe('edit',fakeState(host));
  assert.ok(exercise.finish({status:'pass',manual:{status:'not run',ease:null,expectations:'',notes:'=unsafe sheet formula'}}));
  const report = reportOf({build:'build',attempts:[exercise.snapshot()],defects:[]});
  assert.deepEqual(parseReport(JSON.stringify(report)).attempts,report.attempts);
  assert.match(reportCSV(report),/"'=unsafe sheet formula"/);
  report.attempts[0].objective.checks = [];
  assert.throws(() => parseReport(JSON.stringify(report)), /did not pass validation/);
  assert.throws(() => parseReport(JSON.stringify({format:'xencore-retest-manifest',version:1,
    cases:[{test:'../../unknown',defect:'defect',build:'build',steps:'',expected:''}]})), /did not pass validation/);
});

test('listening order is deterministic with opposing assignments and uses an equal RMS under peak limits', async () => {
  const {listeningOrder,matchLevels} = await import('../evaluation/listening.mjs');
  assert.deepEqual(listeningOrder('just',17),[...listeningOrder('just',18)].reverse());
  const clips = [[0,.25,0,-.25],[1,0,0,-1]];
  const levels = matchLevels(clips);
  for (const [index,samples] of clips.entries()) {
    const scaled = samples.map(value => value * levels.gain[index]);
    const rms = Math.sqrt(scaled.reduce((sum,value) => sum+value**2,0) / scaled.length);
    assert.ok(Math.abs(rms-levels.referenceRms) < 1e-12);
    assert.ok(Math.max(...scaled.map(Math.abs)) <= .35);
  }
  assert.throws(() => matchLevels([[0,0],[1,0]]), /silent/);
});
