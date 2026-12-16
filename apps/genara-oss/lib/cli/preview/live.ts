// Server-sent events: every open page gets the latest snapshot on connect and on each publish.
export type LiveChannel = { publish: (data: string) => void; response: () => Response };

export function liveChannel(initial: string): LiveChannel {
  const listeners = new Set<(data: string) => void>();
  let latest = initial;

  const response = (): Response => {
    let send: (data: string) => void;
    const stream = new ReadableStream({
      start(controller) {
        send = (data) => controller.enqueue(`data: ${data}\n\n`);
        listeners.add(send);
        send(latest);
      },
      cancel() {
        listeners.delete(send);
      },
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' } });
  };

  const publish = (data: string): void => {
    latest = data;
    for (const send of listeners) send(data);
  };

  return { publish, response };
}
