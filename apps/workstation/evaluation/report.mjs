import {CATALOGUE_VERSION, findCase} from './catalogue.mjs';
import {MAX_ATTEMPTS, modes, outcomes} from './engine.mjs';

export const REPORT_VERSION = 1;
export const MAX_REPORT_BYTES = 5 * 1024 * 1024;
export const MAX_ATTACHMENT_BYTES = 256 * 1024;
export const MAX_DEFECTS = 40;
const maxString = 8192;
const id = value => typeof value === 'string' && /^[\w.-]{1,128}$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, limit = maxString) => typeof value === 'string' && value.length <= limit;
const count = value => Number.isSafeInteger(value) && value >= 0;
const stamp = value => text(value, 32) && /^\d{4}-\d\d-\d\dT/.test(value) && Number.isFinite(Date.parse(value));
const build = value => id(value);
const assessment = value => object(value) && outcomes.includes(value.status) && text(value.notes, 4000)
  && text(value.expectations, 2000) && (value.ease === null || ([1,2,3,4,5].includes(value.ease)));
const metrics = value => object(value)
  && ['activeMs','actions','undo','redo','rejected','ineffective','hints'].every(key => count(value[key]))
  && (value.firstActionMs === null || count(value.firstActionMs));

function boundedData(value, depth = 0) {
  if (depth > 6) return false;
  if (value === null || typeof value === 'boolean' || Number.isFinite(value) || text(value, 1000)) return true;
  if (Array.isArray(value)) return value.length <= 64 && value.every(item => boundedData(item,depth+1));
  return object(value) && Object.keys(value).length <= 32 && Object.entries(value).every(
    ([key,item]) => id(key) && boundedData(item,depth+1));
}
const evidence = value => object(value) && id(value.id) && text(value.expected, 2048)
  && Object.hasOwn(value, 'actual') && boundedData(value.actual);

export function validAttempt(value) {
  if (!object(value)) return false;
  const task = findCase(value.test), checks = value.objective?.checks;
  return Boolean(task && id(value.id) && build(value.build) && stamp(value.date) && modes.includes(value.mode)
    && value.fixture === task.fixture && Array.isArray(value.requirements)
    && value.requirements.join('|') === task.requirements.join('|')
    && outcomes.includes(value.objective?.status) && Array.isArray(checks) && checks.length <= task.steps.length
    && checks.every((item, index) => evidence(item) && item.id === task.steps[index].id && item.expected === task.steps[index].expected)
    && (value.objective.status !== 'pass' || (task.steps.length > 0 && checks.length === task.steps.length))
    && (value.objective.status !== 'fail' || (evidence(value.objective.observedFailure) &&
      value.objective.observedFailure.id === task.steps[checks.length]?.id &&
      value.objective.observedFailure.expected === task.steps[checks.length]?.expected))
    && outcomes.includes(value.disposition) && (value.disposition !== 'pass' ||
      ((!task.steps.length || value.objective.status === 'pass') && (!task.manual || value.manual?.status === 'pass')))
    && assessment(value.manual) && metrics(value.metrics)
    && (value.disposition !== 'pass' || (!task.manual || Boolean(value.manual.notes.trim())))
    && (value.disposition !== 'pass' || (!task.listening || value.listening != null))
    && object(value.performance) && ['fixtureLoad','viewport','edit'].every(key => Array.isArray(value.performance[key])
      && value.performance[key].length <= 120 && value.performance[key].every(ms => Number.isFinite(ms) && ms >= 0))
    && (value.completeMs === null || count(value.completeMs)) && typeof value.abandoned === 'boolean'
    && text(value.reason, 4000) && (value.retestOf == null || id(value.retestOf))
    && (value.listening == null || validListening(value.listening)));
}

function validListening(value) {
  return object(value) && ['blind','labelled'].includes(value.mode) && count(value.seed)
    && ['octaves','just','22edo'].includes(value.excerpt) && ['A','B','equal'].includes(value.preference)
    && ['A','B'].every(side => object(value.ratings?.[side]) && ['attack','release','clarity','consistency','fit']
      .every(key => [1,2,3,4,5].includes(value.ratings[side][key])))
    && text(value.notes, 2000) && [44100,48000].includes(value.sampleRate)
    && Array.isArray(value.order) && value.order.length === 2 && new Set(value.order).size === 2 && value.order.every(id)
    && Array.isArray(value.gain) && value.gain.length === 2 && value.gain.every(n => Number.isFinite(n) && n > 0)
    && Number.isFinite(value.referenceRms) && value.referenceRms > 0;
}

function validDiagnostic(value) {
  return object(value) && build(value.build) && typeof value.testing === 'boolean'
    && text(value.browser, 80) && text(value.os, 40) && ['served','portable'].includes(value.origin)
    && object(value.viewport) && count(value.viewport.width) && count(value.viewport.height)
    && typeof value.coarsePointer === 'boolean' && object(value.state) && boundedData(value.state)
    && Array.isArray(value.actions) && value.actions.length <= 25 && value.actions.every(
      item => object(item) && count(item.ms) && ['control','state','command'].includes(item.kind) && text(item.name, 80))
    && Array.isArray(value.errors) && value.errors.length <= 25 && value.errors.every(
      item => object(item) && count(item.ms) && text(item.category, 80) && text(item.message, 160))
    && (value.case === null || Boolean(findCase(value.case)))
    && (value.attempt === null || (validAttempt(value.attempt) && value.attempt.test === value.case && value.attempt.build === value.build));
}

