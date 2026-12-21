import { createServer } from 'node:http';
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

  // node:http, which node, bun and deno all serve with.
  const server = createServer((request, response) => {
    switch (new URL(request.url ?? '/', 'http://localhost').pathname) {
      case '/events':
        return live.attach(response);
      case '/snapshot.json':
        return void response.writeHead(200, { 'content-type': 'application/json' }).end(current);
      default:
        return void response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PREVIEW_PAGE);
    }
  });
  server.once('error', (error: NodeJS.ErrnoException) => {
    console.error(error.code === 'EADDRINUSE' ? `genara: port ${options.port} is taken\nhint: Name another with --port.` : `genara: the preview stopped: ${error.message}`);
    process.exit(1);
  });
  server.listen(options.port);

  return {
    url: `http://localhost:${options.port}`,
    refresh,
    stop: () => {
      stopWatching();
      live.close();
      server.close();
    },
  };
}
