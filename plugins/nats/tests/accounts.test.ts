import { describe, expect, it } from 'bun:test';
import { accountsConf } from '../src/accounts';

const ID = { trustDomain: 'prod.genara.internal', namespace: 'backend', natsNamespace: 'nats' };
const flows = [
  { subject: 'activity.recorded', stream: 'ACTIVITY', senders: ['pat-service', 'session-service'], receivers: [{ service: 'auth-activity-service', durable: 'auth-activity-service' }] },
  { subject: 'user.deleted', stream: 'USER', senders: ['auth-service'], receivers: [{ service: 'pat-service', durable: 'pat-service' }] },
  { subject: 'project.change', stream: 'PROJECT', senders: ['project-service'], receivers: [{ service: 'project-service', durable: 'project-service' }] },
  { subject: 'project.gone', stream: 'PROJECT', senders: [], receivers: [{ service: 'project-service', durable: 'project-service' }] },
];

describe('accountsConf', () => {
  const conf = accountsConf(flows, ID);
  const block = (name: string) => conf.slice(conf.indexOf(`${name}: {`), conf.indexOf('\n}', conf.indexOf(`${name}: {`)));

  it('keeps every stream in STREAMS, owned by the nack identity', () => {
    expect(conf).toStartWith('STREAMS: {\n  jetstream: enabled\n  users: [ { user: "spiffe://prod.genara.internal/ns/nats/sa/nack" } ]');
  });

  it('exports a subject once, to every account that needs it', () => {
    expect(conf).toContain('{ service: "activity.recorded", accounts: [pat-service, session-service] }');
    expect(conf).toContain('{ service: "$JS.API.INFO", accounts: [auth-activity-service, auth-service, pat-service, project-service, session-service] }');
  });

  it('lets a receiver pull and ack only its own durable, with streamed responses', () => {
    expect(conf).toContain('{ service: "$JS.API.CONSUMER.MSG.NEXT.USER.pat-service", response_type: stream, accounts: [pat-service] }');
    expect(block('pat-service')).toContain('{ service: { account: STREAMS, subject: "$JS.ACK.USER.pat-service.>" } }');
    expect(block('pat-service')).toContain('to: "JS.S.API.CONSUMER.MSG.NEXT.USER.pat-service"');
    expect(block('auth-service')).not.toContain('CONSUMER');
  });

  it('gives each service its own inbox prefix, exported to that account alone', () => {
    expect(conf).toContain('{ stream: "_INBOX_auth-service.>", accounts: [auth-service] }');
    expect(block('auth-service')).toContain('users: [ { user: "spiffe://prod.genara.internal/ns/backend/sa/auth-service" } ]');
  });

  it('lets a receiver look up its stream, change nothing, and names a right once for all events of a stream', () => {
    expect(block('project-service')).toContain('subject: "$JS.API.STREAM.INFO.PROJECT" }, to: "JS.S.API.STREAM.INFO.PROJECT"');
    expect(block('project-service').split('subject: "$JS.API.CONSUMER.MSG.NEXT.PROJECT.project-service"')).toHaveLength(2);
    expect(conf).not.toContain('CREATE');
  });

  it('renders the same text for the same flows', () => {
    expect(accountsConf([...flows].reverse(), ID)).toBe(conf);
  });
});
