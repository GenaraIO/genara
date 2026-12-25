import { endOf, homeLookup, splitEndpoint, type End, type Graph } from "@/features/graph/model";
import type { FlowGraph } from "./doc";

const VERB: Record<string, string> = { GET: "Get", POST: "Create", PUT: "Update", PATCH: "Update", DELETE: "Delete" };
const LONGEST = 100;

const isParameter = (segment: string) => /^[:{[*]/.test(segment);
/** `invoiceLines`, `invoice-lines` and `invoice.lines` as words. */
const words = (name: string): string =>
  name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase();
const singular = (word: string): string => (/(ss|us|is)$/.test(word) ? word : word.replace(/ies$/, "y").replace(/(ch|sh|x|ss)es$/, "$1").replace(/s$/, ""));
const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** `POST /orders` creates an order, `POST /orders/:id/cancel` cancels one, `GET /orders` lists them. A path that names nothing, as `POST /`, is about its service. */
function nameOfEndpoint(label: string, service: string | undefined): string {
  const { method, path } = splitEndpoint(label);
  const own = path.split("/").filter((segment) => segment && !/^(api|v\d+)$/i.test(segment));
  const segments = service && (own.length === 0 || isParameter(own[0]!)) ? [service, ...own] : own;
  const at = segments.findLastIndex((segment) => !isParameter(segment));
  const last = words(segments[at] ?? "");
  if (!last) return "";
  const owner = segments.slice(0, at).findLast((segment) => !isParameter(segment));
  const isEnd = at === segments.length - 1;
  const one = owner && at > 0 && isParameter(segments[at - 1]!) ? singular(words(owner)) : undefined;
  // A single word after one thing is what happens to it.
  if (method === "POST" && isEnd && one && !last.endsWith("s")) return `${last} ${one}`;
  const thing = one && !last.includes(one) ? `${one} ${last}` : last;
  if (method === "GET" && isEnd && last.endsWith("s")) return `List ${thing}`;
  return `${VERB[method] ?? "Call"} ${singular(thing)}`;
}

const nameOfEnd = (end: End, service: string | undefined): string => capital(end.type === "endpoint" ? nameOfEndpoint(end.label, service) : end.type === "function" || end.type === "event" ? words(end.label) : end.label);

/** What the flow is about: where it starts, but rather the endpoint than the person who calls it. */
function startOf(flow: FlowGraph, graph: Graph): End | undefined {
  const reached = new Set(flow.edges.map((edge) => edge.toNode));
  const found = flow.nodes.flatMap((node) => {
    const end = endOf(graph, node.ref as Parameters<typeof endOf>[1]);
    return end ? [{ key: node.key, end }] : [];
  });
  const callers = new Set(found.filter(({ end }) => end.type === "actor").map(({ key }) => key));
  const called = new Set(flow.edges.filter((edge) => callers.has(edge.fromNode)).map((edge) => edge.toNode));
  const works = found.filter(({ end }) => end.type !== "actor");
  return (works.find(({ key }) => called.has(key)) ?? works.find(({ key, end }) => !reached.has(key) && end.type !== "database") ?? works[0] ?? found[0])?.end;
}

/** A name for a flow nobody has named yet, and that no other flow has. `about` is the service or workload it was started from. */
export function suggestFlowName(flow: FlowGraph, graph: Graph, taken: readonly string[], about?: string): string {
  const start = startOf(flow, graph);
  const home = start && !about ? homeLookup(graph)(start) : undefined;
  const own = about ? capital(about) : start && nameOfEnd(start, home);
  if (!own) return firstFree("New flow", taken);
  const isTaken = (name: string) => taken.some((other) => other.toLowerCase() === name.toLowerCase());
  return isTaken(own) && home ? firstFree(`${own} (${home})`, taken) : firstFree(own, taken);
}

function firstFree(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((other) => other.toLowerCase()));
  const short = name.slice(0, LONGEST - 4).trim();
  if (!used.has(short.toLowerCase())) return short;
  for (let i = 2; ; i++) if (!used.has(`${short} ${i}`.toLowerCase())) return `${short} ${i}`;
}
