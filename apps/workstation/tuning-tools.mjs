import * as m from '../../packages/xen-math/index.mjs';
import { proposeTonalContext } from './tonal-reference.mjs';

const cents = (x) => Number(x.toFixed(4)) + '¢';

export function inspectReference(ref) {
  const s =
    ref.source.kind === 'scale'
      ? ref.source.scale
      : m.createScaleFromTuning(
          'inspect',
          ref.source.tuning,
          ref.members.map((x) => x.id)
        );
  const lines = [s.degrees.length + ' pitches · ' + ref.members.length + ' source degrees'];
  const mos = m.mosConstruction(s.scale ?? s);
  if (mos)
    lines.push(
      mos.pattern.notation +
        ' · ' +
        mos.pattern.degrees.map((d) => d.outgoing).join('') +
        ' · ' +
        (mos.weights?.join(' : ') ?? 'exact steps')
    );
  const chain = ref.source.kind === 'tuning' ? m.chainConstruction(ref.source.tuning) : null;
  const mapping = chain?.mapping ?? s.degrees[0]?.provenance[0]?.realization?.mapping;
  if (mapping) {
    const one = m.parseIntervalValueKey('');
    const kernel = m.temperamentKernelBasis(mapping).map((row) => {
      const comma = m.intervalFromSubgroupCoordinates(mapping.subgroup, row);
      return m.formatExactInterval(
        m.compareIntervalValues(comma, one) < 0 ? m.invertIntervalValue(comma) : comma
      );
    });
    lines.push(
      'Rank ' + mapping.rank + ' · ' + m.formatMapping(mapping),
      'Kernel ' + kernel.join(', ')
    );
  }
  if (chain)
    lines.push(
      'MOS sizes · ' +
        m
          .discoverMos(chain.generator, chain.period, 64)
          .levels.map((x) => x.cardinality)
          .join(', ')
    );
  if (ref.source.kind === 'tuning') {
    const d = m.divisionConstruction(ref.source.tuning);
    if (d?.division.family === 'ED') {
      const val = m.patentVal(
        BigInt(d.division.divisions),
        { primes: [2n, 3n, 5n, 7n, 11n, 13n] },
        d.division.span
      );
      lines.push('Patent val through 13 · ' + m.formatVal(val));
    }
  }
  if (s.degrees.length <= 256) {
    const a = m.analyzeExactScale(s);
    lines.push(
      [
        a.isMos
          ? (a.isMultiMos ? 'Multi-MOS ' : 'MOS ') + a.notation
          : a.adjacentVariety + ' step sizes',
        a.isConstantStructure ? 'constant structure' : '',
        a.isStrictlyProper ? 'strictly proper' : a.isProper ? 'proper' : '',
      ]
        .filter(Boolean)
        .join(' · ')
    );
  }
  return lines.join('\n');
}
export function tuningFile(ref, rootKey, ext) {
  const map = m.mapKeyboard(ref, rootKey);
  if (ext === 'scl') return { data: m.exportScl(map, { description: ref.id }) };
  if (ext === 'kbm') return { data: m.exportKbm(map) };
  if (ext === 'tun') return { data: m.exportTun(map) };
  if (ext !== 'syx') throw Error('Unknown tuning format.');
  const { bytes, unchanged } = m.exportMts(map, { name: ref.id, outOfRange: 'unchanged' });
  if (unchanged.length === 128) throw Error('No keys are in MIDI tuning range.');
  return {
    data: bytes,
    warning: unchanged.length
      ? unchanged.length + ' keys outside MIDI range will stay unchanged.'
      : '',
  };
}

