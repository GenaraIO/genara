import { describe, expect, it } from 'bun:test';
import { streamResources, streamSettings, withStreamNames } from '../src/streams';

const flows = [
  { subject: 'plugin.job.export', stream: 'PLUGIN_JOB', senders: ['code-generator-service'], receivers: [{ service: 'plugin-runner', durable: 'plugin-runner' }] },
  { subject: 'plugin.job.render', stream: 'PLUGIN_JOB', senders: ['code-generator-service'], receivers: [{ service: 'plugin-runner', durable: 'plugin-runner' }] },
  { subject: 'project.change', stream: 'PROJECT', senders: ['project-service'], receivers: [{ service: 'project-service', durable: 'project-service' }] },
];

describe('streamSettings', () => {
  it('reads names, limits and work-queue streams', () => {
    const settings = streamSettings({ streamNames: ['plugin.job=PLUGIN_JOBS'], streamLimits: ['PLUGIN_JOBS=1h/0', 'USER=2160h/64Mi', 'PROJECT=720h/1Gi', 'X=5s/2Ki'], workqueueStreams: ['PLUGIN_JOBS'] });
    expect(settings.names).toEqual({ 'plugin.job': 'PLUGIN_JOBS' });
    expect(settings.limits.USER).toEqual({ maxAge: '2160h', maxBytes: '67108864' });
    expect(settings.limits.PROJECT!.maxBytes).toBe('1073741824');
    expect(settings.limits.X!.maxBytes).toBe('2048');
    expect(settings.limits.PLUGIN_JOBS!.maxBytes).toBe('0');
    expect(settings.workqueue.has('PLUGIN_JOBS')).toBe(true);
  });

  it('treats a missing or odd option as empty', () => {
    expect(streamSettings({ streamNames: 'nope' })).toEqual({ names: {}, limits: {}, workqueue: new Set() });
  });

  it.each([
    ['streamNames', 'plugin.job PLUGIN_JOBS'],
    ['streamLimits', 'USER=90d/64Mi'],
  ])('fails loudly on a malformed %s entry', (key, entry) => {
    expect(() => streamSettings({ [key]: [entry] })).toThrow(key);
  });
});

describe('withStreamNames', () => {
  it('renames by the longest matching prefix and leaves the rest alone', () => {
    const renamed = withStreamNames(flows, { plugin: 'PLUGIN', 'plugin.job': 'PLUGIN_JOBS' });
    expect(renamed.map((flow) => flow.stream)).toEqual(['PLUGIN_JOBS', 'PLUGIN_JOBS', 'PROJECT']);
  });
});

describe('streamResources', () => {
  const settings = streamSettings({ streamLimits: ['PLUGIN_JOBS=1h/256Mi'], workqueueStreams: ['PLUGIN_JOBS'] });
  const out = streamResources(withStreamNames(flows, { 'plugin.job': 'PLUGIN_JOBS' }), settings);

  it('renders one stream per name with its subjects and settings', () => {
    expect(out).toContain('kind: Stream\nmetadata:\n  name: plugin-jobs\nspec:\n  name: PLUGIN_JOBS');
    expect(out).toContain('  retention: workqueue\n  storage: file\n  maxAge: 1h\n  maxBytes: 268435456');
    expect(out).toContain('  name: PROJECT\n  subjects: ["project.change.>","project.change"]\n  retention: limits\n  storage: file\n');
  });

  it('renders one durable per receiver and stream, with all events it reads there', () => {
    expect(out.split('kind: Consumer').length - 1).toBe(2);
    expect(out).toContain('  filterSubjects: ["plugin.job.export","plugin.job.render"]\n');
    expect(out).toContain('  durableName: project-service\n  filterSubject: project.change\n');
    expect(out).toContain('  name: plugin-jobs-plugin-runner\nspec:\n  streamName: PLUGIN_JOBS\n  durableName: plugin-runner');
  });
});
