import type { AutoMedia } from '../shared/autoEdit';
import { inspectRescue } from '../shared/directorRescue';
import type { Project } from '../shared/types';

self.onmessage = ({ data }: MessageEvent<{ project: Project; media: AutoMedia[] }>) => {
  self.postMessage(inspectRescue(data.project, data.media));
};
