import {
  ValidateProviderConfigRs,
  DeviceDiscoveryDto,
  RunCommandRq,
  AccessValidateChangeRq,
  AccessChangeIssue,
  AccessApplyChange,
  AccessRefMap,
  AccessObjectKind,
  ObjectKinds,
  QueryRq,
  PushFile,
  ExternalObjectProps,
  GetCapabilitiesRq,
  DeviceCapabilities,
} from '@awarevue/api-types';
import { Observable } from 'rxjs';
import { AgentActivity } from './agent-app';
import { AgentProgressMessage } from './agent-error';

export type Context = {
  provider: string;
  config: Record<string, unknown>;
};

export type RunContext = Context & {
  deviceCatalog: DeviceDiscoveryDto;
  lastEventForeignRef: string | null;
  lastEventTimestamp: number | null;
};

export type RunCommandContext = Context & {
  deviceCatalog: DeviceDiscoveryDto;
};

export type AccessChangeContext = Context & {
  deviceCatalog: DeviceDiscoveryDto;
  objectsById: <K extends AccessObjectKind>(
    objectKind: K,
    objectId: string,
  ) => ObjectKinds[K][];
  objectByForeignRef: <K extends AccessObjectKind>(
    objectKind: K,
    foreignRef: string,
  ) => ObjectKinds[K] | null;
};

export interface Agent {
  getConfigIssues$: (
    context: Context,
  ) => Observable<ValidateProviderConfigRs['issues']>;
  getDevicesAndRelations$: (context: Context) => Observable<DeviceDiscoveryDto>;
  /**
   * Runs the provider after it starts: emits device state, events and
   * trackable updates, and (agents that register an `instance`) endpoint
   * and device health and capability invalidations.
   */
  run$: (context: RunContext) => Observable<AgentActivity>;
  runCommand$: (
    context: RunCommandContext,
    command: RunCommandRq,
  ) => Observable<unknown | AgentProgressMessage>;
  getResult$?: (context: Context, query: QueryRq) => Observable<unknown>;
  /**
   * What a device supports, asked by the platform after an
   * `invalidate-capabilities`. Answered while the provider runs. When not
   * implemented, or when it completes without emitting, the agent replies
   * `error-rs` with code `NOT_SUPPORTED`.
   */
  getCapabilities$?: (
    context: RunCommandContext,
    request: GetCapabilitiesRq,
  ) => Observable<DeviceCapabilities>;
  validateAccessChange$?: (
    context: AccessChangeContext,
    change: AccessValidateChangeRq,
  ) => Observable<AccessChangeIssue[] | AgentProgressMessage>;
  applyAccessChange$?: (
    context: AccessChangeContext,
    change: AccessApplyChange,
  ) => Observable<AccessRefMap | AgentProgressMessage>;
  find$?: <K extends AccessObjectKind>(
    context: Context,
    objectKind: K,
    objectIds: string[],
  ) => Observable<Record<string, Record<string, unknown>>>;
  describeObject$?: <K extends AccessObjectKind>(
    context: Context,
    objectKind: K,
    objectRef: string,
  ) => Observable<
    K extends keyof ExternalObjectProps ? ExternalObjectProps[K] : null
  >;
  pushFile?: (context: Context, req: PushFile) => Observable<boolean>;
}
