// Five-step guided tour, shown once after the first sample load outside test mode.
// Each step points at the control it describes.
import { h } from './dom.js';
import { TEST_MODE } from './store.js';

const TOUR_KEY = 'simple-pii:tour:v1';

const STEPS = [
  {
    target: '[data-testid="findings-panel"]',
    fallback: null,
    text: 'Everything we found is listed here by type. Each type has one rule for how it changes.',
  },
  {
    target: '[data-testid="hl"]',
    fallback: '#review-toolbar',
    text: 'Highlights show what will change. Click one to see why it was flagged.',
  },
  {
    target: '#check-badge',
    fallback: '#step-review',
    text: "These are the items we weren't sure about. Card and bank details must be decided before you can export.",
  },
  {
    target: '#view-clean',
    fallback: '#review-toolbar',
    text: "Switch to Cleaned to see exactly what you'll share.",
  },
  {
    target: '#step-export',
    fallback: '#review-toolbar',
    text: 'When it looks right, export the cleaned file and keep the report.',
  },
];

const GAP = 12;
const MARGIN = 8;

let started = false;

function readDone() {
  try {
    return localStorage.getItem(TOUR_KEY) === 'done';
  } catch {
    return false;
  }
}

function writeDone() {
  try {
    localStorage.setItem(TOUR_KEY, 'done');
  } catch {
    /* storage unavailable: the tour still closes for this page */
  }
}

