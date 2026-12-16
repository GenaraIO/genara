import { cronJobLayout, type CronJobLayout, type ProjectSpecification } from '@genara-io/sdk-spec';

/**
 * The cron jobs one installation runs. Cron jobs it chose (`cronJobIds`) are its own; with `claimsUnchosen` it also runs
 * every cron job no enabled installation chose. Without a choice and without the flag it runs none.
 */
export function selectCronJobs(specData: ProjectSpecification, pluginId: string, options: { claimsUnchosen?: boolean } = {}): CronJobLayout[] {
  const layout = cronJobLayout(specData);
  const installs = (specData.plugins ?? []).filter((entry) => entry.enabled);
  const chosen = new Set(installs.find((entry) => entry.id === pluginId)?.cronJobIds ?? []);
  const claimed = new Set(installs.flatMap((entry) => entry.cronJobIds ?? []));
  return layout.filter((cronJob) => chosen.has(cronJob.id) || (options.claimsUnchosen === true && !claimed.has(cronJob.id)));
}
