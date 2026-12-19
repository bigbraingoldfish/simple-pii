// About & safety screen: the promises and proof first, then how it works,
// what each choice does, what it finds, what it doesn't check, using it at
// work, what stays on this computer, and security facts folded away.
import { h, clear } from './dom.js';
import { R } from './store.js';
import { maskValue, removeText } from '../engine/treat.js';
import { ABOUT_EXAMPLES } from './about-examples.js';

const TREATMENT_LABEL = {
  placeholder: 'Placeholder',
  mask: 'Mask',
  remove: 'Remove',
  keep: 'Keep',
};

const SECTION_TITLES = {
  how: 'How it works',
  choices: 'What each choice does',
  checks: 'What it finds',
  'not-checked': "What it doesn't check",
  work: 'Using it at work',
  storage: 'What stays on this computer',
  security: 'For security teams',
  version: 'Version',
};

function section(id, children, extraClass = '') {
  return h(
    'section',
    {
      class: 'about-section' + (extraClass ? ' ' + extraClass : ''),
      id,
      tabindex: '-1',
      'data-testid': `about-${id}`,
      'aria-labelledby': `${id}-title`,
    },
    [h('h2', { id: `${id}-title`, tabindex: '-1', text: SECTION_TITLES[id] }), ...children]
  );
}

let checking = false;

function privacyCard() {
  const result = h('p', {
    id: 'privacy-result',
    'data-testid': 'privacy-result',
    class: 'status-pill',
    role: 'status',
    'aria-live': 'polite',
    text: '',
  });

  const button = h('button', {
    id: 'privacy-test',
    'data-testid': 'privacy-test',
    type: 'button',
    class: 'btn btn-secondary',
    text: 'Try to send a test request',
  });

  button.addEventListener('click', () => {
    if (checking) return;
    checking = true;
    let violation = false;
    let finished = false;
    const started = Date.now();
    result.setAttribute('data-state', '');
    result.textContent = 'Checking\u2026';

    const onViolation = (event) => {
      const directive = event.effectiveDirective || event.violatedDirective || '';
      if (directive.startsWith('connect-src')) violation = true;
    };
    document.addEventListener('securitypolicyviolation', onViolation);

    const finish = (text, state) => {
      if (finished) return;
      finished = true;
      result.textContent = text;
      result.setAttribute('data-state', state);
      document.removeEventListener('securitypolicyviolation', onViolation);
      checking = false;
    };

    const poll = () => {
      if (finished) return;
      if (violation) {
        finish("Blocked. This page isn't allowed to connect to the internet.", 'blocked');
        return;
      }
      if (Date.now() - started >= 1000) {
        finish(
          "The request failed for another reason, so this check couldn't confirm the block.",
          'unknown'
        );
        return;
      }
      setTimeout(poll, 50);
    };

    fetch('https://example.com/simple-pii-privacy-check', {
      mode: 'no-cors',
      cache: 'no-store',
    }).then(
      () => {
        finish('Warning: the request was not blocked.', 'warning');
      },
      () => {
        poll();
      }
    );
  });

  return h('article', { id: 'privacy', class: 'promise-card', 'data-testid': 'promise-card' }, [
    h('h3', { id: 'privacy-title', class: 'promise-title', tabindex: '-1', text: 'Nothing leaves this tab' }),
    h('p', {
      class: 'promise-text',
      text:
        "This page has no server code and cannot connect to the internet. Open your browser's developer tools, choose the Network tab, and reload: you will see one request, this page itself. The button below asks the browser to make one more; the Content Security Policy should refuse it.",
    }),
    button,
    result,
  ]);
}

function promiseCard(title, text) {
  return h('article', { class: 'promise-card', 'data-testid': 'promise-card' }, [
    h('h3', { class: 'promise-title', tabindex: '-1', text: title }),
    h('p', { class: 'promise-text', text }),
  ]);
}

function promises() {
  return h('div', { class: 'about-promises', 'data-testid': 'about-promises' }, [
    privacyCard(),
    promiseCard(
      'You check every change',
      'Nothing is changed silently. Every finding shows its type, the rule that found it, and how sure it is. Uncertain card and bank details must be decided before you can export, and anything kept goes out only after you confirm.'
    ),
    promiseCard(
      'It can miss things',
      'The rules cover English names and the kinds of personal data listed below. They cannot find everything: a name written in lowercase, a passport number, or personal data inside an image will get past them. Finding nothing does not prove that nothing sensitive is there.'
    ),
  ]);
}

function howSection() {
  return section('how', [
    h('ol', { class: 'about-steps' }, [
      h('li', {
        text: 'Add a file, paste text, or open a sample. Everything is read in this tab.',
      }),
      h('li', {
        text:
          'Review what we found. Each type gets one treatment: placeholder, mask, remove, or keep.',
      }),
      h('li', {
        text:
          'Export the cleaned file or copy the cleaned text, with a report you can keep for review.',
      }),
    ]),
  ]);
}

