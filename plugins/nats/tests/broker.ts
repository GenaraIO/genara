import { readFileSync, writeFileSync } from 'node:fs';
import { AckPolicy, jetstream, jetstreamManager } from '@nats-io/jetstream';
import { connect, type NatsConnection } from '@nats-io/transport-node';
import type { Authority } from '../../spire/tests/running-app';
import { accountsConf } from '../src/accounts';
import type { EventFlow } from '../src/flows';

const IMAGE = 'nats:2.15.1-alpine';
const docker = Bun.which('docker');

export const runDocker = (args: string[]): string => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([docker!, ...args]);
  if (exitCode !== 0) throw new Error(`docker ${args.join(' ')}: ${stderr.toString()}${stdout.toString()}`);
  return stdout.toString().trim();
};

/** Without Docker, or before the image was pulled, the tests of running apps skip. */
export const hasBroker = docker !== null && Bun.spawnSync([docker, 'image', 'inspect', IMAGE], { timeout: 20_000 }).exitCode === 0;

export const findPort = (): number => {
  const probe = Bun.listen({ hostname: '127.0.0.1', port: 0, socket: { data: () => undefined } });
  const { port } = probe;
  probe.stop(true);
  return port;
};

export type Broker = { container: string; port: number; connection: NatsConnection };

/** An empty NATS with JetStream, reached under one port also after a restart; what it keeps is gone then, as in development without a volume. */
export async function startBroker(): Promise<Broker> {
  const port = findPort();
  const container = runDocker(['run', '-d', '--tmpfs', '/data', '-p', `${port}:4222`, IMAGE, '-js', '-sd', '/data']);
  return { container, port, connection: await connect({ servers: `127.0.0.1:${port}`, waitOnFirstConnect: true, maxReconnectAttempts: -1, reconnectTimeWait: 200 }) };
}

export async function stopBroker(broker: Broker | undefined): Promise<void> {
  if (!broker) return;
  await broker.connection.close();
  runDocker(['rm', '-f', '-v', broker.container]);
}

/** Sends a text as it is. */
export const sendRaw = async ({ connection }: Broker, subject: string, text: string): Promise<void> => void (await jetstream(connection).publish(subject, text));

export const openManager = ({ connection }: Broker) => jetstreamManager(connection);

const CLUSTER = { trustDomain: 'test.internal', namespace: 'app', natsNamespace: 'nats' };

/** The certificate a pod of the service has. */
export const issueFor = (authority: Authority, service: string): string => authority.issue(service, [`URI:spiffe://${CLUSTER.trustDomain}/ns/${CLUSTER.namespace}/sa/${service}`]);

/** NATS as in a cluster: only certificates of the authority, the accounts of nats-accounts.yaml, and the streams and consumers of nats-streams.yaml. */
export async function startCluster(authority: Authority, flows: EventFlow[]): Promise<Broker> {
  const own = authority.issue('nats', ['DNS:localhost', 'DNS:host.docker.internal']);
  writeFileSync(`${own}/nats.conf`, `jetstream { store_dir: /data }
tls { cert_file: /etc/own/fullchain.pem, key_file: /etc/own/privkey.pem, ca_file: /etc/own/bundle.pem, verify_and_map: true }
accounts {
${accountsConf(flows, CLUSTER)}}
`);
  const port = findPort();
  const container = runDocker(['run', '-d', '--tmpfs', '/data', '-v', `${own}:/etc/own:ro`, '-p', `${port}:4222`, IMAGE, '-c', '/etc/own/nats.conf']);
  const nack = authority.issue('nack', [`URI:spiffe://${CLUSTER.trustDomain}/ns/${CLUSTER.natsNamespace}/sa/nack`]);
  const [cert, key, ca] = ['fullchain', 'privkey', 'bundle'].map((file) => readFileSync(`${nack}/${file}.pem`, 'utf8'));
  const connection = await connect({ servers: `tls://localhost:${port}`, tls: { cert, key, ca }, waitOnFirstConnect: true, maxReconnectAttempts: -1, reconnectTimeWait: 200 });
  const { streams, consumers } = await jetstreamManager(connection);
  for (const name of new Set(flows.map(({ stream }) => stream))) {
    const inside = flows.filter(({ stream }) => stream === name);
    await streams.add({ name, subjects: inside.map(({ subject }) => subject) });
    for (const durable of new Set(inside.flatMap(({ receivers }) => receivers.map((receiver) => receiver.durable)))) {
      await consumers.add(name, { durable_name: durable, ack_policy: AckPolicy.Explicit, filter_subjects: inside.filter(({ receivers }) => receivers.some((receiver) => receiver.durable === durable)).map(({ subject }) => subject) });
    }
  }
  return { container, port, connection };
}
