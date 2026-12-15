import { describe, it, expect, afterEach, expectTypeOf, vi } from 'vitest';
import {
  EMPTY,
  Observable,
  filter,
  firstValueFrom,
  of,
  throwError,
  timeout,
} from 'rxjs';
import {
  AccessControlCapabilityReport,
  FromAgent,
  FromServer,
  IntegrationInstanceSpecs,
  Message,
  ProviderSpecs,
} from '@awarevue/api-types';
import {
  AgentActivity,
  AgentApp,
  AgentOptions,
  DeviceActivity,
} from '../agent-app';
import { AgentAppWithDefaultsOptions } from '../agent-app-with-defaults';
import { Agent } from '../agent';
import { AgentError } from '../agent-error';
import { DuplexTransport } from '../transport_types';
import { AGENT_PROTOCOL_VERSION } from '../constants';
import { createTransportPair } from './in-memory-transport';

/* ------------------------------------------------------------------ */
/*  Fixtures                                                          */
/* ------------------------------------------------------------------ */

type AgentMsg = Message<FromAgent>;
type ServerMsg = Message<FromServer>;

const providerSpecs: ProviderSpecs = {
  title: 'Test Provider',
  configSchema: {},
  configDefault: {},
};

const accessControl: AccessControlCapabilityReport = {
  tokens: [],
  accessObjects: ['person'],
  oneSchedulePerDoor: false,
};

const instance: IntegrationInstanceSpecs = {
  kind: 'acme',
  title: 'ACME',
  configSchema: {},
  configDefault: {},
  endpoints: [
    {
      id: 'api',
      dependsOn: [],
      claims: [
        { filter: { deviceTypes: ['door'] }, commands: ['door.release'] },
      ],
    },
  ],
};

const legacyAgent: Agent = {
  getConfigIssues$: () => of([]),
  getDevicesAndRelations$: () => of({ devices: [], relations: [] }),
  run$: (): Observable<DeviceActivity> => EMPTY,
  runCommand$: () => EMPTY,
};

/* ------------------------------------------------------------------ */
/*  Compile-time compatibility                                        */
/* ------------------------------------------------------------------ */

// Mirrors aware-paxton's createAgentApp call: it must keep compiling as is
const paxtonShapedOptions = {
  url: 'https://example.invalid',
  apiKey: '',
  providers: { paxton: providerSpecs },
  testerCliTags: ['core', 'doors'],
  accessControlProviders: { paxton: accessControl },
  agentId: 'paxton-agent',
} satisfies AgentAppWithDefaultsOptions;

// Mirrors aware-paxton's Agent object (optional members, no capabilities)
const paxtonShapedAgent: Agent = {
  ...legacyAgent,
  validateAccessChange$: () => of([]),
  applyAccessChange$: () => of({}),
  find$: () => of({}),
  describeObject$: (() => of(null)) as NonNullable<Agent['describeObject$']>,
  getResult$: () => of(null),
};

/* ------------------------------------------------------------------ */
/*  Helpers                                                           */
/* ------------------------------------------------------------------ */

type Transport = DuplexTransport<ServerMsg, AgentMsg>;

let app: AgentApp | null = null;

/** Starts an AgentApp and resolves with the first message it sends of `kind` */
const startAndCapture = (
  agent: Agent,
  options: (transport: Transport) => AgentOptions,
  kind: FromAgent['kind'],
): Promise<AgentMsg> => {
  const [agentSide, serverSide] = createTransportPair<ServerMsg, AgentMsg>();
  // subscribe before start: in-memory transports deliver synchronously
  const captured = firstValueFrom(
    serverSide.messages$.pipe(
      filter((m) => m.kind === kind),
      timeout(1000),
    ),
  );
  app = new AgentApp(agent, options(agentSide));
  app.start();
  return captured;
};

afterEach(() => {
  app?.stop();
  app = null;
  vi.useRealTimers();
});

const NAMESPACE = 'acme-site-1';
let serverSeq = 0;

/**
 * Starts an AgentApp (with fake timers) and sends it `start`, unless
 * `started` is false. Returns everything the agent sent, a way to send it
 * server messages and the replies to a request.
 */
