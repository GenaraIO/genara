import { describe, expect, test } from 'bun:test';
import { editWorkflow, type ServiceOwners, type WorkflowGraph } from '../src/workflow-doc';

const empty = (): WorkflowGraph => ({ elements: {}, connectors: {} });

const withElement = (id: string, fields: Record<string, unknown>, graph = empty()) => {
  graph.elements[id] = fields;
  return graph;
};

const withConnector = (graph: WorkflowGraph, id: string, originId: string, destinationId: string) => {
  graph.connectors[id] = { originId, destinationId };
  return graph;
};

describe('editWorkflow', () => {
  test('writes each step kind with the field project-service reads', () => {
    const stored = empty();
    const edit = editWorkflow(stored, {
      steps: [
        { kind: 'endpoint', refId: 'ep-1' },
        { kind: 'process', refId: 'pr-1' },
        { kind: 'event', refId: 'ev-1', eventType: 'end' },
        { kind: 'actor', name: 'Browser' },
      ],
    });

    const { elements } = edit.graph;
    const [a, b, c, d] = edit.elementIds.map((id) => elements[id]);
    // Unlinked steps share column 0 and stack.
    expect(a).toEqual({ type: 'endpoint', endpointId: 'ep-1', position: { x: 0, y: 0 } });
    expect(b).toEqual({ type: 'process', processId: 'pr-1', position: { x: 0, y: 160 } });
    expect(c).toEqual({ type: 'event', eventId: 'ev-1', eventType: 'end', position: { x: 0, y: 320 } });
    expect(d).toEqual({ type: 'actor', name: 'Browser', position: { x: 0, y: 480 } });
  });

  test('writes a cron job step as a reference to the spec cron job', () => {
    const stored = empty();
    const edit = editWorkflow(stored, { steps: [{ kind: 'cronJob', refId: 'cj-1' }] });

    expect(edit.graph.elements[edit.elementIds[0]!]).toEqual({ type: 'cronJob', cronJobId: 'cj-1', position: { x: 0, y: 0 } });
  });

  test('places new steps one row below the lowest element already drawn', () => {
    const doc = withElement('old', { type: 'actor', name: 'x', position: { x: 0, y: 320 } });
    withElement('no-position', { type: 'actor', name: 'y' }, doc);
    const stored = doc;

    const edit = editWorkflow(stored, { steps: [{ kind: 'actor', name: 'z' }] });

    expect(edit.graph.elements[edit.elementIds[0]!]?.position).toEqual({ x: 0, y: 480 });
  });

  test('draws a database step, and an arrow into it carries its access level', () => {
    const edit = editWorkflow(empty(), {
      steps: [
        { kind: 'endpoint', refId: 'ep-1' },
        { kind: 'database', refId: 'db-1' },
      ],
      links: [
        { from: 0, to: 1, access: 'read' },
      ],
    });
    const { elements, connectors } = edit.graph;
    expect(elements[edit.elementIds[1]!]).toMatchObject({ type: 'database', databaseId: 'db-1' });
    expect(Object.values(connectors).map((connector) => connector.access)).toEqual(['read']);
  });

  test('draws a whole service as a step with its serviceId', () => {
    const edit = editWorkflow(empty(), {
      steps: [{ kind: 'actor', name: 'World' }, { kind: 'service', refId: 's-web' }],
    });
    expect(edit.graph.elements[edit.elementIds[1]!]).toMatchObject({ type: 'service', serviceId: 's-web' });
  });

  test('draws an external tool as a step, with the endpoint key only when one is given', () => {
    const edit = editWorkflow(empty(), {
      steps: [{ kind: 'externalTool', refId: 't-git', endpointKey: 'api' }, { kind: 'externalTool', refId: 't-run' }],
    });
    const { elements } = edit.graph;
    expect(elements[edit.elementIds[0]!]).toMatchObject({ type: 'externalTool', toolId: 't-git', endpointKey: 'api' });
    expect(elements[edit.elementIds[1]!]).toMatchObject({ type: 'externalTool', toolId: 't-run' });
    expect(elements[edit.elementIds[1]!]).not.toHaveProperty('endpointKey');
  });

  test('refuses an access level on an arrow into an endpoint', () => {
    expect(() =>
      editWorkflow(empty(), {
        steps: [
          { kind: 'endpoint', refId: 'ep-1' },
          { kind: 'endpoint', refId: 'ep-2' },
        ],
        links: [{ from: 0, to: 1, access: 'read' }],
      }),
    ).toThrow('only an arrow into a database carries an access level');
  });

  test('links new steps by index and existing elements by id', () => {
    const stored = withElement('old', { type: 'actor', name: 'x', position: { x: 0, y: 0 } });

    const edit = editWorkflow(stored, {
      steps: [{ kind: 'endpoint', refId: 'ep-1' }],
      links: [{ from: 'old', to: 0 }],
    });

    const { connectors } = edit.graph;
    expect(Object.values(connectors)).toEqual([{ originId: 'old', destinationId: edit.elementIds[0] }]);
    expect(edit.connectorIds).toHaveLength(1);
  });

  test('a fan-out stacks the callees in the column right of their caller', () => {
    const stored = empty();
    const edit = editWorkflow(stored, {
      steps: [
        { kind: 'actor', name: 'Besucher' },
        { kind: 'endpoint', refId: 'route' },
        { kind: 'endpoint', refId: 'signup' },
        { kind: 'endpoint', refId: 'profile' },
        { kind: 'endpoint', refId: 'send' },
        { kind: 'endpoint', refId: 'resolve' },
      ],
      links: [{ from: 0, to: 1 }, { from: 1, to: 2 }, { from: 2, to: 3 }, { from: 2, to: 4 }, { from: 4, to: 5 }],
    });

    const { elements } = edit.graph;
    const at = edit.elementIds.map((id) => elements[id]?.position);
    expect(at).toEqual([
      { x: 0, y: 0 },
      { x: 280, y: 0 },
      { x: 560, y: 0 },
      { x: 840, y: 0 },
      { x: 840, y: 160 },
      { x: 1120, y: 160 },
    ]);
  });

  test('a new step lands right of an existing caller, below what is drawn, and old nodes stay', () => {
    const stored = withElement('old', { type: 'actor', name: 'x', position: { x: 40, y: 0 } });

    const edit = editWorkflow(stored, { steps: [{ kind: 'actor', name: 'y' }], links: [{ from: 'old', to: 0 }] });

    const { elements } = edit.graph;
    expect(elements.old?.position).toEqual({ x: 40, y: 0 });
    expect(elements[edit.elementIds[0]!]?.position).toEqual({ x: 280, y: 160 });
  });

  test('relayout re-places every element and nothing else', () => {
    const doc = withElement('a', { type: 'actor', name: 'a', position: { x: 999, y: 999 } });
    withElement('b', { type: 'actor', name: 'b', position: { x: 5, y: 5 } }, doc);
    withConnector(doc, 'ab', 'a', 'b');
    const stored = doc;

    const edit = editWorkflow(stored, { relayout: true });

    const after = edit.graph;
    expect(after.elements.a?.position).toEqual({ x: 0, y: 0 });
    expect(after.elements.b?.position).toEqual({ x: 280, y: 0 });
    expect(Object.keys(after.connectors)).toEqual(['ab']);
    expect(edit.elementIds).toEqual([]);
  });

  test('a change without steps and without relayout moves nothing', () => {
    const stored = withElement('a', { type: 'actor', name: 'a', position: { x: 7, y: 7 } });
    const edit = editWorkflow(stored, { removeConnectorIds: [] });
    expect(edit.graph.elements.a?.position).toEqual({ x: 7, y: 7 });
  });

  test('skips a self-loop and a duplicate, and counts them', () => {
    const doc = withElement('a', { type: 'actor', name: 'a' });
    withElement('b', { type: 'actor', name: 'b' }, doc);
    withConnector(doc, 'c-1', 'a', 'b');

    const edit = editWorkflow(doc, {
      links: [
        { from: 'a', to: 'a' },
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a' },
        { from: 'b', to: 'a' },
      ],
    });

    expect(edit.connectorIds).toHaveLength(1);
    expect(edit.skippedLinks).toBe(3);
  });

  test('refuses an index outside the steps and writes nothing', () => {
    expect(() => editWorkflow(empty(), { steps: [], links: [{ from: 0, to: 1 }] })).toThrow(
      'link end 0 is not an index of steps',
    );
  });

  test('refuses an unknown id, and an id the same call removes', () => {
    const stored = withElement('a', { type: 'actor', name: 'a' });
    expect(() => editWorkflow(stored, { links: [{ from: 'a', to: 'ghost' }] })).toThrow('"ghost"');
    expect(() =>
      editWorkflow(stored, { removeElementIds: ['a'], steps: [{ kind: 'actor', name: 'n' }], links: [{ from: 0, to: 'a' }] }),
    ).toThrow('"a"');
  });

  test('removing a step takes every arrow touching it, and a single arrow can go alone', () => {
    const doc = withElement('a', { type: 'actor', name: 'a' });
    withElement('b', { type: 'actor', name: 'b' }, doc);
    withElement('c', { type: 'actor', name: 'c' }, doc);
    withConnector(doc, 'ab', 'a', 'b');
    withConnector(doc, 'ca', 'c', 'a');
    withConnector(doc, 'bc', 'b', 'c');
    const stored = doc;

    const edit = editWorkflow(stored, { removeElementIds: ['a'], removeConnectorIds: ['bc'] });

    const after = edit.graph;
    expect(Object.keys(after.elements).sort()).toEqual(['b', 'c']);
    expect(after.connectors).toEqual({});
    expect(edit.removedElementIds).toEqual(['a']);
    expect(edit.removedConnectorIds.sort()).toEqual(['ab', 'bc', 'ca']);
  });

  test('an unknown id to remove is not reported as removed', () => {
    const stored = withElement('a', { type: 'actor', name: 'a' });
    const edit = editWorkflow(stored, { removeElementIds: ['ghost'], removeConnectorIds: ['gone'] });
    expect(edit.removedElementIds).toEqual([]);
    expect(edit.removedConnectorIds).toEqual([]);
  });
});

