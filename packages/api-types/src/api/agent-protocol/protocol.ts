import { sDeviceDiscoveryDto } from '../../objects/device/device-import';
import {
  sDeviceType,
  sForeignDeviceInfo,
} from '../../objects/device/any-device';
import { z } from 'zod';
import { sAssignedCredential } from '../rest';
import { sAgentDeviceInfo } from '../../primitives';
import {
  sProviderSpecs,
  sAccessControlCapabilityReport,
  sAccessObjectKind,
} from '../../objects/agent-metadata';
import {
  sAccessRuleGroupPermissionDto,
  sAccessRulePermissionDto,
  sFlagType,
  sScheduleDetailsRequest,
} from '../../objects';
import { sTrackableUpdatePayload } from '../ws/trackables';

// PROTOCOL ENVELOPE

export const sMessageHeader = z.object({
  version: z.number().describe('Protocol version'),
  id: z.string().nonempty('ID is required').describe('Unique message ID'),
  from: z
    .string()
    .nonempty('Agent name required')
    .describe("Sender ID (Agent ID or 'server')"),
  on: z.number().describe('Timestamp in milliseconds since epoch'),
});

export const sMessageWithPayload = <T extends z.ZodRawShape>(
  sPayload: z.ZodObject<T>,
) => sMessageHeader.and(sPayload).describe('Message with payload');

export const sResponsePayload = <
  TKind extends string | number | boolean | bigint | null | undefined,
  T extends z.ZodRawShape,
>(
  kind: z.ZodLiteral<TKind>,
  sPayload: z.ZodObject<T>,
) =>
  // success branch
  z.object({ requestId: z.string().nonempty(), kind }).merge(sPayload);

export const sAgentErrorCode = z.enum(['NOT_SUPPORTED', 'TIMEOUT']);

export type AgentErrorCode = z.infer<typeof sAgentErrorCode>;

export const sErrorPayload = sResponsePayload(
  z.literal('error-rs'),
  z.object({
    error: z.string().nonempty().describe('Error message if request failed'),
    code: sAgentErrorCode.optional().describe('Optional error code'),
  }),
);

// INTEGRATION INSTANCE, ENDPOINTS AND CAPABILITY CLAIMS

export const sCapabilityClaimFilter = z
  .object({
    deviceTypes: z
      .array(sDeviceType)
      .optional()
      .describe('Device types the claim applies to; omitted = any type'),
    provider: z
      .string()
      .nonempty()
      .optional()
      .describe('Device namespace the claim applies to; omitted = any'),
    facets: z
      .array(z.string().nonempty())
      .optional()
      .describe(
        'providerMetadata keys that must all be present on the device; omitted = no requirement',
      ),
  })
  .describe('Selects the devices a capability claim applies to');

export const sCapabilityClaim = z
  .object({
    filter: sCapabilityClaimFilter,
    commands: z
      .array(z.string().nonempty())
      .optional()
      .describe('Commands claimed for matching devices; omitted = none'),
    queries: z
      .array(z.string().nonempty())
      .optional()
      .describe('Queries claimed for matching devices; omitted = none'),
    events: z
      .array(z.string().nonempty())
      .optional()
      .describe('Events claimed for matching devices; omitted = none'),
    stateProps: z
      .array(z.string().nonempty())
      .optional()
      .describe(
        'State properties claimed for matching devices; omitted = none',
      ),
  })
  .describe(
    'Capabilities an endpoint provides for the devices matched by its filter. There is no "all" wildcard: omitted lists mean none',
  );

export const sAgentEndpoint = z
  .object({
    id: z
      .string()
      .nonempty()
      .describe('Endpoint ID, unique within the instance'),
    dependsOn: z
      .array(z.string().nonempty())
      .describe(
        'IDs of declared endpoints this endpoint depends on. Empty = depends only on the agent connection, which the platform adds implicitly and agents never declare',
      ),
    claims: z
      .array(sCapabilityClaim)
      .describe('Capabilities that depend on this endpoint being healthy'),
  })
  .describe(
    'A reachable dependency of the integration (e.g. a controller or server) and the capabilities that rely on it',
  );

