import {catalogue, findCase, CATALOGUE_VERSION} from './catalogue.mjs';
import {fixture} from './fixtures.mjs';
import {decodePitchDocument} from '../pitch-document.mjs';
import {createAttempt, MAX_ATTEMPTS, modes} from './engine.mjs';
import {BUILD, createDiagnostics} from './diagnostics.mjs';
import {installListening} from './listening.mjs';
import {issueDraft, MAX_ATTACHMENT_BYTES, MAX_DEFECTS, MAX_REPORT_BYTES, parseReport,
  reportCSV, reportOf, reportSummary, retestManifest, validAttempt, validDefect} from './report.mjs';

const $ = id => document.getElementById(id);
const SESSION_KEY = 'xencore.evaluation.v1.session';
const LATEST_SESSION_KEY = 'xencore.evaluation.v1.latest';
const ORDINARY_KEY = 'xencore.evaluation.v1.feedback';
const json = data => JSON.stringify(data, null, 2);
const option = (label, value) => new Option(label, value);
const makeId = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
const statusName = value => value[0].toUpperCase() + value.slice(1);
const field = id => $(id).value.trim();

export function installEvaluation({testing, recoveryOnly, readState, stateSummary, loadFixture, download, snapshot, beforeListen}) {
  const diagnostics = createDiagnostics();
  const panel = $('test-panel');
  let current = null, attempt = null, attempts = [], draft = null, changing = false, saveTimer, recentAttempt;
  let defects = [], retests = [], activeRetest = null, draftFields = null, draftProject = null, attachments = [], attachmentGeneration = 0;
  const enabled = testing && !recoveryOnly;
  let sessionId = makeId(), resumeId;
  const validSession = value => typeof value === 'string' && /^[a-z0-9-]{12,80}$/i.test(value);
  if (enabled) {
    try {
      const inTab = sessionStorage.getItem(SESSION_KEY);
      if (validSession(inTab)) sessionId = inTab;
      else sessionStorage.setItem(SESSION_KEY,sessionId);
      const latest = localStorage.getItem(LATEST_SESSION_KEY);
      resumeId = validSession(inTab) ? inTab : validSession(latest) ? latest : null;
    } catch {}
  }
  const storageKey = id => SESSION_KEY + ':' + id;
  const listening = enabled ? installListening({beforeListen, onRecord(result) {
    attempt?.recordListening(result);
    $('test-notes').value = result.notes;
    persist();
  }}) : null;
  const testURL = new URL(location.href);
  testURL.searchParams.set('xen-tests', '1');
  $('open-test-mode').href = testURL.href;
  $('open-test-mode').hidden = testing;
  // Test Mode and feedback stay out of the normal menu; open the page with ?xen-tests=1 for them.
  $('evaluation-links').hidden = !testing;
  $('sandbox-label').hidden = !recoveryOnly;

  function latest(records, limit) {
    return [...new Map(records.map(item => [item.id, item])).values()].slice(-limit);
  }
  function getFields() {
    return {notes:field('test-notes'), expectations:field('test-expectations'), ease:field('test-ease')};
  }
  function persist(immediate = false) {
    if (!enabled) return;
    clearTimeout(saveTimer);
    const save = () => {
      try {
        const active = attempt?.snapshot() ?? draft;
        let project = draftProject;
        if (attempt && !current.steps.length && !current.listening && !current.recovery && current.id !== 'PERF-CAPACITY') {
          const wire = snapshot();
          project = wire.length <= MAX_ATTACHMENT_BYTES ? wire : null;
        }
        localStorage.setItem(storageKey(sessionId), JSON.stringify({
          version: CATALOGUE_VERSION, build: BUILD, attempts,
          defects: defects.map(item => ({...item,attachments:[]})), retests, current:active, project,
          fields: attempt ? getFields() : draftFields
        }));
        localStorage.setItem(LATEST_SESSION_KEY,sessionId);
      } catch {
        $('test-storage').textContent = 'Local session saving is unavailable. Export a report to keep your results.';
      }
    };
    if (immediate) save();
    else saveTimer = setTimeout(save, 180);
  }

  function renderList() {
    const filter = $('test-suite').value;
    const options = catalogue.filter(test => filter === 'all' || (filter === 'quick' ? test.quick : test.domain === filter));
    const previous = $('test-case').value;
    const label = test => {
      const result = attempts.findLast(item => item.test === test.id);
      return result ? test.title + ' · ' + statusName(result.disposition) : test.title;
    };
    const entries = filter === 'retests' ? retests.map(retest =>
      option((findCase(retest.test)?.title ?? retest.test) + ' · ' + retest.defect.slice(0,8), retest.defect))
      : options.map(test => option(label(test), test.id));
    $('test-case').replaceChildren(...entries);
    if (entries.some(entry => entry.value === previous)) $('test-case').value = previous;
    $('test-start').disabled = !entries.length;
    $('test-progress').textContent = new Set(attempts.filter(item => !item.abandoned && item.disposition !== 'not run').map(item => item.test)).size
      + ' of ' + catalogue.length + ' tasks recorded';
  }

  function updateEvidence() {
    const result = attempt?.snapshot();
    const checks = result?.objective.checks.length ?? 0;
    $('test-objective-result').textContent = current?.steps.length
      ? checks + ' / ' + current.steps.length + ' objective checkpoints · ' + statusName(result.objective.status)
      : 'Human observation';
    const pending = attempt?.pending();
    $('test-expected').textContent = pending?.expected ?? '';
    $('test-pass').disabled = Boolean(current?.steps.length && result.objective.status !== 'pass');
  }

  function showCase(test, mode, retest = null, resume = null) {
    if (attempt || !test) return;
    current = test;
    changing = true;
    activeRetest = retest;
    const started = performance.now();
    try {
      loadFixture(resume ? decodePitchDocument(resume.project) : fixture(test.fixture), test.view);
      attempt = createAttempt({test, mode, baseline:readState(), id:makeId(), build:BUILD, retestOf:retest?.defect, prior:resume?.record});
      recentAttempt = null;
      if (test.id === 'PERF-CAPACITY') attempt.timing('fixtureLoad',performance.now()-started);
    } catch {
      current = null;
      $('test-storage').textContent = 'The test fixture could not be loaded.';
      return false;
    } finally {
      changing = false;
    }
    $('test-pick').hidden = true;
    $('test-task-panel').hidden = false;
    $('test-title').textContent = test.title;
    $('test-task').textContent = test.task;
    $('test-objective').textContent = test.objective;
    $('test-manual').textContent = test.manual ?? '';
    $('test-retest-detail').textContent = retest ? [
      'Retest of ' + retest.defect + ' from ' + retest.build, retest.steps, retest.expected
    ].filter(Boolean).join(' · ') : '';
    $('test-recovery-sandbox').hidden = !test.recovery;
    if (test.recovery) {
      const recoveryURL = new URL(testURL);
      recoveryURL.searchParams.set('xen-recovery-sandbox', makeId());
      $('test-recovery-sandbox').href = recoveryURL.href;
    }
    listening?.show(test.listening);
    $('test-measurements').textContent = '';
    $('test-hints').replaceChildren();
    $('test-show-hint').disabled = !test.hints.length;
    $('test-notes').value = resume?.fields?.notes ?? '';
    $('test-expectations').value = resume?.fields?.expectations ?? '';
    $('test-ease').value = resume?.fields?.ease ?? '';
    if (resume) {
      for (const hint of test.hints.slice(0,resume.record.metrics.hints)) {
        const line = document.createElement('li');
        line.textContent = hint;
        $('test-hints').append(line);
      }
      $('test-show-hint').disabled = resume.record.metrics.hints >= test.hints.length;
    }
    $('test-title').focus();
    updateEvidence();
    updateTimings();
    if (mode === 'assisted' && !resume) $('test-show-hint').click();
    persist(true);
    return true;
  }
  function keep(record) {
    attempts = [...attempts, record].slice(-MAX_ATTEMPTS);
  }
  function finish(status, {skipped = false, retry = false, reason = field('test-notes')} = {}) {
    if (!attempt) return;
    const {notes, expectations, ease} = getFields();
    const observed = Boolean(notes || expectations || ease);
    if (status === 'pass' && current.listening && !attempt.snapshot().listening) {
      $('test-message').textContent = 'Record both listening ratings before marking the task passed.';
      return;
    }
    if (status === 'pass' && current.manual && !notes) {
      $('test-message').textContent = 'Record your observation before marking this task passed.';
      return;
    }
    const manual = observed ? {status: current.manual && !skipped ? status : 'not run', ease: ease ? Number(ease) : null, expectations, notes} : null;
    if (!attempt.finish({status, reason, skipped, manual})) {
      $('test-message').textContent = 'Add what happened in Observations before recording this outcome.';
      return;
    }
    const previous = current, retest = activeRetest;
    listening?.show(false);
    recentAttempt = attempt.snapshot();
    keep(recentAttempt);
    attempt = current = null;
    $('test-message').textContent = '';
    $('test-pick').hidden = false;
    $('test-task-panel').hidden = true;
    $('test-case').value = retest?.defect ?? previous.id;
    renderList();
    persist(true);
    if (retry) showCase(previous, 'repeated', retest);
    else $('test-case').focus();
  }
  function activeReport() {
    return reportOf({build:BUILD, attempts:attempt ? [...attempts.slice(1-MAX_ATTEMPTS),attempt.snapshot()] : attempts, defects});
  }
  function updateTimings() {
    if (current?.id !== 'PERF-CAPACITY') return;
    const samples = attempt.snapshot().performance;
    $('test-measurements').textContent = [['fixtureLoad','Scratch load'],['viewport','Viewport render'],['edit','Commit and UI sync']].flatMap(([key,label]) => {
      const sorted = [...samples[key]].sort((a,b) => a-b);
      if (!sorted.length) return [];
      return [label + ' (' + sorted.length + ') · median ' + sorted[Math.ceil(sorted.length/2)-1]
        + ' ms · p95 ' + sorted[Math.ceil(sorted.length*.95)-1] + ' ms · max ' + sorted.at(-1) + ' ms'];
    }).join(' / ');
  }
  function addRetests(incoming) {
    retests = [...new Map([...retests,...incoming].map(item => [item.defect,item])).values()].slice(-MAX_DEFECTS);
    $('test-retake-option').hidden = !retests.length;
  }
  function recordAbandonedDraft(reason) {
    if (!draft) return;
    const manual = draftFields ? {...draft.manual, notes:draftFields.notes, expectations:draftFields.expectations,
      ease:draftFields.ease ? Number(draftFields.ease) : null} : draft.manual;
    keep({...draft, manual, abandoned:true, reason});
    draft = draftFields = draftProject = null;
    $('test-resume').hidden = true;
  }

  if (enabled) {
    panel.hidden = false;
    try {
      const saved = resumeId ? JSON.parse(localStorage.getItem(storageKey(resumeId)) || 'null') : null;
      if (saved?.version === CATALOGUE_VERSION && Array.isArray(saved.attempts) && Array.isArray(saved.defects)) {
        attempts = saved.attempts.filter(validAttempt).slice(-MAX_ATTEMPTS);
        defects = saved.defects.filter(validDefect).slice(-MAX_DEFECTS);
        draft = validAttempt(saved.current) ? saved.current : null;
        draftProject = typeof saved.project === 'string' && saved.project.length <= MAX_ATTACHMENT_BYTES ? saved.project : null;
        if (saved.fields && ['notes','expectations','ease'].every(key => typeof saved.fields[key] === 'string'))
          draftFields = {notes:saved.fields.notes.slice(0,4000),expectations:saved.fields.expectations.slice(0,2000),
            ease:/^[1-5]$/.test(saved.fields.ease) ? saved.fields.ease : ''};
        if (Array.isArray(saved.retests) && saved.retests.length) {
          addRetests(parseReport(json({format:'xencore-retest-manifest',version:1,cases:saved.retests})).cases);
        }
        if (draft) $('test-resume').hidden = false;
      }
    } catch {
      $('test-storage').textContent = 'A previous session could not be read.';
    }
    $('test-suite').append(...[...new Set(catalogue.map(test => test.domain))].map(domain => option(domain, domain)));
    $('test-suite').addEventListener('change', renderList);
    $('test-start').addEventListener('click', () => {
      recordAbandonedDraft('Previous task left unfinished.');
      const entry = $('test-case').value;
      const retest = $('test-suite').value === 'retests' ? retests.find(item => item.defect === entry) : null;
      const mode = $('test-mode-kind').value;
      showCase(findCase(retest?.test ?? entry), retest ? 'repeated' : modes.includes(mode) ? mode : 'unassisted', retest);
    });
    $('test-resume').addEventListener('click', () => {
      if (!draft) return;
      const test = findCase(draft.test), retest = retests.find(item => item.defect === draft.retestOf);
      if (draft.build === BUILD && draftProject && !test.steps.length && !test.listening && !test.recovery) {
        const resume = {record:draft, fields:draftFields, project:draftProject};
        if (showCase(test,draft.mode,retest,resume)) {
          draft = draftFields = draftProject = null;
          $('test-resume').hidden = true;
          return;
        }
      }
      recordAbandonedDraft('Previous work retained. Restarted the task from its initial project.');
      showCase(test, 'repeated', retest);
    });
    $('test-show-hint').addEventListener('click', () => {
      const hint = attempt?.hint();
      if (!hint) return;
      const line = document.createElement('li');
      line.textContent = hint;
      $('test-hints').append(line);
      $('test-show-hint').disabled = attempt.snapshot().metrics.hints === current.hints.length;
      persist();
    });
    $('test-skip').addEventListener('click', () => finish('not run', {skipped: true, reason: field('test-notes') || 'Skipped.'}));
    $('test-reset').addEventListener('click', () => finish('not run', {skipped: true, retry: true, reason: 'Task reset.'}));
    for (const [id, status] of [['pass', 'pass'], ['fail', 'fail'], ['blocked', 'blocked'], ['na', 'not applicable']])
      $('test-' + id).addEventListener('click', () => finish(status));
    $('test-report').addEventListener('click', () => download(json(activeReport()), 'xencore-evaluation.json'));
    $('test-csv').addEventListener('click', () => download(reportCSV(activeReport()), 'xencore-evaluation.csv'));
    $('test-summary').addEventListener('click', () => download(reportSummary(activeReport()), 'xencore-evaluation.txt'));
    $('test-export-retest').addEventListener('click', () => {
      const manifest = retestManifest(defects);
      if (manifest.cases.length) download(json(manifest), 'xencore-retest.json');
      else $('test-storage').textContent = 'Record or import a defect associated with a test before exporting a retest manifest.';
    });
    $('test-import').addEventListener('click', () => $('test-import-file').click());
    $('test-import-file').addEventListener('change', async () => {
      const file = $('test-import-file').files[0];
      $('test-import-file').value = '';
      if (!file) return;
      try {
        if (file.size > MAX_REPORT_BYTES) throw Error('The report exceeds 5 MiB.');
        const imported = parseReport(await file.text());
        if (imported.kind === 'retest') {
          addRetests(imported.cases);
          $('test-suite').value = 'retests';
        } else {
          // Local records win on repeated imports of the same identifier.
          attempts = latest([...(imported.attempts ?? []), ...attempts], MAX_ATTEMPTS);
          defects = latest([...imported.defects.map(item => ({...item, attachments:[]})), ...defects], MAX_DEFECTS);
          addRetests(retestManifest(imported.defects).cases);
        }
        renderList();
        persist(true);
        $('test-storage').textContent = 'Imported ' + imported.kind + '.';
      } catch (error) {
        $('test-storage').textContent = error.message;
      }
    });
    for (const id of ['test-notes','test-expectations','test-ease']) $(id).addEventListener('input', () => persist());
    document.addEventListener('visibilitychange', () => {
      attempt?.visibility(!document.hidden);
      if (attempt) persist(true);
    });
    window.addEventListener('pagehide', () => { if (attempt) persist(true); });
    renderList();
  }

  function action(target) {
    const control = target.closest?.('button,input,select,summary');
    const id = control?.id || (control?.dataset.tool ? 'tool' : null);
    if (!id) return;
    recordAction(id);
  }
  function recordAction(id) {
    diagnostics.control(id);
    attempt?.action();
    if (attempt) persist();
  }
  document.addEventListener('click', event => {
    if (!event.isTrusted || panel.contains(event.target) || $('feedback-dialog').contains(event.target)) return;
    if (event.target.closest?.('button,summary')) action(event.target);
  }, true);
  document.addEventListener('change', event => {
    if (event.isTrusted && !panel.contains(event.target) && !$('feedback-dialog').contains(event.target)) action(event.target);
  }, true);
  document.addEventListener('pointerup', event => {
    if (event.isTrusted && event.target.closest?.('#canvas,[data-axis]')) recordAction(event.target.closest('#canvas') ? 'canvas' : 'navigator');
  }, true);
  document.addEventListener('keydown', event => {
    if (event.isTrusted && !event.repeat && event.target.closest?.('#canvas,[data-axis]')) recordAction('keyboard');
  }, true);

  let evidence;
  const dialog = $('feedback-dialog');
  const feedback = () => ({
    format: 'xencore-defect', version: 1, id: $('feedback-preview').dataset.id, date: $('feedback-preview').dataset.date,
    severity: field('feedback-severity'), type: field('feedback-type'), reproducibility: field('feedback-repeat'),
    expected: field('feedback-expected'), actual: field('feedback-actual'), reproduction: field('feedback-steps'),
    impact: field('feedback-impact'), suggestion: field('feedback-idea'),
    evidence, attachments
  });
  function preview() {
    const report = feedback(), link = $('feedback-github');
    $('feedback-preview').value = json({...report,attachments:attachments.map(({data: _data,...item}) => item)});
    link.hidden = !report.actual || !report.reproduction;
    if (!link.hidden) link.href = issueDraft(report);
    $('feedback-attachments').textContent = attachments.map(item => item.name + ' (' + item.bytes + ' bytes)').join(', ');
  }
  function attach(bytes, name, type) {
    if (!bytes.length || bytes.length > MAX_ATTACHMENT_BYTES || attachments.length >= 3)
      throw Error('Choose up to three nonempty attachments of 256 KiB or less.');
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset+8192));
    attachments.push({name:name.slice(0,120),type,bytes:bytes.length,data:btoa(binary)});
  }
  $('report-feedback').addEventListener('click', () => {
    $('feedback-form').reset();
    attachmentGeneration++;attachments = [];
    $('feedback-preview').dataset.id = makeId();
    $('feedback-preview').dataset.date = new Date().toISOString();
    const originating = attempt?.snapshot() ?? recentAttempt ?? null;
    const observation = attempt?.lastObservation() ?? originating?.objective.observedFailure ?? null;
    $('feedback-expected').value = attempt?.pending()?.expected ?? observation?.expected ?? '';
    evidence = {...diagnostics.snapshot(stateSummary(), testing), case:originating?.test ?? null,
      attempt:originating, observation};
    $('feedback-message').textContent = '';
    preview();
    dialog.showModal();
  });
  $('feedback-form').addEventListener('input', preview);
  $('feedback-snapshot').addEventListener('click', () => {
    try { attach(new TextEncoder().encode(snapshot()), 'workstation-project.json', 'application/json'); preview(); }
    catch (error) { $('feedback-message').textContent = error.message; }
  });
  $('feedback-files').addEventListener('change', async () => {
    const input = $('feedback-files'), files = [...input.files], generation = ++attachmentGeneration;
    input.value = '';
    try {
      if (files.length+attachments.length > 3 || files.some(file => file.size < 1 || file.size > MAX_ATTACHMENT_BYTES))
        throw Error('Choose up to three nonempty attachments of 256 KiB or less.');
      const prepared = await Promise.all(files.map(async file => {
        const type = /\.txt$/i.test(file.name) ? 'text/plain' : /\.json$/i.test(file.name) ? 'application/json' : file.type;
        if (!['application/json','text/plain','image/png','image/jpeg','image/webp'].includes(type))
          throw Error('Choose a PNG, JPEG, WebP, plain text or JSON file.');
        return [new Uint8Array(await file.arrayBuffer()), file.name, type];
      }));
      if (generation !== attachmentGeneration || !dialog.open) return;
      if (prepared.length+attachments.length > 3) throw Error('Choose up to three attachments.');
      for (const file of prepared) attach(...file);
      preview();
    } catch (error) {
      if (generation === attachmentGeneration) $('feedback-message').textContent = error.message;
    }
  });
  $('feedback-clear-files').addEventListener('click', () => {
    attachmentGeneration++;attachments = [];preview();
  });

  $('feedback-close').addEventListener('click', () => dialog.close());
  $('feedback-form').addEventListener('submit', event => {
    event.preventDefault();
    const defect = feedback();
    if (!defect.actual) return;
    if (!validDefect(defect)) {
      $('feedback-message').textContent = 'The feedback report could not be validated.';
      return;
    }
    if (enabled) {
      defects = latest([...defects, {...defect, attachments:[]}], MAX_DEFECTS);
      persist(true);
    } else {
      try {
        const stored = JSON.parse(localStorage.getItem(ORDINARY_KEY) || '[]');
        const local = {...defect, attachments:[]};
        localStorage.setItem(ORDINARY_KEY, JSON.stringify(latest([...stored.filter(validDefect),local],8)));
      } catch {}
    }
    download(json(defect), 'xencore-defect-' + defect.id + '.json');
    $('feedback-message').textContent = 'Feedback export requested.';
  });

  function observe(signal, observedState) {
    if (changing) return;
    diagnostics.signal(signal);
    if (signal === 'starting') listening?.stop();
    if (!attempt) return;
    const changed = attempt.observe(signal, observedState ?? readState());
    if (changed) updateEvidence();
    persist();
  }
  return {
    observe, command:diagnostics.command,
    timing(kind, ms) {
      if (current?.id !== 'PERF-CAPACITY') return;
      attempt?.timing(kind, ms);
      updateTimings();
    },
    error(message) {
      diagnostics.error(message);
      if (attempt) observe('rejected');
    }
  };
}
