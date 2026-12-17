// Orchestrates a rescan-triggering update: shows the progress overlay only once
// an update has been running for PROGRESS_DELAY_MS, so fast changes never flash
// it, while a slow rescan always offers Cancel within a second.
import { showProgress, updateProgress, hideProgress } from './add.js';
import { cancelUpdate } from './store.js';

export const PROGRESS_DELAY_MS = 400;

export async function withUpdate(name, job) {
  let shown = false;
  const timer = setTimeout(() => {
    shown = true;
    showProgress({ name, mode: 'updating', bytes: 0 });
  }, PROGRESS_DELAY_MS);
  try {
    const result = await job({
      onProgress: (f) => {
        if (shown) updateProgress(f);
      },
    });
    clearTimeout(timer);
    if (shown) hideProgress();
    return result && result.cancelled ? { cancelled: true } : result;
  } catch (err) {
    clearTimeout(timer);
    if (shown) hideProgress();
    throw err;
  }
}

export function cancelCurrentUpdate() {
  cancelUpdate();
}