function choicesSection() {
  const th = (text) => h('th', { text });
  const row = (choice, example, apart, putBack, useWhen) =>
    h('tr', { 'data-choice': choice }, [
      h('td', { text: example[0] }),
      h('td', {}, [example[1]]),
      h('td', { text: apart }),
      h('td', { text: putBack }),
      h('td', { text: useWhen }),
    ]);
  return section('choices', [
    h('div', { class: 'about-table-wrap' }, [
      h('table', { class: 'about-table', 'data-testid': 'choices-table' }, [
        h('thead', {}, [
          h('tr', {}, [
            th('Choice'),
            th('Example (email)'),
            th('AI can tell people apart?'),
            th('Can be put back?'),
            th('Use when'),
          ]),
        ]),
        h('tbody', {}, [
          row('placeholder', ['Placeholder', h('code', { text: '[EMAIL_1]' })], 'Yes', 'Yes', 'counting, joining, follow-ups'),
          row('mask', ['Mask', h('code', { text: 'm***@example.com' })], 'Not reliably', 'No', "readability matters, identity doesn't"),
          row('remove', ['Remove', h('code', { text: '[EMAIL REMOVED]' })], 'No', 'No', 'the value is never needed'),
          row('keep', ['Keep', h('span', { text: 'as written' })], 'Yes', 'Not needed', "the value isn't personal"),
        ]),
      ]),
    ]),
    h('p', {
      class: 'about-note',
      'data-testid': 'about-numbers-caption',
      text: 'Card, bank, password, Social Security and National Insurance numbers never get placeholders, so they can never come back into an AI answer. Masked numbers keep the last 4 digits.',
    }),
  ]);
}

function exampleOutput(cat) {
  if (cat.default === 'placeholder') return '[' + cat.prefix + '_1]';
  if (cat.default === 'remove') return removeText(cat.type, R);
  return maskValue(cat.type, ABOUT_EXAMPLES[cat.type]);
}

function checksTable(testId, items) {
  return h('div', { class: 'about-table-wrap' }, [
    h('table', { class: 'about-table', 'data-testid': testId }, [
      h('thead', {}, [
        h('tr', {}, [h('th', { text: 'Type' }), h('th', { text: 'Default' }), h('th', { text: 'Example output' })]),
      ]),
      h(
        'tbody',
        {},
        items.map((cat) =>
          h('tr', { 'data-type': cat.type }, [
            h('td', { text: cat.label }),
            h('td', { text: TREATMENT_LABEL[cat.default] }),
            h('td', {}, [h('code', { text: exampleOutput(cat) })]),
          ])
        )
      ),
    ]),
  ]);
}

function checksSection() {
  const people = R.catalog.filter((c) => c.prefix != null);
  const numbers = R.catalog.filter((c) => c.prefix == null);
  return section('checks', [
    h('h3', { text: 'People and contact details' }),
    checksTable('checks-people', people),
    h('h3', { text: 'Numbers and secrets' }),
    checksTable('checks-numbers', numbers),
  ]);
}

function notCheckedSection() {
  return section(
    'not-checked',
    [
      h(
        'ul',
        { id: 'not-checked-list' },
        R.notices.notChecked.map((text) => h('li', { text }))
      ),
      h('p', { class: 'no-findings-warning', text: R.notices.noFindingsWarning }),
    ],
    'about-callout'
  );
}

function workSection() {
  return section('work', [
    h('p', { text: R.notices.notice.paragraphs[1] }),
    h('h3', { text: 'What to send your legal or security team' }),
    h(
      'ul',
      { id: 'work-checklist' },
      R.notices.workChecklist.map((text) => h('li', { text }))
    ),
  ]);
}

function storageSection() {
  const row = (key, why) =>
    h('tr', { 'data-key': key }, [
      h('td', {}, [h('code', { text: key })]),
      h('td', { text: why }),
      h('td', { text: 'Settings, then Clear everything saved on this computer.' }),
    ]);
  return section('storage', [
    h('p', {
      'data-testid': 'never-stored',
      text: 'Never stored: your files, the values found, or the list of swaps.',
    }),
    h('div', { class: 'about-table-wrap' }, [
      h('table', { class: 'about-table', 'data-testid': 'storage-table' }, [
        h('thead', {}, [
          h('tr', {}, [h('th', { text: 'Item' }), h('th', { text: "Why it's kept" }), h('th', { text: 'How to clear' })]),
        ]),
        h('tbody', {}, [
          row('simple-pii:notice:v1', 'Remembers that you acknowledged the first-visit notice.'),
          row('simple-pii:theme', 'Your light or dark choice.'),
          row('simple-pii:tour:v1', 'Remembers that you finished the guided tour.'),
          row(
            'simple-pii:choices:v1',
            'The treatments you picked and how you set columns, keyed by column name \u2014 never a value from your file.'
          ),
        ]),
      ]),
    ]),
    h('p', {
      class: 'about-note',
      text: "No entry here holds a value from your file. All of them live in this browser's localStorage.",
    }),
  ]);
}

