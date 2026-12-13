import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../../../packages/xen-math/index.mjs';
import { encodePitchContext, decodePitchContext } from '../../../packages/xen-music/index.mjs';
import { createPitchContourProject } from '../../../packages/xen-music/index.mjs';
import {
  createPitchDocument,
  encodePitchDocument,
  decodePitchDocument,
} from '../pitch-document.mjs';
import { describeTuning, guideLabelFor, planRail, readRail } from '../tuning-rail-model.mjs';
import { proposeTonalContext } from '../tonal-reference.mjs';
import { inspectReference, tuningFile } from '../tuning-tools.mjs';
const v = m.parseExactInterval,
  period = v('2'),
  id = 'tuning',
  rootHz = 220;
const context = (ref) =>
  m.createPitchIdentityContext([{ id: 'R', hz: rootHz }], m.createPitchReferenceCollection([ref]), [
    { rootId: 'R', referenceId: ref.id },
  ]);
function round(c) {
  const doc = createPitchDocument({ project: createPitchContourProject({ context: c }) });
  const text = encodePitchDocument(doc),
    out = decodePitchDocument(text);
  assert.equal(encodePitchDocument(out), text);
  return out.project.context;
}
function tamper(c, mutate) {
  const wire = JSON.parse(encodePitchContext(c));
  mutate(wire.references[0].source);
  assert.throws(() => decodePitchContext(JSON.stringify(wire)));
}
test('all interval division recipes survive project IO, rerooting and strict validation', () => {
  for (const family of ['ED', 'OD', 'UD'])
    for (const direction of ['ascending', 'descending'])
      for (const repetition of ['finite', 'periodic']) {
        const division = { family, direction, divisions: 4, span: period };
        const t = m.createIntervalDivisionTuning({ id, rootHz, division, repetition });
        const c = round(context(m.createTuningPitchReference(id, t)));
        const ref = c.collection.references[0];
        assert.deepEqual(m.divisionConstruction(ref.source.tuning), { division, repetition });
        const label = guideLabelFor(c, { referenceId: id, memberId: 'step-1' }).text;
        if (family === 'ED' && direction === 'ascending' && repetition === 'periodic')
          assert.equal(label, '1\\4');
        else assert.match(label, new RegExp('^' + family + ' '));
        const changed = round(
          proposeTonalContext(c, { kind: 'root-hz', rootId: 'R', hz: 330 }).context
        );
        assert.equal(
          m.divisionConstruction(changed.collection.references[0].source.tuning).division.direction,
          direction
        );
        tamper(c, (s) => (s.construction.family = 'invalid'));
        tamper(c, (s) => (s.construction.divisions = 5));
        tamper(c, (s) => (s.construction.unknown = 1));
      }
});
test('legacy references keep v1 and a step-like ID is insufficient to prove ED', () => {
  const t = m.createTuningReference({
    id,
    rootHz,
    period,
    members: [
      { id: 'step-0', interval: v('1') },
      { id: 'step-1', interval: v('3/2') },
    ],
  });
  const c = round(context(m.createTuningPitchReference(id, t)));
  assert.equal(JSON.parse(encodePitchContext(c)).format, 'xen-pitch-context-v1');
  assert.notEqual(describeTuning(c.collection.references[0]).family, 'equal');
});
test('MOS recipe preserves word, nominal rotation and weights through acoustic degeneracy', () => {
  const q = (n) => m.BigRational.from(BigInt(n));
  for (const word of ['LLsLLLs', 'LLsLsLs', 'LsLsLs'])
    for (const small of [0, 1, 2]) {
      const pattern = m.rotateMosPattern(m.parseMosPattern(word), 2);
      const r = m.realizeMosWeights(pattern, 'mos', period, q(2), q(small));
      const scale = m.createExactScaleMode(
        m.transposeExactScale(r.scale, v('5/4')),
        r.scale.degrees.at(-1).id
      );
      const c = round(context(m.createScalePitchReference('mos', scale, rootHz)));
      const restored = m.mosConstruction(c.collection.references[0].source.scale.scale);
      assert.deepEqual(restored.pattern, pattern);
      assert.deepEqual(restored.weights, ['2/1', small + '/1']);
      tamper(c, (s) => (s.recipe.mos.rotation = 99));
      tamper(c, (s) => (s.recipe.mos.large = ''));
    }
});
test('mapped chains and historical ED selections preserve subgroup and source tuning', () => {
  const target = {
    rootHz,
    period: '2/1',
    tuning: {
      family: 'temperament',
      mappingKey: 'meantone',
      generator: '5^(1/4)',
      count: 12,
      down: 3,
    },
    scale: { kind: 'custom', indices: [0, 2, 4] },
  };
  const c = round(planRail(null, target).context);
  const r = readRail(c);
  assert.equal(r.tuning.mappingKey, 'meantone');
  assert.equal(m.isTemperedComma(r.tuning.mapping, v('81/80')), true);
  assert.equal(planRail(c, target), null);
  assert.ok(m.chainConstruction(r.scaleRef.source.scale.degrees[0].provenance[0].tuning).mapping);
  tamper(c, (s) => (s.construction.mapping.rows[1] = s.construction.mapping.rows[0]));
  const ed = round(
    planRail(null, { ...target, tuning: { family: 'equal', divisions: 12 } }).context
  );
  assert.equal(
    m.divisionConstruction(readRail(ed).scaleRef.source.scale.degrees[0].provenance[0].tuning)
      .division.divisions,
    12
  );
});
test('JI to mapped MOS with aliases, tuning comparison and four exports', () => {
  for (const generator of ['5^(1/4)', '7\\12', '18\\31']) {
    const spec = {
      kind: 'mapped',
      mappingKey: 'meantone',
      generator,
      rootHz,
      newRoot: true,
      rootId: 'R',
      referenceId: 'result',
      members: '1/1 9/8 5/4 81/64 4/3 3/2 5/3 15/8',
    };
    const c = round(proposeTonalContext(null, { kind: 'create', spec }).context),
      ref = c.collection.references[0];
    assert.equal(ref.members.length, 8);
    assert.match(inspectReference(ref), /MOS 5L 2s/);
    assert.match(inspectReference(ref), /Kernel 81\/80/);
    assert.equal(tuningFile(ref, 60, 'scl').data.split('\n')[2], '7');
    assert.equal(tuningFile(ref, 60, 'kbm').data.split('\n')[1], '7');
    assert.equal(tuningFile(ref, 60, 'syx').data.length, 408);
    assert.match(tuningFile(ref, 60, 'tun').data, /Exact Tuning/);
  }
});
test('rail MOS retains both 31-EDO membership and rotated MOS provenance', () => {
  const target = {
    rootHz,
    period: '2/1',
    tuning: { family: 'equal', divisions: 31 },
    scale: { kind: 'mos', a: 5, b: 2, L: 5, s: 3, rotation: 2 },
  };
  const c = round(planRail(null, target).context);
  const scale = readRail(c).scaleRef.source.scale;
  assert.equal(scale.degrees[0].provenance[0].kind, 'tuning');
  assert.equal(m.mosConstruction(scale).pattern.degrees[0].id, 'd-2');
  assert.deepEqual(m.mosConstruction(scale).weights, ['5/1', '3/1']);
  const wire = JSON.parse(encodePitchContext(c));
  wire.references[1].source.recipe.mos.rotation = 1;
  assert.throws(() => decodePitchContext(JSON.stringify(wire)));
});
test('ordinary scale selections ignore the hidden MOS fields in the tonal form', () => {
  const c = planRail(null, { rootHz, period: '2', tuning: { family: 'equal', divisions: 22 } }).context;
  const spec = {
    kind: 'scale', newRoot: false, rootId: readRail(c).rootId, source: id, referenceId: 'mode',
    memberIds: 'step-0 step-7 step-13', mode: '1',
    large: '5', small: '2', largeWeight: '2', smallWeight: '1', rotation: '0',
  };
  const ref = round(proposeTonalContext(c, {kind: 'create', spec}).context).collection.references[1];
  assert.equal(ref.members.length, 3);
  assert.equal(m.mosConstruction(ref.source.scale.scale), undefined);
});
