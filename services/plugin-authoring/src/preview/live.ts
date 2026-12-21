import type { ServerResponse } from 'node:http';

// Server-sent events: every open page gets the latest snapshot on connect and on each publish.
export type LiveChannel = { publish: (data: string) => void; attach: (response: ServerResponse) => void; close: () => void };

export function liveChannel(initial: string): LiveChannel {
  const pages = new Set<ServerResponse>();
  let latest = initial;
  const send = (page: ServerResponse, data: string): void => void page.write(`data: ${data}\n\n`);

  const attach = (page: ServerResponse): void => {
    page.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    pages.add(page);
    page.on('close', () => pages.delete(page));
    send(page, latest);
  };

  const publish = (data: string): void => {
    latest = data;
    for (const page of pages) send(page, data);
  };

  const close = (): void => {
    for (const page of pages) page.end();
    pages.clear();
  };

  return { publish, attach, close };
}