const endpointGraphIssues = (
  endpoints: { id: string; dependsOn: string[] }[],
): { path: (string | number)[]; message: string }[] => {
  const issues: { path: (string | number)[]; message: string }[] = [];
  const firstIndexById = new Map<string, number>();
  endpoints.forEach((endpoint, i) => {
    if (firstIndexById.has(endpoint.id)) {
      issues.push({
        path: ['endpoints', i, 'id'],
        message: `Duplicate endpoint ID '${endpoint.id}'`,
      });
    } else {
      firstIndexById.set(endpoint.id, i);
    }
  });
  endpoints.forEach((endpoint, i) => {
    endpoint.dependsOn.forEach((dep, j) => {
      if (!firstIndexById.has(dep)) {
        issues.push({
          path: ['endpoints', i, 'dependsOn', j],
          message: `Endpoint '${endpoint.id}' depends on undeclared endpoint '${dep}'`,
        });
      }
    });
  });
  // cycle detection (depth-first), over declared references only
  const state = new Map<string, 'visiting' | 'done'>();
  const visit = (id: string, trail: string[]): void => {
    const current = state.get(id);
    if (current === 'done') return;
    if (current === 'visiting') {
      const cycle = [...trail.slice(trail.indexOf(id)), id];
      issues.push({
        path: ['endpoints', firstIndexById.get(id) ?? 0, 'dependsOn'],
        message: `Endpoint dependency cycle: ${cycle.join(' -> ')}`,
      });
      return;
    }
    state.set(id, 'visiting');
    const index = firstIndexById.get(id);
    const deps = index === undefined ? [] : endpoints[index].dependsOn;
    for (const dep of deps) {
      if (firstIndexById.has(dep)) visit(dep, [...trail, id]);
    }
    state.set(id, 'done');
  };
  for (const id of firstIndexById.keys()) visit(id, []);
  return issues;
};

export const sIntegrationInstanceSpecs = sProviderSpecs
  .extend({
    kind: z
      .string()
      .nonempty()
      .describe('Integration technology (e.g. "paxton")'),
    endpoints: z
      .array(sAgentEndpoint)
      .describe(
        'Endpoint dependency graph. Must be a DAG: unique IDs, `dependsOn` references declared endpoints only, no cycles',
      ),
  })
  .superRefine((instance, ctx) => {
    for (const issue of endpointGraphIssues(instance.endpoints)) {
      ctx.addIssue({ code: 'custom', ...issue });
    }
  })
  .describe(
    'The integration instance an agent serves, with its endpoint dependency graph and capability claims',
  );

// REGISTER

export const sRegisterRq = z.object({
  kind: z.literal('register'),
  providers: z
    .record(z.string(), sProviderSpecs)
    .describe(
      'Map of providers and their specs, ones that the agent can handle. `{}` when `instance` is present',
    ),
  instance: sIntegrationInstanceSpecs
    .optional()
    .describe(
      'The integration instance this agent serves. When present, `providers` is `{}` and the agent ID (`from`) is the device namespace: the `provider` value in all other messages for this agent',
    ),
  accessControlProviders: z
    .record(z.string(), sAccessControlCapabilityReport)
    .optional()
    .describe(
      'Access control capabilities by provider; keyed by the agent ID when `instance` is present',
    ),
  testerCliTags: z.array(z.string().nonempty()).optional(),
});

export const sRegisterRs = sResponsePayload(
  z.literal('register-rs'),
  z.object({}),
);

// UNREGISTER

export const sUnregister = z
  .object({
    kind: z.literal('unregister'),
    provider: z.string().nonempty(),
  })
  .describe('Request to unregister a provider');

// VALIDATE PROVIDER CONFIG

export const sValidateProviderConfigRq = z.object({
  kind: z.literal('validate-config'),
  provider: z.string().nonempty(),
  config: z.record(z.string(), z.unknown()),
});

export const sConfigurationIssue = z
  .object({
    paths: z.array(z.string()),
    message: z.string(),
  })
  .describe('A configuration issue that can be reported by agents');

