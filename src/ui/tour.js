// Five-step guided tour, shown once after the first sample load outside test mode.
import { h } from './dom.js';
import { TEST_MODE } from './store.js';

const TOUR_KEY = 'simple-pii:tour:v1';

const STEPS = [
  'Everything we found is listed here by type. Each type has one rule for how it changes.',
  'Highlights show what will change. Click one to see why it was flagged.',
  "These are the items we weren't sure about. Card and bank details must be decided before you can export.",
  "Switch to Cleaned to see exactly what you'll share.",
  'When it looks right, export the cleaned file and keep the report.',
];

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

export function maybeStartTour() {
  if (TEST_MODE) return;
  if (started) return;
  if (document.getElementById('tour')) return;
  if (readDone()) return;
  started = true;

  let index = 0;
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
    text: 'Skip tour',
  });
  const next = h('button', {
    id: 'tour-next',
    'data-testid': 'tour-next',
    type: 'button',
    text: 'Next',
  });

  const tour = h('div', {
    id: 'tour',
    'data-testid': 'tour',
    class: 'tour',
    role: 'dialog',
    'aria-label': 'Guided tour',
  }, [count, text, h('div', { class: 'tour-actions' }, [skip, next])]);

  function renderStep(i) {
    count.textContent = `${i + 1} of 5`;
    text.textContent = STEPS[i];
    next.textContent = i === 4 ? 'Done' : 'Next';
  }

  function finish() {
    writeDone();
    tour.remove();
    document.removeEventListener('keydown', onKeydown);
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

  renderStep(0);
  document.body.appendChild(tour);
  next.focus();
}
