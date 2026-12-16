import { liveChannel } from './live';
import { PREVIEW_PAGE } from './page';
import { previewSnapshot } from './snapshot';
import { regenerateManifest, watchPlugin } from './watch';

export type PreviewOptions = { dir: string; others: string[]; port: number };
export type PreviewServer = { url: string; refresh: () => Promise<void>; stop: () => void };

const render = ({ dir, others }: PreviewOptions): string => JSON.stringify(previewSnapshot(dir, others));

/** Serves the preview and re-renders on every change under the plugin directory. */
export function startPreview(options: PreviewOptions): PreviewServer {
  let current = render(options);
  const live = liveChannel(current);

  const refresh = async (): Promise<void> => {
    await regenerateManifest(options.dir);
    current = render(options);
    live.publish(current);
  };

  const stopWatching = watchPlugin(options.dir, () => void refresh());

  const server = Bun.serve({
    port: options.port,
    fetch(request) {
      switch (new URL(request.url).pathname) {
        case '/events':
          return live.response();
        case '/snapshot.json':
          return new Response(current, { headers: { 'content-type': 'application/json' } });
        default:
          return new Response(PREVIEW_PAGE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    },
  });

  return {
    url: `http://localhost:${server.port}`,
    refresh,
    stop: () => {
      stopWatching();
      void server.stop(true);
    },
  };
}