export const sValidateProviderConfigRs = sResponsePayload(
  z.literal('validate-config-rs'),
  z.object({
    issues: z.array(sConfigurationIssue),
  }),
).describe('Validation result for provider configuration');

// START SERVICE

export const sStartServiceRq = z
  .object({
    kind: z.literal('start'),
    provider: z.string().nonempty(),
    config: z.record(z.string(), z.unknown()),
    lastEventForeignRef: z
      .string()
      .nullable()
      .describe(
        'Last event foreign reference that the agent should start from',
      ),
    lastEventTimestamp: z
      .number()
      .nullable()
      .describe('Last event timestamp that the agent should start from'),
  })
  .describe('Request to start a service for a provider');

export const sStartServiceRs = sResponsePayload(
  z.literal('start-rs'),
  z.object({}),
).describe('Response for starting a service for a provider');

// STOP SERVICE

export const sStopServiceRq = z
  .object({
    kind: z.literal('stop'),
    provider: z.string().nonempty(),
  })
  .describe('Request to stop a service for a provider');

export const sStopServiceRs = sResponsePayload(
  z.literal('stop-rs'),
  z.object({}),
).describe('Response for starting a service for a provider');

// RUN COMMAND

export const sRunCommandRq = z
  .object({
    kind: z.literal('command'),
    device: sAgentDeviceInfo,
    command: z.string().nonempty(),
    batchId: z
      .string()
      .optional()
      .describe('Batch ID for the command of the command was part of a macro'),
    params: z.record(z.string(), z.unknown()).optional(),
  })
  .describe('Request to run a device command');

export const sRunCommandRs = sResponsePayload(
  z.literal('command-rs'),
  z.object({}),
).describe('Response for running a device command');

// QUERIES

export const sQueryRq = z.object({
  kind: z.literal('query'),
  query: z.string().nonempty(),
  device: sAgentDeviceInfo,
  args: z.unknown().describe('Query arguments, depends on the query type'),
});

export const sQueryRs = sResponsePayload(
  z.literal('query-rs'),
  z.object({
    result: z.unknown().describe('Query result, depends on the query type'),
  }),
).describe('Response for a query');

// ENDPOINT HEALTH

export const sEndpointHealth = z
  .union([
    z.object({
      kind: z.literal('endpoint-health'),
      endpointId: z
        .string()
        .nonempty()
        .describe(
          'ID of an endpoint declared in `register.instance.endpoints`',
        ),
      healthy: z
        .boolean()
        .describe('Whether the endpoint is reachable/working'),
    }),
    z.object({
      kind: z.literal('endpoint-health'),
      provider: z.string().nonempty().describe('Device namespace'),
      foreignRef: z.string().nonempty().describe('Device foreign reference'),
      healthy: z
        .boolean()
        .describe(
          "Whether the device's own link is up (e.g. controller online)",
        ),
    }),
  ])
  .describe(
    'Report of a health change of a declared endpoint or of a device (a device is the last endpoint in the chain). Fire-and-forget, no response',
  );

// DEVICE CAPABILITIES

export const sInvalidateCapabilities = z
  .object({
    kind: z.literal('invalidate-capabilities'),
    provider: z.string().nonempty(),
    foreignRef: z.string().nonempty(),
  })
  .describe(
    "Notice that a device's capabilities changed and should be fetched again with `get-capabilities` (fire-and-forget, no response)",
  );

export const sGetCapabilitiesRq = z
  .object({
    kind: z.literal('get-capabilities'),
    device: sForeignDeviceInfo.pick({
      provider: true,
      foreignRef: true,
      providerMetadata: true,
    }),
  })
  .describe('Request for the capabilities a device supports');

export const sDeviceCapabilities = z
  .object({
    commands: z.array(z.string().nonempty()),
    queries: z.array(z.string().nonempty()),
    events: z.array(z.string().nonempty()),
    stateProps: z.array(z.string().nonempty()),
  })
  .describe('What a device supports');