const runAgent = async (
  agent: Agent,
  { started = true, legacy = false } = {},
) => {
  vi.useFakeTimers();
  const [agentSide, serverSide] = createTransportPair<ServerMsg, AgentMsg>();
  const sent: AgentMsg[] = [];
  serverSide.messages$.subscribe((m) => sent.push(m));

  app = new AgentApp(
    agent,
    legacy
      ? {
          agentId: 'legacy-agent',
          providers: { [NAMESPACE]: providerSpecs },
          transport: agentSide,
        }
      : { agentId: NAMESPACE, instance, transport: agentSide },
  );
  app.start();

  const send = (payload: FromServer) => {
    const id = `srv-${++serverSeq}`;
    serverSide.send({
      ...payload,
      id,
      from: 'server',
      version: AGENT_PROTOCOL_VERSION,
      on: Date.now(),
    });
    return id;
  };

  if (started) {
    send({
      kind: 'start',
      provider: NAMESPACE,
      config: {},
      lastEventForeignRef: null,
      lastEventTimestamp: null,
    });
  }
  // run$ starts 1s after start-rs
  await vi.advanceTimersByTimeAsync(1000);

  const repliesTo = (requestId: string) =>
    sent.filter((m) => 'requestId' in m && m.requestId === requestId);

  return { sent, send, repliesTo };
};

const getCapabilitiesRq = {
  kind: 'get-capabilities' as const,
  device: { provider: NAMESPACE, foreignRef: 'door-1', providerMetadata: {} },
};

/** Drops the envelope, keeping the payload */
const payloadOf = ({ id, from, on, version, ...payload }: AgentMsg) => {
  expect([typeof id, from, typeof on, version]).toEqual([
    'string',
    expect.any(String),
    'number',
    AGENT_PROTOCOL_VERSION,
  ]);
  return payload;
};

/* ------------------------------------------------------------------ */
/*  Tests                                                             */
/* ------------------------------------------------------------------ */

describe('AgentApp registration', () => {
  it('registers a legacy agent exactly as before', async () => {
    const msg = await startAndCapture(
      legacyAgent,
      (transport) => ({
        agentId: 'legacy-agent',
        providers: { legacy: providerSpecs },
        accessControlProviders: { legacy: accessControl },
        testerCliTags: ['core'],
        transport,
      }),
      'register',
    );

    const { id, on, ...payload } = msg;
    expect(typeof id).toBe('string');
    expect(typeof on).toBe('number');
    expect(payload).toStrictEqual({
      kind: 'register',
      providers: { legacy: providerSpecs },
      accessControlProviders: { legacy: accessControl },
      testerCliTags: ['core'],
      from: 'legacy-agent',
      version: AGENT_PROTOCOL_VERSION,
    });
    expect(payload).not.toHaveProperty('instance');
  });

  it('registers an instance agent with empty providers', async () => {
    const msg = await startAndCapture(
      legacyAgent,
      (transport) => ({
        agentId: 'acme-site-1',
        instance,
        accessControl,
        testerCliTags: ['capabilities'],
        transport,
      }),
      'register',
    );

    expect(msg).toMatchObject({
      kind: 'register',
      from: 'acme-site-1',
      providers: {},
      instance,
      accessControlProviders: { 'acme-site-1': accessControl },
      testerCliTags: ['capabilities'],
    });
  });

  it('runs a paxton-shaped agent with its legacy options', async () => {
    // url and apiKey only configure the default transport, which is replaced here
    const msg = await startAndCapture(
      paxtonShapedAgent,
      (transport) => ({ ...paxtonShapedOptions, transport }),
      'register',
    );

    expect(msg).toMatchObject({
      kind: 'register',
      from: 'paxton-agent',
      providers: { paxton: providerSpecs },
      accessControlProviders: { paxton: accessControl },
    });
    expect(msg).not.toHaveProperty('instance');
  });

  it('omits access control for an instance agent without it', async () => {
    const msg = await startAndCapture(
      legacyAgent,
      (transport) => ({ agentId: 'acme-site-1', instance, transport }),
      'register',
    );

    expect(msg.kind === 'register' && msg.accessControlProviders).toBe(
      undefined,
    );
  });

  it('keeps legacy and instance options apart at compile time', () => {
    type Base = { agentId: string; transport: Transport };
    expectTypeOf<
      Base & { providers: Record<string, ProviderSpecs> }
    >().toExtend<AgentOptions>();
    expectTypeOf<
      Base & { instance: IntegrationInstanceSpecs }
    >().toExtend<AgentOptions>();
    expectTypeOf<
      Base & {
        instance: IntegrationInstanceSpecs;
        providers: Record<string, ProviderSpecs>;
      }
    >().not.toExtend<AgentOptions>();
    expectTypeOf<
      Base & {
        instance: IntegrationInstanceSpecs;
        accessControlProviders: Record<string, AccessControlCapabilityReport>;
      }
    >().not.toExtend<AgentOptions>();
    // createAgentApp options keep the distinction too
    expectTypeOf<{
      url: string;
      apiKey: string;
      agentId: string;
      instance: IntegrationInstanceSpecs;
    }>().toExtend<AgentAppWithDefaultsOptions>();
    expectTypeOf<{
      url: string;
      apiKey: string;
      agentId: string;
      instance: IntegrationInstanceSpecs;
      providers: Record<string, ProviderSpecs>;
    }>().not.toExtend<AgentAppWithDefaultsOptions>();
  });
});