function cspText() {
  const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  return meta ? meta.getAttribute('content') || '' : '';
}

function securitySection() {
  return h(
    'details',
    {
      id: 'security',
      'data-testid': 'about-security',
      class: 'about-section about-details',
    },
    [
      h('summary', {}, [
        h('h2', { id: 'security-title', tabindex: '-1', text: 'For security teams' }),
      ]),
      h('p', {
        text:
          'Simple PII is one HTML file. It has no server code, no upload step, and no account.',
      }),
      h('h3', { text: 'Content Security Policy' }),
      h('pre', {}, [h('code', { id: 'csp-text', text: cspText() })]),
      h('h3', { text: 'What each part blocks' }),
      h('ul', {}, [
        h('li', { text: "default-src 'none' \u2014 nothing loads unless another rule allows it" }),
        h('li', { text: "script-src 'sha256-\u2026' \u2014 only this page's own script runs" }),
        h('li', {
          text: "connect-src 'none' \u2014 no fetch, XMLHttpRequest, WebSocket, or EventSource",
        }),
        h('li', {
          text:
            "form-action 'none' and base-uri 'none' \u2014 no form submissions and no base URL changes",
        }),
        h('li', {
          text: "img-src data: blob: and font-src data: \u2014 only images and fonts built into the page",
        }),
        h('li', {
          text:
            "object-src, frame-src, worker-src, media-src, manifest-src 'none' \u2014 no plugins, frames, workers, media, or manifest",
        }),
      ]),
      h('h3', { text: 'Encryption' }),
      h('p', {
        text:
          'Every report carries SHA-256 hashes of the original and cleaned files. A restore key is encrypted with AES-GCM 256-bit and a key derived with PBKDF2-SHA-256 at 600,000 iterations.',
      }),
    ]
  );
}

function versionSection({ version, rulesVersion, lexiconVersion }) {
  const children = [
    h('ul', {}, [
      h('li', { text: `Simple PII ${version}` }),
      h('li', { text: `rules ${rulesVersion}` }),
      h('li', { text: `name list ${lexiconVersion}` }),
    ]),
  ];

  if (location.protocol === 'http:' || location.protocol === 'https:') {
    children.push(
      h('a', {
        id: 'download-app',
        'data-testid': 'download-app',
        class: 'btn btn-secondary',
        href: location.pathname,
        download: 'simple-pii.html',
        text: 'Download this page to use offline',
      })
    );
  } else {
    children.push(
      h('p', {
        class: 'about-note',
        text: 'Open this page over HTTP to download a copy you can keep offline.',
      })
    );
  }

  return section('version', children);
}

const TOC = [
  ['how', 'How it works'],
  ['choices', 'What each choice does'],
  ['checks', 'What it finds'],
  ['not-checked', "What it doesn't check"],
  ['work', 'Using it at work'],
  ['storage', 'What stays on this computer'],
  ['security', 'For security teams'],
  ['version', 'Version'],
];

function tocNav() {
  return h(
    'nav',
    {
      id: 'about-toc',
      'data-testid': 'about-toc',
      class: 'about-toc',
      'aria-label': 'On this page',
    },
    [
      h(
        'ul',
        {},
        TOC.map(([id, label]) =>
          h('li', {}, [
            h('a', {
              href: '#/about',
              'data-target': id,
              text: label,
              onclick: (e) => {
                e.preventDefault();
                scrollToAboutSection(id);
              },
            }),
          ])
        )
      ),
    ]
  );
}

export function mountAboutScreen(root, { version, rulesVersion, lexiconVersion }) {
  if (!root) return;
  clear(root);
  root.appendChild(
    h('div', { class: 'about' }, [
      h('h1', { text: 'About and safety' }),
      h('p', {
        class: 'about-lede',
        text:
          'Simple PII finds and replaces personal information in your files before you share them with an AI tool. It runs entirely in this browser tab.',
      }),
      promises(),
      h('div', { class: 'about-grid' }, [
        tocNav(),
        h('div', { class: 'about-body' }, [
          howSection(),
          choicesSection(),
          checksSection(),
          notCheckedSection(),
          workSection(),
          storageSection(),
          securitySection(),
          versionSection({ version, rulesVersion, lexiconVersion }),
        ]),
      ]),
    ])
  );
}

export function scrollToAboutSection(id) {
  const apply = () => {
    const sectionEl = document.getElementById(id);
    if (!sectionEl) return;
    sectionEl.scrollIntoView({ block: 'start' });
    const title = sectionEl.querySelector('h2, h3, summary');
    if (title) title.focus({ preventScroll: true });
  };
  // Scroll immediately so the section is in view as soon as the route is shown
  // (About is mounted synchronously before this runs), then re-apply for a
  // frame in case post-route layout shifts the page.
  apply();
  requestAnimationFrame(() => requestAnimationFrame(apply));
}