export const sGetCapabilitiesRs = sResponsePayload(
  z.literal('get-capabilities-rs'),
  sDeviceCapabilities,
).describe('Response with the capabilities a device supports');

// PROGRESS UPDATE

export const sProgressUpdate = z
  .object({
    kind: z.literal('progress'),
    requestId: z.string().nonempty(),
    message: z
      .string()
      .describe(
        'Progress message, can be used to inform about the progress of long-running requests and reset timeouts',
      ),
  })
  .describe('Progress message for a long-running request');

// FILE PUSH INSTRUCTIONS

export const sPushFile = z
  .object({
    kind: z.literal('push-file'),
    query: z.string().nonempty(),
    device: sAgentDeviceInfo,
    args: z
      .record(z.string(), z.unknown())
      .describe('Query arguments, depends on the query type'),
    url: z.string().nonempty().describe('URL to pull the file from'),
  })
  .describe('Instruction to push a file from an agent to file relay');

export const sPushTrackableUpdate = sTrackableUpdatePayload
  .extend({
    kind: z.literal('trackable-update'),
    provider: z.string().nonempty().describe('Provider that sent the update'),
    foreignRef: z
      .string()
      .nonempty()
      .describe('Foreign reference of the trackable in the source provider'),
  })
  .describe('Instruction to push a trackable update from an agent to server');

// PUSH DEVICE STATE UPDATE

export const sPushStateUpdateRq = z
  .object({
    kind: z.literal('state'),
    foreignRef: z.string().nonempty(),
    provider: z.string().nonempty(),
    mergeProps: z.record(z.string(), z.unknown()),
    removeProps: z.array(z.string().nonempty()),
  })
  .describe('Request to push a device state update');

export const sPushStateUpdateRs = sResponsePayload(
  z.literal('state-rs'),
  z.object({}),
).describe('Response for pushing a device state update');

// PUSH DEVICE EVENT

export const sPushEventRq = z
  .object({
    kind: z.literal('event'),
    foreignRef: z.string().nonempty(),
    provider: z.string().nonempty(),
    eventTimestamp: z
      .number()
      .describe(
        'Event timestamp in milliseconds since epoch, as reported by origin',
      ),
    eventForeignRef: z.string().nonempty(),
    event: z.unknown().describe('Event data'),
  })
  .describe('Request to push a device event');

export const sPushEventRs = sResponsePayload(
  z.literal('event-rs'),
  z.object({}),
).describe('Response for pushing a device event');

// REQUEST AVAILABLE DEVICES (DISCOVERY)

export const sGetAvailableDevicesRq = z
  .object({
    kind: z.literal('get-available-devices'),
    provider: z.string().nonempty(),
  })
  .describe('Request to get available devices from a provider via an agent');

export const sGetAvailableDevicesRs = sResponsePayload(
  z.literal('get-available-devices-rs'),
  sDeviceDiscoveryDto,
).describe(
  'Response for getting available devices from a provider via an agent',
);

// ACCESS SYNC SECTION

export const sExternalPersonProps = z.object({
  firstName: z.string().nonempty(),
  lastName: z.string().nonempty(),
  validFrom: z.string().nullable(),
  validTo: z.string().nullable(),
  accessSuspended: z.boolean(),
  credentials: z
    .array(sAssignedCredential.omit({ note: true }))
    .describe('IDs of credentials assigned to the person'),
});

export const sExternalScheduleProps = z.object({
  displayName: z.string().nonempty(),
  include: sScheduleDetailsRequest,
  flag: sFlagType.nullable().optional(),
});

export const sExternalAccessRuleProps = z.object({
  displayName: z.string().nonempty(),
  appliedTo: z.array(z.string().nonempty()),
  permissions: z.array(sAccessRulePermissionDto),
  groupPermissions: z.array(sAccessRuleGroupPermissionDto),
});

export const sExternalZoneProps = z.object({
  displayName: z.string().nonempty(),
  devices: z.array(z.string().nonempty()),
});

export const sExternalObjectProps = z.object({
  person: sExternalPersonProps,
  schedule: sExternalScheduleProps,
  accessRule: sExternalAccessRuleProps,
  zone: sExternalZoneProps,
});

