// About & safety screen: what we check, what we don't, work checklist, security facts.
import { h, clear } from './dom.js';
import { R } from './store.js';

const TREATMENT_LABEL = {
  placeholder: 'Placeholder',
  mask: 'Mask',
  remove: 'Remove',
  keep: 'Keep',
};

const SECTION_TITLES = {
  how: 'How it works',
  checks: 'What it finds',
  'not-checked': "What it doesn't check",
  work: 'Using it at work',
  security: 'For security teams',
  privacy: 'Check it yourself',
  version: 'Version',
};

function section(id, children) {
  return h(
    'section',
    {
      class: 'about-section',
      id,
      tabindex: '-1',
      'data-testid': `about-${id}`,
      'aria-labelledby': `${id}-title`,
    },
    [h('h2', { id: `${id}-title`, tabindex: '-1', text: SECTION_TITLES[id] }), ...children]
  );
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

function checksSection() {
  return section('checks', [
    h(
      'ul',
      { id: 'checks-list' },
      R.catalog.map((c) =>
        h('li', { 'data-type': c.type, text: `${c.label} \u2014 ${TREATMENT_LABEL[c.default]}` })
      )
    ),
    h('p', {
      class: 'about-note',
      text: 'Card, bank, password, and government ID values can only be masked or removed.',
    }),
  ]);
}

function notCheckedSection() {
  return section('not-checked', [
    h(
      'ul',
      { id: 'not-checked-list' },
      R.notices.notChecked.map((text) => h('li', { text }))
    ),
    h('p', { class: 'no-findings-warning', text: R.notices.noFindingsWarning }),
  ]);
}

function workSection() {
  return section('work', [
    ...R.notices.notice.paragraphs.map((text) => h('p', { text })),
    h('h3', { text: 'What to send your legal or security team' }),
    h(
      'ul',
      { id: 'work-checklist' },
      R.notices.workChecklist.map((text) => h('li', { text }))
    ),
    h('p', { text: R.notices.workReminder }),
  ]);
}

function cspText() {
  const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
  return meta ? meta.getAttribute('content') || '' : '';
}

function securitySection() {
  return section('security', [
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
    h('h3', { text: 'What is stored' }),
    h('ul', {}, [
      h('li', { text: "simple-pii:notice:v1 ('1' after you acknowledge the notice)" }),
      h('li', { text: "simple-pii:theme ('light', 'dark' or 'system')" }),
      h('li', { text: 'simple-pii:choices:v1 (treatment and column choices you chose to remember)' }),
    ]),
    h('h3', { text: 'Reports and restore keys' }),
    h('p', {
      text:
        'Every report carries SHA-256 hashes of the original and cleaned files. A restore key is encrypted with AES-GCM 256-bit and a key derived with PBKDF2-SHA-256 at 600,000 iterations.',
    }),
  ]);
}

let checking = false;

function privacySection() {
  const result = h('p', {
    id: 'privacy-result',
    'data-testid': 'privacy-result',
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

  return section('privacy', [
    h('p', {
      text:
        "Open your browser's developer tools, choose the Network tab, and reload this page. You will see one request: this page itself. The button below asks the browser to make one more request. The Content Security Policy should refuse it.",
    }),
    button,
    result,
  ]);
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

export function mountAboutScreen(root, { version, rulesVersion, lexiconVersion }) {
  if (!root) return;
  clear(root);
  root.appendChild(
    h('div', { class: 'about' }, [
      h('h1', { text: 'About & safety' }),
      h('p', {
        class: 'about-lede',
        text:
          'Simple PII finds and replaces personal information in your files before you share them with an AI tool. It runs entirely in this browser tab.',
      }),
      howSection(),
      checksSection(),
      notCheckedSection(),
      workSection(),
      securitySection(),
      privacySection(),
      versionSection({ version, rulesVersion, lexiconVersion }),
    ])
  );
}

export function scrollToAboutSection(id) {
  const apply = () => {
    const sectionEl = document.getElementById(id);
    if (!sectionEl) return;
    sectionEl.scrollIntoView({ block: 'start' });
    const title = sectionEl.querySelector('h2');
    if (title) title.focus({ preventScroll: true });
  };
  // Scroll immediately so the section is in view as soon as the route is shown
  // (About is mounted synchronously before this runs), then re-apply for a
  // frame in case post-route layout shifts the page.
  apply();
  requestAnimationFrame(() => requestAnimationFrame(apply));
}