function validAttachment(value) {
  return object(value) && text(value.name, 120) && ['application/json','text/plain','image/png','image/jpeg','image/webp'].includes(value.type)
    && count(value.bytes) && value.bytes > 0 && value.bytes <= MAX_ATTACHMENT_BYTES
    && text(value.data, Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4)
    && /^[a-zA-Z0-9+/]+={0,2}$/.test(value.data)
    && value.data.length === 4 * Math.ceil(value.bytes / 3)
    && (value.data.match(/=*$/)[0].length === (3 - value.bytes % 3) % 3);
}

export function validDefect(value) {
  return object(value) && value.format === 'xencore-defect' && value.version === REPORT_VERSION
    && id(value.id) && stamp(value.date) && /^S[0-3] · /.test(value.severity) && text(value.severity, 40)
    && ['Functionality defect','Discoverability','Inefficient workflow','Conceptual confusion','Musical limitation','Feature request'].includes(value.type)
    && ['Unknown','Always','Intermittent','Once'].includes(value.reproducibility)
    && text(value.actual, 4000) && !!value.actual.trim() && text(value.reproduction, 4000)
    && ['expected','impact','suggestion'].every(key => text(value[key], 2000))
    && validDiagnostic(value.evidence)
    && Array.isArray(value.attachments) && value.attachments.length <= 3 && value.attachments.every(validAttachment);
}

export function reportOf({build: identity, attempts, defects}) {
  return {format:'xencore-evaluation-report', version:REPORT_VERSION, catalogue:CATALOGUE_VERSION,
    build:identity, attempts, defects};
}

export function parseReport(source) {
  if (!text(source, MAX_REPORT_BYTES) || new TextEncoder().encode(source).length > MAX_REPORT_BYTES)
    throw Error('The report exceeds 5 MiB.');
  let parsed;
  try { parsed = JSON.parse(source); }
  catch { throw Error('The file does not contain valid JSON.'); }
  if (!object(parsed)) throw Error('Expected a XenStudio evaluation report or retest manifest.');
  if (parsed.format === 'xencore-defect' && validDefect(parsed))
    return {kind:'defect', defects:[parsed]};
  if (parsed.format === 'xencore-evaluation-report' && parsed.version === REPORT_VERSION
    && parsed.catalogue === CATALOGUE_VERSION && build(parsed.build)
    && Array.isArray(parsed.attempts) && parsed.attempts.length <= MAX_ATTEMPTS
    && parsed.attempts.every(validAttempt) && Array.isArray(parsed.defects) && parsed.defects.length <= MAX_DEFECTS
    && parsed.defects.every(validDefect) && new Set(parsed.attempts.map(item => item.id)).size === parsed.attempts.length
    && new Set(parsed.defects.map(item => item.id)).size === parsed.defects.length)
    return {kind:'report', attempts:parsed.attempts, defects:parsed.defects};
  if (parsed.format === 'xencore-retest-manifest' && parsed.version === REPORT_VERSION
    && Array.isArray(parsed.cases) && parsed.cases.length > 0 && parsed.cases.length <= MAX_DEFECTS
    && parsed.cases.every(item => object(item) && Boolean(findCase(item.test)) && id(item.defect)
      && build(item.build) && text(item.steps, 4000) && text(item.expected, 2000)))
    return {kind:'retest', cases:parsed.cases};
  throw Error('The report version, case IDs or evidence did not pass validation.');
}

export function retestManifest(defects) {
  return {format:'xencore-retest-manifest', version:REPORT_VERSION, cases:defects.flatMap(defect =>
    defect.evidence.case ? [{test:defect.evidence.case, defect:defect.id, build:defect.evidence.build,
      steps:defect.reproduction, expected:defect.expected}] : [])};
}

const cell = raw => {
  const string = String(raw ?? '');
  return '"' + (/^\s*[=+@\-\t\r]/.test(string) ? "'" : '') + string.replaceAll('"','""') + '"';
};
export function reportCSV(report) {
  return [
    ['Case','Attempt','Build','Mode','Outcome','Objective','Manual','Active ms','Actions','Undo','Redo','Rejected','Ineffective','Hints','Retest of','Notes'],
    ...report.attempts.map(a => [a.test,a.id,a.build,a.mode,a.disposition,a.objective.status,a.manual.status,a.metrics.activeMs,
      a.metrics.actions,a.metrics.undo,a.metrics.redo,a.metrics.rejected,a.metrics.ineffective,a.metrics.hints,a.retestOf,a.manual.notes || a.reason])
  ].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
export function reportSummary(report) {
  return ['XenStudio evaluation', 'Build ' + report.build, '',
    ...report.attempts.map(a => `${a.test} · ${a.disposition} · objective ${a.objective.status} · manual ${a.manual.status}`
      + (a.retestOf ? ' · retest of ' + a.retestOf : '') + (a.reason ? '\n' + a.reason : '') + (a.manual.notes ? '\n' + a.manual.notes : '')),
    '', ...report.defects.map(d => `${d.severity} · ${d.type} · ${d.evidence.case ?? 'Ordinary composition'} · ${d.id}\n${d.actual}`)
  ].join('\n') + '\n';
}

export function issueDraft(defect) {
  let body = [
    'Build ' + defect.evidence.build, 'Case ' + (defect.evidence.case ?? 'ordinary composition'),
    'Severity ' + defect.severity, 'Reproducibility ' + defect.reproducibility,
    '## Expected', defect.expected, '## Actual', defect.actual, '## Steps', defect.reproduction,
    '## Musical impact', defect.impact, '## Suggested improvement', defect.suggestion
  ].map(line => line.slice(0, 320)).join('\n\n');
  while (encodeURIComponent(body.toWellFormed()).length > 3400) body = body.slice(0,-100);
  const url = new URL('https://github.com/NickVuci/XenStudio/issues/new');
  url.searchParams.set('title', defect.type + ' · ' + (defect.evidence.case ?? 'Workstation feedback'));
  url.searchParams.set('body', body);
  return url.href;
}
