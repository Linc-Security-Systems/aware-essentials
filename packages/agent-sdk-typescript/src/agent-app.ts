import {
  of,
  tap,
  mergeMap,
  merge,
  throwError,
  filter,
  switchMap,
  EMPTY,
  catchError,
  Subscription,
  retry,
  Observable,
  map,
  startWith,
  throwIfEmpty,
  delay,
  pairwise,
} from 'rxjs';
import {
  AccessRefMap,
  FromAgent,
  PushEventRq,
  PushStateUpdateRq,
  AccessObjectKind,
  ProviderSpecs,
  AccessControlCapabilityReport,
  AccessValidateChangeRs,
  DescribeObjectRs,
  FromServer,
  Message,
  PushTrackableUpdate,
  RegisterRq,
  IntegrationInstanceSpecs,
  EndpointHealth,
  InvalidateCapabilities,
  DeviceCapabilities,
} from '@awarevue/api-types';
import { AccessChangeContext, Agent, RunContext } from './agent';
import { createValidator } from './default-validator';
import { stringifyError } from './utils';
import { AgentError, AgentProgressMessage } from './agent-error';
import { DuplexTransport } from './transport_types';
import { AgentProtocol } from './agent-protocol';

type ObjectCache = Record<
  AccessObjectKind,
  Record<string, Record<string, unknown>>
>;

export type DeviceActivity =
  | Omit<PushStateUpdateRq, 'provider'>
  | Omit<PushEventRq, 'provider'>
  // ???
  | Omit<PushTrackableUpdate, 'provider'>;

/**
 * Health of an endpoint declared in `instance.endpoints` (sent as is), or of
 * a device: its own link, e.g. a controller being online (`provider` is
 * added by the SDK). Fire-and-forget.
 */
export type EndpointHealthActivity =
  | Extract<EndpointHealth, { endpointId: string }>
  | Omit<Extract<EndpointHealth, { foreignRef: string }>, 'provider'>;

/**
 * Notice that a device's capabilities may have changed; the platform then
 * sends `get-capabilities` for it. `provider` is added by the SDK.
 */
export type CapabilityInvalidation = Omit<InvalidateCapabilities, 'provider'>;

/** Everything an agent can emit from `run$` */
export type AgentActivity =
  | DeviceActivity
  | EndpointHealthActivity
  | CapabilityInvalidation;

/** Adds the namespace to every activity that carries one */
const toWire = (activity: AgentActivity, provider: string): FromAgent =>
  'endpointId' in activity ? activity : { ...activity, provider };

type AgentOptionsBase = {
  agentId: string;
  replyTimeout?: number;
  testerCliTags?: string[]; // Optional tags to include in the tester CLI for this agent, used for filtering which agents to run in tests
  transport: DuplexTransport<Message<FromServer>, Message<FromAgent>>;
};

/**
 * Options of an agent that registers `providers` (legacy). If `providers`
 * has a single key, that key is the device namespace.
 */
export type LegacyAgentOptions = AgentOptionsBase & {
  providers: Record<string, ProviderSpecs>;
  accessControlProviders?: Record<string, AccessControlCapabilityReport>;
  instance?: never;
};

/**
 * Options of an agent that serves one integration instance. The agent ID is
 * the device namespace: the `provider` of every message of this agent.
 */
export type InstanceAgentOptions = AgentOptionsBase & {
  /** The instance: kind, config specs and the endpoint graph with its claims */
  instance: IntegrationInstanceSpecs;
  /** Access control capabilities, registered under the agent ID */
  accessControl?: AccessControlCapabilityReport;
  providers?: never;
  accessControlProviders?: never;
};

export type AgentOptions = LegacyAgentOptions | InstanceAgentOptions;

/** `Omit` applied to each member of a union, so the union is kept */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown
  ? Omit<T, K>
  : never;

/** The `register` payload an agent with these options sends */
const registerPayload = (options: AgentOptions): RegisterRq =>
  options.instance
    ? {
        kind: 'register',
        providers: {},
        instance: options.instance,
        accessControlProviders: options.accessControl
          ? { [options.agentId]: options.accessControl }
          : undefined,
        testerCliTags: options.testerCliTags,
      }
    : {
        kind: 'register',
        providers: options.providers,
        accessControlProviders: options.accessControlProviders,
        testerCliTags: options.testerCliTags,
      };

export class AgentApp {
  private readonly protocol: AgentProtocol<'agent'>;

  private sub: Subscription | null = null;

  private handleResponse$ =
    <T>(requestId: string, responseBuilder?: (result: T) => FromAgent) =>
    // progress messages are sent as they come, so the builder only gets T
    (obs: Observable<T | AgentProgressMessage>) =>
      obs.pipe(
        mergeMap((result) =>
          result instanceof AgentProgressMessage
            ? of({
                kind: 'progress' as const,
                requestId,
                message: result.message,
              })
            : responseBuilder
              ? of(responseBuilder(result))
              : EMPTY,
        ),
        tap({
          error: (error) =>
            console.error(
              'Error processing request',
              requestId,
              stringifyError(error),
            ),
        }),
        catchError((error: unknown) =>
          of({
            kind: 'error-rs' as const,
            requestId,
            error: stringifyError(error),
            code: error instanceof AgentError ? error.code : undefined,
          }),
        ),
        tap((rs) => this.protocol.send(rs)),
      );

