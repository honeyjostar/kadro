import type { RecutVariant } from '../shared/recut';
import type { RecutRequest, RecutResponse } from './recutWorker';

export async function planRecut(request: RecutRequest, signal: AbortSignal): Promise<RecutVariant[]> {
  if (signal.aborted) return [];
  const worker = new Worker(new URL('./recutWorker.ts', import.meta.url), { type: 'module' });
  let abort: () => void = () => undefined;
  try {
    const result = await new Promise<RecutResponse>((resolve, reject) => {
      abort = () => resolve([]);
      signal.addEventListener('abort', abort, { once: true });
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = (event) => reject(new Error(event.message));
      worker.onmessageerror = () => reject(new Error('Invalid recut response'));
      worker.postMessage(request);
    });
    const base = request.project;
    return result.map(({ focus, changes, match }) => {
      const byId = new Map(changes.map((c) => [c.id, c]));
      const tracks = base.tracks.map((t) => t.kind === 'main' ? { ...t, clips: t.clips.map((c) => byId.get(c.id) ?? c) } : t);
      return { focus, match, changed: [...byId.keys()], project: { ...base, tracks } };
    });
  } finally {
    worker.terminate();
    signal.removeEventListener('abort', abort);
  }
}
