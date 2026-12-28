import { cronJobLayout, type CronJobLayout, type ProjectSpecification } from '@genara-io/model';
import { listSpecElements } from './elements.js';

/** The cron jobs a plugin runs: the ones it applies to. */
export function selectCronJobs(specData: ProjectSpecification, pluginId: string): CronJobLayout[] {
  const chosen = new Set(listSpecElements(specData, pluginId, 'cronJob'));
  return cronJobLayout(specData).filter((cronJob) => chosen.has(cronJob.id));
}