const visible = (el) => {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

// A step may point inside a collapsed side panel (the findings list is closed
// below ~1440px by default). Open that panel before we look for the control, so
// the card never describes a list that is hidden and never falls back to the
// toolbar by mistake.
function openContainerFor(el) {
  if (!el || !el.closest) return;
  const panel = el.closest('.findings-panel, .columns-panel');
  if (!panel || !panel.hidden) return;
  const toggle =
    panel.id === 'findings-panel'
      ? document.querySelector('[data-testid="panel-toggle-findings"]')
      : document.querySelector('[data-testid="panel-toggle-columns"]');
  if (toggle) toggle.click();
}

function resolveTarget(step) {
  let el = step.target ? document.querySelector(step.target) : null;
  openContainerFor(el);
  if (!visible(el) && step.fallback) {
    const alt = document.querySelector(step.fallback);
    openContainerFor(alt);
    if (visible(alt)) el = alt;
  }
  if (!visible(el)) {
    const toolbar = document.querySelector('#review-toolbar');
    if (visible(toolbar)) el = toolbar;
  }
  return el;
}

function targetName(target) {
  return target.getAttribute('data-testid') || target.id || '';
}

function overlaps(a, b) {
  return !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
}

function overlapArea(a, b) {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (w <= 0 || h <= 0) return 0;
  return w * h;
}

const MIN_CARD_WIDTH = 220;

function placeCard(target, el) {
  const r = target.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const naturalW = Math.min(340, vw - MARGIN * 2);

  // Measure at a given width so a narrowed card reports its real height.
  const evaluate = (w, left, top) => {
    el.style.width = Math.min(w, naturalW) + 'px';
    const h = el.offsetHeight;
    const l = Math.max(MARGIN, Math.min(left, vw - w - MARGIN));
    const t = Math.max(MARGIN, Math.min(top, vh - h - MARGIN));
    return {
      w: Math.min(w, naturalW),
      left: l,
      top: t,
      rect: { left: l, top: t, right: l + Math.min(w, naturalW), bottom: t + h },
    };
  };

  const candidates = [
    // Full-size card to the right, left, below or above the control.
    { w: naturalW, left: r.right + GAP, top: r.top },
    { w: naturalW, left: r.left - GAP - naturalW, top: r.top },
    { w: naturalW, left: r.left, top: r.bottom + GAP },
    { w: naturalW, left: r.left, top: r.top - GAP - el.offsetHeight },
  ];

  // Narrow side band: shrink the card to fit beside a wide control like the
  // findings panel instead of dropping it on top of the control.
  const leftBand = r.left - GAP - MARGIN;
  const rightBand = vw - MARGIN - r.right - GAP;
  if (leftBand >= MIN_CARD_WIDTH) {
    candidates.push({ w: leftBand, left: MARGIN, top: r.top });
  }
  if (rightBand >= MIN_CARD_WIDTH) {
    candidates.push({ w: rightBand, left: r.right + GAP, top: r.top });
  }

  // Last resort: a viewport corner outside the control.
  const naturalH = el.offsetHeight;
  candidates.push(
    { w: naturalW, left: MARGIN, top: MARGIN },
    { w: naturalW, left: vw - naturalW - MARGIN, top: MARGIN },
    { w: naturalW, left: MARGIN, top: vh - naturalH - MARGIN },
    { w: naturalW, left: vw - naturalW - MARGIN, top: vh - naturalH - MARGIN }
  );

  let best = null;
  for (const candidate of candidates) {
    const pos = evaluate(candidate.w, candidate.left, candidate.top);
    if (!overlaps(pos.rect, r)) {
      best = pos;
      break;
    }
    if (!best || overlapArea(pos.rect, r) < overlapArea(best.rect, r)) best = pos;
  }

  el.style.width = best.w + 'px';
  el.style.left = best.left + 'px';
  el.style.top = best.top + 'px';
}

export function maybeStartTour() {
  if (TEST_MODE) return;
  if (started) return;
  if (document.getElementById('tour')) return;
  if (readDone()) return;
  started = true;

  let index = 0;
  let activeTarget = null;
  let highlighted = null;

  const count = h('p', {
    id: 'tour-count',
    'data-testid': 'tour-count',
    class: 'tour-count',
    text: '',
  });
  const text = h('p', { id: 'tour-text', 'data-testid': 'tour-text', class: 'tour-text', text: '' });
  const skip = h('button', {
    id: 'tour-skip',
    'data-testid': 'tour-skip',
    type: 'button',
    class: 'btn btn-quiet',
    text: 'Skip tour',
  });
  const next = h('button', {
    id: 'tour-next',
    'data-testid': 'tour-next',
    type: 'button',
    class: 'btn btn-quiet',
    text: 'Next',
  });

  const card = h('div', { class: 'tour-card', 'data-testid': 'tour-card' }, [
    count,
    text,
    h('div', { class: 'tour-actions' }, [skip, next]),
  ]);

  const root = h(
    'div',
    { id: 'tour', 'data-testid': 'tour', class: 'tour', role: 'dialog', 'aria-label': 'Guided tour' },
    [card]
  );

  function clearTarget() {
    if (highlighted && highlighted.classList) highlighted.classList.remove('tour-target');
    highlighted = null;
  }

  function reposition() {
    if (!activeTarget || !card.isConnected) return;
    placeCard(activeTarget, root);
  }

  function renderStep(i) {
    const step = STEPS[i];
    clearTarget();
    count.textContent = `${i + 1} of 5`;
    text.textContent = step.text;
    next.textContent = i === 4 ? 'Done' : 'Next';

    const target = resolveTarget(step);
    activeTarget = target;
    if (!target) {
      card.setAttribute('data-target', '');
      root.setAttribute('data-target', '');
      return;
    }
    card.setAttribute('data-target', targetName(target));
    root.setAttribute('data-target', targetName(target));
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center', inline: 'nearest' });
    }
    target.classList.add('tour-target');
    highlighted = target;
    placeCard(target, root);
  }

  function finish() {
    writeDone();
    clearTarget();
    activeTarget = null;
    root.remove();
    document.removeEventListener('keydown', onKeydown);
    window.removeEventListener('resize', reposition);
    window.removeEventListener('scroll', reposition, true);
    started = false;
  }

  function onKeydown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      finish();
    }
  }

  next.addEventListener('click', () => {
    if (index === 4) {
      finish();
      return;
    }
    index += 1;
    renderStep(index);
  });
  skip.addEventListener('click', finish);
  document.addEventListener('keydown', onKeydown);
  window.addEventListener('resize', reposition);
  window.addEventListener('scroll', reposition, true);

  document.body.appendChild(root);
  renderStep(0);
  next.focus();
}
