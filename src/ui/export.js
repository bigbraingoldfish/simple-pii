// Export step: shows the export gate until every uncertain card or bank
// detail has been decided. The rest of the Export step arrives in UI-E5.
import { h } from './dom.js';
import { R } from './store.js';
import { canExport } from '../engine/report.js';
import { openCheck } from './check.js';

export function renderExportStep(entry) {
  const gate = canExport(entry.detections, R);
  const n = gate.mustDecide;
  const section = h('section', {
    id: 'export-step-body',
    'data-testid': 'export-step-body',
    class: 'export-step-body',
  });

  section.appendChild(h('h2', { text: '3 Export' }));

  section.appendChild(
    h('p', {
      id: 'export-blocked',
      'data-testid': 'export-blocked',
      class: 'export-blocked',
      hidden: gate.ok,
      text: 'Decide on ' + n + ' item' + (n === 1 ? '' : 's') + ' before exporting.',
    })
  );

  section.appendChild(
    h(
      'button',
      {
        id: 'export-open-check',
        'data-testid': 'export-open-check',
        type: 'button',
        hidden: gate.ok,
        onclick: () => openCheck(),
      },
      ['Check these']
    )
  );

  section.appendChild(
    h('p', {
      id: 'export-ready-note',
      'data-testid': 'export-ready-note',
      class: 'export-ready-note',
      hidden: !gate.ok,
      text: 'Nothing is waiting on a decision.',
    })
  );

  return section;
}