  private createAccessChangeContext = (
    context: RunContext,
    refMap: AccessRefMap,
    objectCache: ObjectCache,
  ): AccessChangeContext => {
    return {
      ...context,
      objectsById: <T>(objectKind: AccessObjectKind, objectId: string) => {
        const objectKindRefs = refMap[objectKind] || {};
        const refs = objectKindRefs[objectId] || [];
        return refs.flatMap((foreignRef) => {
          const value = objectCache[objectKind][foreignRef];
          return value ? [value as T] : ([] as T[]);
        });
      },
      objectByForeignRef: <T>(
        objectKind: AccessObjectKind,
        foreignRef: string,
      ) => {
        return (objectCache[objectKind][foreignRef] as T) || null;
      },
    };
  };

  private runProvider$ = (context: RunContext & { startRequestId: string }) => {
    const changeValidator$ = createValidator(this.agent);
    // we assume that there will be only one validate-apply cycle per agent at the same time
    let objectCache: ObjectCache = {
      person: {},
      accessRule: {},
      schedule: {},
      zone: {},
      device: {},
    };

    return this.options.transport.messages$.pipe(
      startWith(null), // emit immediately to ensure subscription is active
      mergeMap((message) => {
        // Send start-rs on the first emission (null) to signal we're ready
        if (message === null) {
          this.protocol.send({
            kind: 'start-rs' as const,
            requestId: context.startRequestId,
          });
          return of(null).pipe(
            delay(1000),
            mergeMap(() =>
              this.agent
                .run$(context)
                .pipe(
                  tap((activity) =>
                    this.protocol.send(toWire(activity, context.provider)),
                  ),
                ),
            ),
          );
        }

        switch (message.kind) {
          // handle commands
          case 'command':
            return this.agent.runCommand$(context, message).pipe(
              // if command observable completes without emitting, throw not supported error
              throwIfEmpty(
                () =>
                  new AgentError(
                    `Agent ${context.provider} does not support command ${message.command}`,
                    'NOT_SUPPORTED',
                  ),
              ),
              this.handleResponse$(message.id, (result) => ({
                kind: 'command-rs' as const,
                requestId: message.id,
                result,
              })),
            );

          case 'query':
            if (!this.agent.getResult$) {
              return throwError(
                () =>
                  new AgentError(
                    `Agent ${context.provider} does not support queries`,
                    'NOT_SUPPORTED',
                  ),
              ).pipe(
                this.handleResponse$(message.id, (result) => ({
                  kind: 'query-rs' as const,
                  requestId: message.id,
                  result,
                })),
              );
            }
            return this.agent.getResult$(context, message).pipe(
              // if query observable completes without emitting, throw not supported error
              throwIfEmpty(
                () =>
                  new AgentError(
                    `Agent ${context.provider} does not support query ${message.query}`,
                    'NOT_SUPPORTED',
                  ),
              ),
              // success
              this.handleResponse$(message.id, (result) => ({
                kind: 'query-rs' as const,
                requestId: message.id,
                result,
              })),
            );

          case 'get-capabilities': {
            const getCapabilities$ = this.agent.getCapabilities$;
            const capabilities$: Observable<DeviceCapabilities> =
              getCapabilities$
                ? getCapabilities$(context, message).pipe(
                    // completing without emitting means not supported
                    throwIfEmpty(
                      () =>
                        new AgentError(
                          `Agent ${context.provider} does not report capabilities of device ${message.device.foreignRef}`,
                          'NOT_SUPPORTED',
                        ),
                    ),
                  )
                : throwError(
                    () =>
                      new AgentError(
                        `Agent ${context.provider} does not support device capabilities`,
                        'NOT_SUPPORTED',
                      ),
                  );
            return capabilities$.pipe(
              this.handleResponse$(message.id, (capabilities) => ({
                kind: 'get-capabilities-rs' as const,
                requestId: message.id,
                commands: capabilities.commands,
                queries: capabilities.queries,
                events: capabilities.events,
                stateProps: capabilities.stateProps,
              })),
            );
          }

          case 'push-file':
            if (!this.agent.pushFile) {
              return throwError(
                () =>
                  new AgentError(
                    `Agent ${context.provider} does not support file pushing`,
                    'NOT_SUPPORTED',
                  ),
              );
            }
            return this.agent.pushFile(context, message).pipe(
              // success - no return value
              mergeMap(() => EMPTY),
              this.handleResponse$(message.id),
            );

          case 'get-available-devices':
            // get available devices
            return this.agent.getDevicesAndRelations$(context).pipe(
              this.handleResponse$(message.id, (result) => ({
                ...result,
                kind: 'get-available-devices-rs' as const,
                requestId: message.id,
              })),
            );

          case 'validate-change':
            let validateOb$: Observable<
              AccessValidateChangeRs['issues'] | AgentProgressMessage
            > = throwError(
              () =>
                new AgentError(
                  `Agent ${context.provider} does not support access change validation`,
                  'NOT_SUPPORTED',
                ),
            );
            if (this.agent.validateAccessChange$) {
              const v$ = this.agent.validateAccessChange$;
              // validate access change
              validateOb$ = changeValidator$(context, message).pipe(
                mergeMap(([issues, cache]) => {
                  objectCache = cache;
                  const validationContext = this.createAccessChangeContext(
                    context,
                    message.refMap,
                    objectCache,
                  );
                  return issues.length > 0
                    ? of(issues)
                    : v$(validationContext, message);
                }),
              );
            }

            return validateOb$.pipe(
              this.handleResponse$(message.id, (result) => ({
                kind: 'validate-change-rs' as const,
                requestId: message.id,
                issues: result,
              })),
            );

          case 'apply-change':
            // apply access change
            const applyContext = this.createAccessChangeContext(
              context,
              message.refMap,
              objectCache,
            );
            const applyOb$ = !this.agent.applyAccessChange$
              ? throwError(
                  () =>
                    new AgentError(
                      `Agent ${context.provider} does not support access change apply`,
                      'NOT_SUPPORTED',
                    ),
                )
              : this.agent.applyAccessChange$(applyContext, message);
            return applyOb$.pipe(
              this.handleResponse$(message.id, (result) => ({
                kind: 'apply-change-rs' as const,
                requestId: message.id,
                refs: result,
              })),
            );

          case 'describe-object': {
            if (!this.agent.describeObject$) {
              return throwError(
                () =>
                  new AgentError(
                    `Agent ${context.provider} does not support object description`,
                    'NOT_SUPPORTED',
                  ),
              ).pipe(this.handleResponse$(message.id));
            }

            return this.agent
              .describeObject$(
                context,
                message.objectKind,
                message.objectAssignedRef,
              )
              .pipe(
                map((data) => {
                  return data !== null
                    ? {
                        objectKind: message.objectKind,
                        objectAssignedRef: message.objectAssignedRef,
                        data,
                      }
                    : null;
                }),
                this.handleResponse$(message.id, (object) => ({
                  kind: 'describe-object-rs' as const,
                  requestId: message.id,
                  object: object as DescribeObjectRs['object'],
                })),
              );
          }

          default:
            return EMPTY;
        }
      }),
    );
  };

