// Reference server for TASK.md: proves the acceptance check is passable. Not shown to the agents.
const json = (status: number, body?: unknown) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  hostname: '127.0.0.1',
  async fetch(request) {
    const [area, name] = new URL(request.url).pathname.split('/').filter(Boolean);
    if (area === 'greetings' && name && request.method === 'GET') return json(200, { message: `Hello, ${decodeURIComponent(name)}!` });
    if (area === 'sums' && !name && request.method === 'POST') {
      const body = await request.json().catch(() => null);
      const valid = body && typeof body === 'object' && Object.keys(body).every((key) => ['a', 'b'].includes(key)) && Number.isInteger(body.a) && Number.isInteger(body.b);
      return valid ? json(200, { sum: body.a + body.b }) : json(400);
    }
    return json(404);
  },
});
