import { describe, expect, it } from "bun:test";
import { CliError } from "../../lib/cli/errors";
import { callServerApi, openResourceLink } from "../cli-service/resource-api";

const fakeFetch = (
  status: number,
  text: string,
  seen: { url?: string; init?: RequestInit },
): typeof fetch =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    seen.url = String(url);
    seen.init = init;
    return new Response(text, { status });
  }) as typeof fetch;

describe("the API over HTTP", () => {
  it("sends the path, the query and the JSON body, and reads the JSON answer", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    const answer = await callServerApi(
      "http://127.0.0.1:1",
      {
        method: "POST",
        segments: ["project", "shop", "services"],
        query: { cascade: "true" },
        body: { name: "a" },
      },
      fakeFetch(201, '{"id":"s1"}', seen),
    );
    expect(answer).toEqual({ status: 201, body: { id: "s1" } });
    expect(seen.url).toBe(
      "http://127.0.0.1:1/api/project/shop/services?cascade=true",
    );
    expect(seen.init).toMatchObject({ method: "POST", body: '{"name":"a"}' });
  });

  it("sends no body with GET, reads an empty answer, and refuses one that is no JSON", async () => {
    const seen: { url?: string; init?: RequestInit } = {};
    expect(
      await callServerApi(
        "http://h",
        { method: "GET", segments: ["project"] },
        fakeFetch(204, "", seen),
      ),
    ).toEqual({ status: 204, body: undefined });
    expect(seen.url).toBe("http://h/api/project");
    expect(seen.init?.body).toBeUndefined();
    await expect(
      callServerApi(
        "http://h",
        { method: "GET", segments: ["project"] },
        fakeFetch(502, "<html>", seen),
      ),
    ).rejects.toBeInstanceOf(CliError);
  });
});

describe("the link for one command", () => {
  it("runs in this process without a shipped web app", async () => {
    const local = async () => ({ status: 200, body: [] });
    const link = await openResourceLink({ findServer: () => null, local });
    expect(await link.call({ method: "GET", segments: ["project"] })).toEqual({
      status: 200,
      body: [],
    });
    link.close();
  });

  it("starts the shipped web app once and stops it on close", async () => {
    let stopped = 0;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request) =>
        Response.json({ path: new URL(request.url).pathname }),
    });
    try {
      const link = await openResourceLink({
        findServer: () => "/some/server.js",
        start: async () => ({
          url: `http://127.0.0.1:${server.port}`,
          token: "t",
          stop: () => void (stopped += 1),
        }),
      });
      expect(
        await link.call({ method: "GET", segments: ["project", "shop"] }),
      ).toEqual({ status: 200, body: { path: "/api/project/shop" } });
      link.close();
      expect(stopped).toBe(1);
    } finally {
      server.stop(true);
    }
  });
});
