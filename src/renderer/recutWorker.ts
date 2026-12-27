// Сравнение сотен планов не должно останавливать плеер. Обратно отправляем только замены.
import { bridgeVariants, recutVariants, type RecutVariant } from '../shared/recut';
import { mainTrack } from '../shared/timeline';
import type { AutoMedia } from '../shared/autoEdit';
import type { MediaClip, Project } from '../shared/types';

export interface RecutRequest { project: Project; ids: string[]; media: AutoMedia[]; otherSources: boolean; followFaces: boolean; bridge?: boolean }
export type RecutResponse = Array<Pick<RecutVariant, 'focus' | 'match'> & { changes: MediaClip[] }>;

self.onmessage = ({ data }: MessageEvent<RecutRequest>) => {
  const versions = data.bridge ? bridgeVariants(data.project, data.ids[0], data.media) : recutVariants(data.project, data.ids, data.media, data);
  const response: RecutResponse = versions.map(({ focus, match, project, changed }) => {
    const ids = new Set(changed);
    return { focus, match, changes: mainTrack(project).clips.filter((c): c is MediaClip => c.type === 'media' && ids.has(c.id)) };
  });
  self.postMessage(response);
};