export function installTuningTools({ host, onBegin, onCommit, onSettings, applyDiamond }) {
  const $ = (id) => document.getElementById(id);
  const select = $('math-reference'),
    catalog = $('math-catalog'),
    notice = $('math-result');
  const context = () => host.snapshot().value.project.context;
  const refs = () => context()?.collection.references ?? [];
  const message = (text) => {
    notice.textContent = text;
  };
  function attempt(fn) {
    return () => {
      try {
        message('');
        fn();
      } catch (e) {
        message(e.message);
      }
    };
  }
  function inspect() {
    const ref = refs().find((r) => r.id === select.value);
    $('math-analysis').textContent = ref
      ? inspectReference(ref)
      : 'Choose or add a tuning to inspect it.';
  }
  const analyze = attempt(() => {
    $('math-analysis').textContent = '';
    inspect();
  });
  select.onchange = analyze;
  let last;
  function sync() {
    if (!$('math-tools').open) return;
    if (last !== context() || !select.options.length) {
      last = context();
      const prev = select.value;
      select.replaceChildren(
        ...refs().map((r) => new Option(r.id + ' · ' + r.members.length, r.id))
      );
      if (refs().some((x) => x.id === prev)) select.value = prev;
      else if (refs().some((x) => x.id === 'scale')) select.value = 'scale';
      $('math-export').disabled = !refs().length;
      analyze();
    }
  }
  $('math-tools').ontoggle = sync;
  $('math-export').onclick = attempt(() => {
    const ref = refs().find((r) => r.id === select.value),
      ext = $('math-format').value;
    if (!ref) throw Error('Select a reference.');
    const { data, warning } = tuningFile(ref, $('math-root-key').valueAsNumber, ext);
    const a = document.createElement('a');
    a.download = ref.id + '.' + ext;
    a.href = URL.createObjectURL(
      new Blob([data], {
        type: ext === 'syx' ? 'application/octet-stream' : 'text/plain;charset=utf-8',
      })
    );
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    message(warning || 'Exported ' + a.download);
  });
  $('math-diamond').onclick = attempt(() =>
    applyDiamond(
      m
        .oddLimitDiamond($('math-odd').valueAsNumber)
        .map((x) => m.formatExactInterval(x.interval))
        .join(' ')
    )
  );
  catalog.replaceChildren(...m.TEMPERAMENT_CATALOG.map((t) => new Option(t.name, t.key)));
  function compare() {
    const map = m.catalogMapping(catalog.value),
      data = m.findCatalogTemperament(catalog.value);
    const methods = [
      ['WE', m.weilEuclideanTuning],
      ['CWE', m.constrainedWeilEuclideanTuning],
      ['Least squares', m.primeLeastSquaresTuning],
    ];
    $('math-comparison').textContent = [
      data.basis.join('.') + ' · ' + m.formatMapping(map),
      'Commas · ' + data.commas.join(', '),
      ...methods.map(([name, fn]) => name + ' · ' + fn(map).generatorsCents.map(cents).join(' / ')),
    ].join('\n');
  }
  catalog.onchange = attempt(() => {
    compare();
    $('math-generator').value = catalog.value === 'meantone' ? '5^(1/4)' : '';
  });
  compare();
  $('math-map').onclick = attempt(() => {
    const c = context(),
      ids = new Set(refs().map((r) => r.id));
    let index = 1;
    while (ids.has('mapped-' + index)) index++;
    const id = 'mapped-' + index,
      root = c?.roots[0];
    const spec = {
      kind: 'mapped',
      referenceId: id,
      newRoot: !root,
      rootId: root?.id ?? 'R1',
      rootHz: root?.hz ?? 220,
      mappingKey: catalog.value,
      generator: $('math-generator').value,
      members: $('math-ratios').value,
    };
    const proposal = proposeTonalContext(c, { kind: 'create', spec });
    onBegin();
    onCommit(
      host.prepareReference(proposal.context, proposal.options),
      'Map JI through ' + catalog.selectedOptions[0].text
    );
    const now = host.snapshot(),
      ref = refs().find((x) => x.id === id);
    if (!ref) throw Error('Reference was not added.');
    const pairs = ref.members.map((x) => ({ referenceId: id, memberId: x.id }));
    onSettings({
      pitchVisible: [...now.settings.pitchVisible, ...pairs],
      pitchTargets: [...now.settings.pitchTargets, ...pairs],
      snapSource: 'tonal',
    });
    sync();
    select.value = id;
    inspect();
    message('Added ' + id + ' at ' + ref.rootHz + ' Hz.');
  });
  return sync;
}
