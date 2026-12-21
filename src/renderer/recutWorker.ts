// Сравнение сотен планов не должно останавливать плеер. Обратно отправляем только замены.
import { recutVariants, type RecutFocus } from '../shared/recut';
import { mainTrack } from '../shared/timeline';
import type { AutoMedia } from '../shared/autoEdit';
import type { MediaClip, Project } from '../shared/types';

export interface RecutRequest { project: Project; ids: string[]; media: AutoMedia[]; otherSources: boolean; followFaces: boolean }
export type RecutResponse = Array<{ focus: RecutFocus; changes: MediaClip[] }>;

self.onmessage = ({ data }: MessageEvent<RecutRequest>) => {
  const versions = recutVariants(data.project, data.ids, data.media, data);
  const response: RecutResponse = versions.map(({ focus, project, changed }) => {
    const ids = new Set(changed);
    return { focus, changes: mainTrack(project).clips.filter((c): c is MediaClip => c.type === 'media' && ids.has(c.id)) };
  });
  self.postMessage(response);
};