// ————————————————————————————————————————————————————
// Merge (insert vs update) variants, all listed explicitly
// ————————————————————————————————————————————————————
export const sObjectMerge = z
  .union([
    // accessRule update
    z.object({
      kind: z.literal('merge'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('accessRule'),
      original: sExternalAccessRuleProps,
      props: sExternalAccessRuleProps.partial(),
    }),

    // schedule update
    z.object({
      kind: z.literal('merge'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('schedule'),
      original: sExternalScheduleProps,
      props: sExternalScheduleProps.partial(),
    }),

    // person update
    z.object({
      kind: z.literal('merge'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('person'),
      original: sExternalPersonProps,
      props: sExternalPersonProps.partial(),
    }),

    // zone update
    z.object({
      kind: z.literal('merge'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('zone'),
      original: sExternalZoneProps,
      props: sExternalZoneProps.partial(),
    }),
  ])
  .describe('Object merge request');

// ————————————————————————————————————————————————————
// Delete variants, also fully expanded
// ————————————————————————————————————————————————————
export const sObjectDelete = z
  .union([
    z.object({
      kind: z.literal('delete'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('accessRule'),
      original: sExternalAccessRuleProps,
    }),
    z.object({
      kind: z.literal('delete'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('schedule'),
      original: sExternalScheduleProps,
    }),
    z.object({
      kind: z.literal('delete'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('person'),
      original: sExternalPersonProps,
    }),
    z.object({
      kind: z.literal('delete'),
      objectId: z.string().nonempty().describe('Object ID as in backend'),
      objectKind: z.literal('zone'),
      original: sExternalZoneProps,
    }),
  ])
  .describe('Object delete request');

export const sAccessMutation = z
  .union([sObjectMerge, sObjectDelete])
  .describe('Access object change description');

export const sDeviceMap = z
  .record(z.string(), z.record(z.string(), z.unknown()))
  .describe('Map of devices (readers) and their stashed provider metadata');

const sRefMapValue = z.record(z.string(), z.array(z.string().nonempty()));

export const sRefMap = z
  .object({
    accessRule: sRefMapValue,
    schedule: sRefMapValue,
    person: sRefMapValue,
    zone: sRefMapValue,
    device: sRefMapValue,
  })
  .partial()
  .describe('Map of foreign references to object IDs');

// A. VALIDATE ACCESS CHANGES

export const sValidateChangeRq = z
  .object({
    kind: z.literal('validate-change'),
    provider: z.string().nonempty(),
    devices: sDeviceMap,
    refMap: sRefMap,
    mutations: z.array(sAccessMutation),
  })
  .describe('Request to validate access changes');

export const sChangeIssueCode = z.enum([
  'BAD_REFERENCE',
  'NOT_FOUND',
  'NOT_UNIQUE',
  'INVALID',
  'NOT_SUPPORTED',
]);

export const sChangeIssue = z
  .object({
    objectId: z.string().optional().describe('Object ID as in backend'),
    objectKind: sAccessObjectKind.optional(),
    code: sChangeIssueCode
      .optional()
      .describe('Issue code that describes the issue to UI agent(s) or bots'),
    path: z
      .string()
      .optional()
      .describe(
        'Path - inside object referenced by ObjectID, points to a field or a related object',
      ),
    index: z
      .number()
      .optional()
      .describe('Index ofa value in field pointed at by path'),
    message: z
      .string()
      .optional()
      .describe(
        'Message that describes the issue to user or the details of what went wrong',
      ),
  })
  .describe('Access change issue description');

export const sValidateChangeRs = sResponsePayload(
  z.literal('validate-change-rs'),
  z.object({
    issues: z.array(sChangeIssue),
  }),
).describe('Response for validating access changes');

// B. APPLY ACCESS CHANGES

export const sApplyChange = z
  .object({
    kind: z.literal('apply-change'),
    provider: z.string().nonempty(),
    devices: sDeviceMap,
    refMap: sRefMap,
    mutations: z.array(sAccessMutation),
  })
  .describe('Request to apply access changes');

export const sApplyChangeRs = sResponsePayload(
  z.literal('apply-change-rs'),
  z.object({
    requestId: z.string().nonempty(),
    //error: z.string().optional().describe('Error message if request failed'),
    refs: sRefMap,
  }),
).describe('Response for applying access changes');

export const sApplyChangeProgress = z
  .object({
    kind: z.literal('apply-change-progress'),
    requestId: z.string().nonempty(),
    mutationIndex: z
      .number()
      .describe('Index of the finished mutation in the batch'),
    // total: z.number().describe('Progress of the access changes'),
    // completed: z.number().describe('Progress of the access changes'),
  })
  .describe('Progress of the access changes');

// C. ABORT CHANGES

export const sAbortChange = z
  .object({
    kind: z.literal('abort-change'),
    provider: z.string().nonempty(),
    policyVersion: z.number().describe('Version of the access changes'),
  })
  .describe('Request to abort access changes');

// DESCRIBE

export const sDescribeObjectRq = z
  .object({
    kind: z.literal('describe-object'),
    provider: z.string().nonempty(),
    objectAssignedRef: z
      .string()
      .nonempty()
      .describe('Object ID as in 3rd party backend'),
    objectKind: sAccessObjectKind,
  })
  .describe('Request to describe the capabilities of a provider via an agent');

export const sDescribeObjectRs = sResponsePayload(
  z.literal('describe-object-rs'),
  z.object({
    object: z
      .union([
        z.object({
          objectKind: z.literal('accessRule'),
          objectAssignedRef: z
            .string()
            .nonempty()
            .describe('Object ID as in 3rd party backend'),
          data: sExternalAccessRuleProps,
        }),
        z.object({
          objectKind: z.literal('schedule'),
          objectAssignedRef: z
            .string()
            .nonempty()
            .describe('Object ID as in 3rd party backend'),
          data: sExternalScheduleProps,
        }),
        z.object({
          objectKind: z.literal('person'),
          data: sExternalPersonProps,
          objectAssignedRef: z
            .string()
            .nonempty()
            .describe('Object ID as in 3rd party backend'),
        }),
        z.object({
          objectKind: z.literal('zone'),
          data: sExternalZoneProps,
          objectAssignedRef: z
            .string()
            .nonempty()
            .describe('Object ID as in 3rd party backend'),
        }),
      ])
      .nullable()
      .describe('Object data or null if the object was not found'),
  }),
);

// TYPESCRIPT INFERRED TYPES

export type MessageHeader = z.infer<typeof sMessageHeader>;
export type Message<TPayload> = MessageHeader & TPayload;
export type ErrorPayload = z.infer<typeof sErrorPayload>;
export type RegisterRq = z.infer<typeof sRegisterRq>;
export type RegisterRs = z.infer<typeof sRegisterRs>;
export type Unregister = z.infer<typeof sUnregister>;
export type ValidateProviderConfigRq = z.infer<
  typeof sValidateProviderConfigRq
>;
export type ValidateProviderConfigRs = z.infer<
  typeof sValidateProviderConfigRs
>;
export type StartServiceRq = z.infer<typeof sStartServiceRq>;
export type StartServiceRs = z.infer<typeof sStartServiceRs>;
export type StopServiceRq = z.infer<typeof sStopServiceRq>;
export type StopServiceRs = z.infer<typeof sStopServiceRs>;
export type RunCommandRq = z.infer<typeof sRunCommandRq>;
export type RunCommandRs = z.infer<typeof sRunCommandRs>;
export type QueryRq = z.infer<typeof sQueryRq>;
export type QueryRs = z.infer<typeof sQueryRs>;
export type ProgressUpdate = z.infer<typeof sProgressUpdate>;
export type PushFile = z.infer<typeof sPushFile>;
export type PushTrackableUpdate = z.infer<typeof sPushTrackableUpdate>;
export type PushStateUpdateRq = z.infer<typeof sPushStateUpdateRq>;
export type PushStateUpdateRs = z.infer<typeof sPushStateUpdateRs>;
export type PushEventRq = z.infer<typeof sPushEventRq>;
export type PushEventRs = z.infer<typeof sPushEventRs>;
export type GetAvailableDevicesRq = z.infer<typeof sGetAvailableDevicesRq>;
export type GetAvailableDevicesRs = z.infer<typeof sGetAvailableDevicesRs>;
export type ExternalPersonProps = z.infer<typeof sExternalPersonProps>;
export type ExternalScheduleProps = z.infer<typeof sExternalScheduleProps>;
export type ExternalAccessRuleProps = z.infer<typeof sExternalAccessRuleProps>;
export type ExternalZoneProps = z.infer<typeof sExternalZoneProps>;
export type ExternalObjectProps = z.infer<typeof sExternalObjectProps>;
export type AccessMutation = z.infer<typeof sAccessMutation>;
export type AccessValidateChangeRq = z.infer<typeof sValidateChangeRq>;
export type AccessValidateChangeRs = z.infer<typeof sValidateChangeRs>;
export type AccessChangeIssue = z.infer<typeof sChangeIssue>;
export type AccessApplyChange = z.infer<typeof sApplyChange>;
export type AccessApplyChangeRs = z.infer<typeof sApplyChangeRs>;
export type AccessApplyChangeProgress = z.infer<typeof sApplyChangeProgress>;
export type DescribeObjectRq = z.infer<typeof sDescribeObjectRq>;
export type DescribeObjectRs = z.infer<typeof sDescribeObjectRs>;
export type AccessAbortChange = z.infer<typeof sAbortChange>;

export type CapabilityClaimFilter = z.infer<typeof sCapabilityClaimFilter>;
export type CapabilityClaim = z.infer<typeof sCapabilityClaim>;
export type AgentEndpoint = z.infer<typeof sAgentEndpoint>;
export type IntegrationInstanceSpecs = z.infer<
  typeof sIntegrationInstanceSpecs
>;
export type EndpointHealth = z.infer<typeof sEndpointHealth>;
export type InvalidateCapabilities = z.infer<typeof sInvalidateCapabilities>;
export type GetCapabilitiesRq = z.infer<typeof sGetCapabilitiesRq>;
export type GetCapabilitiesRs = z.infer<typeof sGetCapabilitiesRs>;
export type DeviceCapabilities = z.infer<typeof sDeviceCapabilities>;

export type ConfigurationIssue = z.infer<typeof sConfigurationIssue>;

export type AccessRefMap = z.infer<typeof sRefMap>;

export type PayloadByKind = {
  register: RegisterRq;
  'register-rs': RegisterRs;
  unregister: Unregister;
  'validate-config': ValidateProviderConfigRq;
  'validate-config-rs': ValidateProviderConfigRs;
  start: StartServiceRq;
  'start-rs': StartServiceRs;
  stop: StopServiceRq;
  'stop-rs': StopServiceRs;
  command: RunCommandRq;
  'command-rs': RunCommandRs;
  query: QueryRq;
  'query-rs': QueryRs;
  progress: ProgressUpdate;
  'push-file': PushFile;
  state: PushStateUpdateRq;
  'state-rs': PushStateUpdateRs;
  event: PushEventRq;
  'event-rs': PushEventRs;
  'get-available-devices': GetAvailableDevicesRq;
  'get-available-devices-rs': GetAvailableDevicesRs;
  'validate-change': AccessValidateChangeRq;
  'validate-change-rs': AccessValidateChangeRs;
  'apply-change': AccessApplyChange;
  'apply-change-rs': AccessApplyChangeRs;
  'apply-change-progress': AccessApplyChangeProgress;
  'abort-change': AccessAbortChange;
  'describe-object': DescribeObjectRq;
  'describe-object-rs': DescribeObjectRs;
  'error-rs': ErrorPayload;
  'trackable-update': PushTrackableUpdate;
  'endpoint-health': EndpointHealth;
  'invalidate-capabilities': InvalidateCapabilities;
  'get-capabilities': GetCapabilitiesRq;
  'get-capabilities-rs': GetCapabilitiesRs;
};

export type FromAgent =
  | ErrorPayload
  | RegisterRq
  | Unregister
  | ValidateProviderConfigRs
  | StartServiceRs
  | StopServiceRs
  | RunCommandRs
  | QueryRs
  | PushStateUpdateRq
  | PushTrackableUpdate
  | PushEventRq
  | ProgressUpdate
  | GetAvailableDevicesRs
  | AccessValidateChangeRs
  | AccessApplyChangeRs
  | AccessApplyChangeProgress
  | DescribeObjectRs
  | EndpointHealth
  | InvalidateCapabilities
  | GetCapabilitiesRs;

export type FromServer =
  | ErrorPayload
  | RegisterRs
  | ValidateProviderConfigRq
  | StartServiceRq
  | StopServiceRq
  | RunCommandRq
  | QueryRq
  | PushFile
  | PushStateUpdateRs
  | PushEventRs
  | GetAvailableDevicesRq
  | AccessValidateChangeRq
  | AccessApplyChange
  | AccessAbortChange
  | DescribeObjectRq
  | GetCapabilitiesRq;

export type AnyPayload = FromAgent | FromServer;

const fromAgentSchemaByKind = {
  register: sRegisterRq,
  unregister: sUnregister,
  'validate-config-rs': sValidateProviderConfigRs,
  'start-rs': sStartServiceRs,
  'stop-rs': sStopServiceRs,
  'command-rs': sRunCommandRs,
  'query-rs': sQueryRs,
  progress: sProgressUpdate,
  state: sPushStateUpdateRq,
  'trackable-update': sPushTrackableUpdate,
  event: sPushEventRq,
  'get-available-devices-rs': sGetAvailableDevicesRs,
  'validate-change-rs': sValidateChangeRs,
  'apply-change-rs': sApplyChangeRs,
  'apply-change-progress': sApplyChangeProgress,
  'describe-object-rs': sDescribeObjectRs,
  'error-rs': sErrorPayload,
  'endpoint-health': sEndpointHealth,
  'invalidate-capabilities': sInvalidateCapabilities,
  'get-capabilities-rs': sGetCapabilitiesRs,
};

export const ReplyKindByRequestKind = {
  register: 'register-rs',
  'validate-config': 'validate-config-rs',
  start: 'start-rs',
  stop: 'stop-rs',
  command: 'command-rs',
  query: 'query-rs',
  state: 'state-rs',
  event: 'event-rs',
  'get-available-devices': 'get-available-devices-rs',
  'validate-change': 'validate-change-rs',
  'apply-change': 'apply-change-rs',
  'describe-object': 'describe-object-rs',
  'get-capabilities': 'get-capabilities-rs',
} satisfies Partial<
  Record<(FromServer | FromAgent)['kind'], (FromServer | FromAgent)['kind']>
>;

export const getAgentMessageIssues = (message: unknown): string[] => {
  const result = sMessageHeader.safeParse(message);
  if (!result.success) {
    return result.error.issues.map(
      (e) => `${e.path.map((p) => p.toString()).join('.')} - ${e.message}`,
    );
  }
  const { kind } = message as { kind: string };
  const schema =
    fromAgentSchemaByKind[kind as keyof typeof fromAgentSchemaByKind];
  if (!schema) {
    return [`Unknown message kind: ${kind}`];
  }
  const result2 = schema.safeParse(message);
  if (!result2.success) {
    return result2.error.issues.map(
      (e) => `${e.path.map((p) => p.toString()).join('.')} - ${e.message}`,
    );
  }
  return [];
};

export const isMessageFromAgent = (
  message: unknown,
): message is Message<FromAgent> => {
  if (typeof message !== 'object' || message === null) {
    return false;
  }

  const headerResult = sMessageHeader.safeParse(message);
  if (!headerResult.success) {
    return false;
  }

  const { kind } = message as { kind: string };
  const schema =
    fromAgentSchemaByKind[kind as keyof typeof fromAgentSchemaByKind];

  if (!schema) {
    return false;
  }

  const result = schema.safeParse(message);
  return result.success;
};