describe('editWorkflow arrows into a process', () => {
  const owners: ServiceOwners = {
    endpoint: new Map([['ep-a', 'svc-a']]),
    process: new Map([['pr-a', 'svc-a'], ['pr-b', 'svc-b']]),
  };
  const stored = () => {
    const doc = withElement('el-ep', { type: 'endpoint', endpointId: 'ep-a' });
    withElement('el-pa', { type: 'process', processId: 'pr-a' }, doc);
    withElement('el-pb', { type: 'process', processId: 'pr-b' }, doc);
    withElement('el-ev', { type: 'event', eventId: 'ev-1' }, doc);
    return doc;
  };

  test('refuses a stored endpoint pointing at a process of another service', () => {
    expect(() => editWorkflow(stored(), { links: [{ from: 'el-ep', to: 'el-pb' }] }, owners)).toThrow(
      'process of another service',
    );
  });

  test('allows the same service, an event as origin, and no owners at all', () => {
    expect(editWorkflow(stored(), { links: [{ from: 'el-ep', to: 'el-pa' }] }, owners).connectorIds).toHaveLength(1);
    expect(editWorkflow(stored(), { links: [{ from: 'el-ev', to: 'el-pb' }] }, owners).connectorIds).toHaveLength(1);
    expect(editWorkflow(stored(), { links: [{ from: 'el-ep', to: 'el-pb' }] }).connectorIds).toHaveLength(1);
  });

  test('checks new steps the same way', () => {
    const steps = [{ kind: 'endpoint', refId: 'ep-a' }, { kind: 'process', refId: 'pr-b' }] as const;
    expect(() => editWorkflow(empty(), { steps: [...steps], links: [{ from: 0, to: 1 }] }, owners)).toThrow(
      'process of another service',
    );
  });
});
