export const outcomes = ['not run', 'pass', 'fail', 'blocked', 'not applicable'];
export const modes = ['unassisted', 'assisted', 'repeated'];
export const MAX_ATTEMPTS = 120;
const clock = () => performance.now();
const copy = value => JSON.parse(JSON.stringify(value));
const measured = value => Math.max(0, Math.round(value));

export function createAttempt({test, baseline, mode, id, build, retestOf = null, prior = null, now = clock}) {
  const started = now();
  const checkpoints = [];
  let lastObservation = null;
  let activeSince = started;
  let elapsed = prior?.metrics.activeMs ?? 0;
  let live = true;
  const record = prior ? copy(prior) : {
    id, test: test.id, requirements: test.requirements, fixture: test.fixture, build, mode, retestOf,
    date: new Date().toISOString(),
    objective: {status: 'not run', checks: []},
    manual: {status: 'not run', ease: null, expectations: '', notes: ''},
    disposition: 'not run', reason: '', abandoned: false, completeMs: null,
    metrics: {activeMs: 0, firstActionMs: null, firstMeaningfulMs: null, actions: 0, undo: 0, redo: 0, rejected: 0, ineffective: 0, hints: 0},
    performance: {fixtureLoad: [], viewport: [], edit: []}
  };
  const elapsedNow = () => elapsed + (activeSince === null ? 0 : now() - activeSince);
  if (test.precondition && !test.precondition(baseline)) {
    record.objective.status = 'blocked';
    record.reason = 'The initial project did not satisfy the case precondition.';
  }
  function visibility(visible) {
    if (!live) return;
    if (visible && activeSince === null) activeSince = now();
    if (!visible && activeSince !== null) {
      elapsed = elapsedNow();
      activeSince = null;
    }
  }
  function action() {
    if (!live) return;
    record.metrics.actions++;
    record.metrics.firstActionMs ??= measured(elapsedNow());
  }
  function observe(signal, state) {
    if (!live) return false;
    if (signal === 'undo' || signal === 'redo') record.metrics[signal]++;
    if (signal === 'rejected' || signal === 'ineffective') record.metrics[signal]++;
    if (['edit','view','playing','load','save','undo','redo'].includes(signal)) record.metrics.firstMeaningfulMs ??= measured(elapsedNow());
    const next = test.steps[checkpoints.length];
    if (!next || record.objective.status !== 'not run') return false;
    let found;
    try {
      found = next.observe({signal, state, baseline, checkpoints});
    } catch {
      record.objective.status = 'blocked';
      record.reason = 'The checkpoint validator could not read the current application state.';
      return true;
    }
    if (!found) return false;
    lastObservation = {id: next.id, actual: copy(found.actual)};
    if (found.ok !== true) return true;
    checkpoints.push({state});
    record.objective.checks.push({id: next.id, expected: next.expected, actual: lastObservation.actual});
    lastObservation = null;
    if (checkpoints.length === test.steps.length) {
      record.objective.status = 'pass';
      record.completeMs = measured(elapsedNow());
    }
    return true;
  }
  function hint() {
    if (!live || record.metrics.hints >= test.hints.length) return null;
    if (record.mode === 'unassisted') record.mode = 'assisted';
    return test.hints[record.metrics.hints++];
  }
  function finish({status, reason = '', skipped = false, manual = null}) {
    if (!live || !outcomes.includes(status) || (!reason.trim() && !['pass', 'not run'].includes(status))) return false;
    if (status === 'pass' && test.steps.length && record.objective.status !== 'pass') return false;
    if (status === 'pass' && test.manual && (manual?.status !== 'pass' || !manual.notes.trim())) return false;
    if (status === 'pass' && test.listening && !record.listening) return false;
    if (manual && outcomes.includes(manual.status)) record.manual = {...manual};
    if (status === 'fail' && record.objective.status === 'not run' && lastObservation) {
      const next = test.steps[checkpoints.length];
      record.objective.status = 'fail';
      record.objective.observedFailure = {...lastObservation, expected: next.expected};
    }
    record.disposition = status;
    record.reason = reason.trim() || record.reason;
    record.abandoned = skipped;
    if (status === 'pass') record.completeMs ??= measured(elapsedNow());
    visibility(false);
    live = false;
    return true;
  }
  function snapshot() {
    return copy({...record, metrics: {...record.metrics, activeMs: measured(elapsedNow())}});
  }
  function timing(kind, ms) {
    const values = record.performance[kind];
    if (live && values && Number.isFinite(ms) && ms >= 0 && values.length < 120) values.push(Math.round(ms * 100) / 100);
  }
  return {action, observe, hint, visibility, finish, snapshot, timing,
    recordListening(result) { if (live && test.listening) record.listening = copy(result); },
    pending: () => test.steps[checkpoints.length], lastObservation: () => lastObservation};
}