  private process$ = () => {
    const registration$ = this.options.transport.connected$.pipe(
      switchMap((connected) =>
        connected
          ? this.protocol
              .getReply$(registerPayload(this.options))
              .pipe(retry({ delay: 3000 }))
          : EMPTY,
      ),
    );

    const fakeStop$ = this.options.transport.connected$.pipe(
      pairwise(),
      filter(([, connected]) => !connected),
      map(() => ({
        kind: 'stop' as const,
        id: 'fake-stop',
      })),
    );

    const startStop$ = merge(this.options.transport.messages$, fakeStop$).pipe(
      filter((message) => message.kind === 'start' || message.kind === 'stop'),
      switchMap((message) =>
        message.kind === 'start'
          ? this.agent
              .getDevicesAndRelations$({
                provider: message.provider,
                config: message.config,
              })
              .pipe(
                retry({ delay: 3000 }),
                map((deviceCatalog) => ({
                  provider: message.provider,
                  config: message.config,
                  lastEventForeignRef: message.lastEventForeignRef,
                  lastEventTimestamp:
                    message.lastEventTimestamp === null
                      ? null
                      : Math.min(Date.now(), message.lastEventTimestamp),
                  deviceCatalog,
                  startRequestId: message.id,
                })),
                mergeMap((context) => this.runProvider$(context)),
              )
          : of(message).pipe(
              filter((msg) => msg.id !== 'fake-stop'), // ignore fake stop signals for protocol communication
              tap(() =>
                this.protocol.send({
                  kind: 'stop-rs' as const,
                  requestId: message.id,
                }),
              ),
            ),
      ),
    );

    const validateConfig$ = this.options.transport.messages$.pipe(
      filter((message) => message.kind === 'validate-config'),
      mergeMap((message) => {
        const provider = message.provider;
        const config = message.config;
        return this.agent
          .getConfigIssues$({
            provider,
            config,
          })
          .pipe(
            this.handleResponse$(message.id, (result) => ({
              kind: 'validate-config-rs' as const,
              requestId: message.id,
              issues: result,
            })),
          );
      }),
    );

    return merge(registration$, startStop$, validateConfig$);
  };

  constructor(
    private readonly agent: Agent,
    private readonly options: AgentOptions,
  ) {
    this.protocol = new AgentProtocol<'agent'>(this.options.transport, {
      id: this.options.agentId,
      replyTimeout: this.options.replyTimeout,
    });
  }

  start() {
    this.sub = this.process$().subscribe();
  }

  stop() {
    this.sub?.unsubscribe();
    this.sub = null;
    this.options.transport.close();
  }
}