describe('AgentApp activity from run$', () => {
  const activities: AgentActivity[] = [
    { kind: 'endpoint-health', endpointId: 'api', healthy: true },
    { kind: 'endpoint-health', foreignRef: 'door-1', healthy: false },
    { kind: 'invalidate-capabilities', foreignRef: 'door-1' },
    {
      kind: 'state',
      foreignRef: 'door-1',
      mergeProps: { locked: true },
      removeProps: [],
    },
    {
      kind: 'event',
      foreignRef: 'door-1',
      eventTimestamp: 1700000000000,
      eventForeignRef: 'ev-1',
      event: { kind: 'door-opened' },
    },
  ];

  it('sends endpoint health as is and adds the namespace to the rest', async () => {
    const { sent } = await runAgent({
      ...legacyAgent,
      run$: () => of(...activities),
    });

    const relevant = sent
      .filter((m) => m.kind !== 'register' && m.kind !== 'start-rs')
      .map(payloadOf);
    expect(relevant).toStrictEqual([
      { kind: 'endpoint-health', endpointId: 'api', healthy: true },
      {
        kind: 'endpoint-health',
        foreignRef: 'door-1',
        healthy: false,
        provider: NAMESPACE,
      },
      {
        kind: 'invalidate-capabilities',
        foreignRef: 'door-1',
        provider: NAMESPACE,
      },
      { ...activities[3], provider: NAMESPACE },
      { ...activities[4], provider: NAMESPACE },
    ]);
  });

  it('sends state and events of a legacy agent as before', async () => {
    const { sent } = await runAgent(
      { ...legacyAgent, run$: () => of(activities[3], activities[4]) },
      { legacy: true },
    );

    const relevant = sent
      .filter((m) => m.kind === 'state' || m.kind === 'event')
      .map(payloadOf);
    expect(relevant).toStrictEqual([
      { ...activities[3], provider: NAMESPACE },
      { ...activities[4], provider: NAMESPACE },
    ]);
  });
});

describe('AgentApp get-capabilities', () => {
  const capabilities = {
    commands: ['door.release'],
    queries: [],
    events: ['door-opened'],
    stateProps: ['locked'],
  };

  it('answers with what getCapabilities$ reports', async () => {
    const seen: unknown[] = [];
    const { send, repliesTo } = await runAgent({
      ...legacyAgent,
      getCapabilities$: (context, request) => {
        seen.push([context.provider, request.device.foreignRef]);
        return of(capabilities);
      },
    });

    const id = send(getCapabilitiesRq);

    expect(seen).toEqual([[NAMESPACE, 'door-1']]);
    expect(repliesTo(id).map(payloadOf)).toStrictEqual([
      { kind: 'get-capabilities-rs', requestId: id, ...capabilities },
    ]);
  });

  it('refuses with NOT_SUPPORTED when getCapabilities$ is not implemented', async () => {
    const { send, repliesTo } = await runAgent(legacyAgent);

    const id = send(getCapabilitiesRq);

    expect(repliesTo(id)).toMatchObject([
      { kind: 'error-rs', requestId: id, code: 'NOT_SUPPORTED' },
    ]);
  });

  it('refuses with NOT_SUPPORTED when getCapabilities$ completes empty', async () => {
    const { send, repliesTo } = await runAgent({
      ...legacyAgent,
      getCapabilities$: () => EMPTY,
    });

    const id = send(getCapabilitiesRq);

    expect(repliesTo(id)).toMatchObject([
      { kind: 'error-rs', requestId: id, code: 'NOT_SUPPORTED' },
    ]);
  });

  it('passes the code of an AgentError on', async () => {
    const { send, repliesTo } = await runAgent({
      ...legacyAgent,
      getCapabilities$: () =>
        throwError(() => new AgentError('controller busy', 'TIMEOUT')),
    });

    const id = send(getCapabilitiesRq);

    expect(repliesTo(id)).toMatchObject([
      {
        kind: 'error-rs',
        requestId: id,
        code: 'TIMEOUT',
        error: expect.stringContaining('controller busy'),
      },
    ]);
  });

  it('does not answer before the provider starts (gating unchanged)', async () => {
    const { send, repliesTo } = await runAgent(
      { ...legacyAgent, getCapabilities$: () => of(capabilities) },
      { started: false },
    );

    const id = send(getCapabilitiesRq);
    await vi.advanceTimersByTimeAsync(5000);

    expect(repliesTo(id)).toEqual([]);
  });
});
