import {
  CapabilityClaimFilter,
  FromAgent,
  IntegrationInstanceSpecs,
  Message,
} from "@awarevue/api-types";

/* ---------------------------------------------------------------- */
/* Pure checks of the capability model (agent protocol README):      */
/* claims, endpoint and device health, invalidations, namespace.     */
/* Each returns what is wrong as readable strings.                    */
/* ---------------------------------------------------------------- */

/** The fields of a discovered device the checks need */
export type DeviceRef = {
  type: string;
  provider: string;
  foreignRef: string;
  providerMetadata: Record<string, unknown>;
};

export const ITEM_KINDS = [
  "commands",
  "queries",
  "events",
  "stateProps",
] as const;

export type ItemKind = (typeof ITEM_KINDS)[number];

export type ItemSets = Record<ItemKind, Set<string>>;

/** Items served for a device, by kind; omitted kinds are not checked */
export type ServedItems = Partial<Record<ItemKind, Iterable<string>>>;

// How many examples an issue lists
const EXAMPLES = 3;

/** Groups offending refs under a description, then reports each group once */
const groupIssues = () => {
  const groups = new Map<string, string[]>();
  return {
    add: (description: string, ref: string) =>
      groups.set(description, [...(groups.get(description) ?? []), ref]),
    issues: (): string[] =>
      [...groups].map(([description, refs]) => {
        const unique = [...new Set(refs)];
        const more = unique.length > EXAMPLES ? ", …" : "";
        return `${refs.length} × ${description}: ${unique.slice(0, EXAMPLES).join(", ")}${more}`;
      }),
  };
};

/**
 * Whether a claim filter selects the device. An omitted field does not
 * restrict; `facets` are providerMetadata keys that must all be present.
 */
export const matchesFilter = (
  filter: CapabilityClaimFilter,
  device: DeviceRef,
): boolean =>
  (filter.deviceTypes === undefined ||
    filter.deviceTypes.some((type) => type === device.type)) &&
  (filter.provider === undefined || filter.provider === device.provider) &&
  (filter.facets ?? []).every((facet) =>
    Object.prototype.hasOwnProperty.call(device.providerMetadata, facet),
  );

/** Everything any endpoint of the instance claims for the device */
export const claimedItems = (
  instance: IntegrationInstanceSpecs,
  device: DeviceRef,
): ItemSets => {
  const claimed: ItemSets = {
    commands: new Set(),
    queries: new Set(),
    events: new Set(),
    stateProps: new Set(),
  };
  for (const endpoint of instance.endpoints) {
    for (const claim of endpoint.claims) {
      if (!matchesFilter(claim.filter, device)) continue;
      for (const kind of ITEM_KINDS) {
        for (const item of claim[kind] ?? []) claimed[kind].add(item);
      }
    }
  }
  return claimed;
};

/**
 * Served items of a device that no endpoint claims for it, as
 * "<kind> '<item>'" strings
 */
export const uncoveredItems = (
  instance: IntegrationInstanceSpecs,
  device: DeviceRef,
  served: ServedItems,
): string[] => {
  const claimed = claimedItems(instance, device);
  return ITEM_KINDS.flatMap((kind) =>
    [...new Set(served[kind] ?? [])]
      .filter((item) => !claimed[kind].has(item))
      .map((item) => `${kind} '${item}'`),
  );
};

/** The `kind` of a device event payload, if it has one */
export const eventKindOf = (event: unknown): string | undefined =>
  typeof event === "object" &&
  event !== null &&
  "kind" in event &&
  typeof event.kind === "string"
    ? event.kind
    : undefined;

/** Events and state props the agent sent, per device foreignRef */
export const sentItemsByDevice = (
  messages: Message<FromAgent>[],
): Map<string, { events: Set<string>; stateProps: Set<string> }> => {
  const byDevice = new Map<
    string,
    { events: Set<string>; stateProps: Set<string> }
  >();
  const entry = (foreignRef: string) => {
    const existing = byDevice.get(foreignRef);
    if (existing) return existing;
    const created = {
      events: new Set<string>(),
      stateProps: new Set<string>(),
    };
    byDevice.set(foreignRef, created);
    return created;
  };
  for (const msg of messages) {
    if (msg.kind === "event") {
      const kind = eventKindOf(msg.event);
      if (kind !== undefined) entry(msg.foreignRef).events.add(kind);
    } else if (msg.kind === "state") {
      const props = entry(msg.foreignRef).stateProps;
      for (const prop of Object.keys(msg.mergeProps)) props.add(prop);
      for (const prop of msg.removeProps) props.add(prop);
    }
  }
  return byDevice;
};

/**
 * `endpoint-health` must name an endpoint declared in the instance, or a
 * discovered device of the agent's namespace
 */
export const healthReferenceIssues = (
  messages: Message<FromAgent>[],
  instance: IntegrationInstanceSpecs,
  namespace: string,
  devices: DeviceRef[],
): string[] => {
  const declared = new Set(instance.endpoints.map((e) => e.id));
  const discovered = new Set(devices.map((d) => d.foreignRef));
  const issues = groupIssues();
  for (const msg of messages) {
    if (msg.kind !== "endpoint-health") continue;
    if ("endpointId" in msg) {
      if (!declared.has(msg.endpointId)) {
        issues.add(
          "endpoint-health for an endpoint not declared in instance.endpoints",
          msg.endpointId,
        );
      }
    } else if (msg.provider !== namespace) {
      issues.add(
        `device endpoint-health with provider other than '${namespace}'`,
        `${msg.provider}/${msg.foreignRef}`,
      );
    } else if (!discovered.has(msg.foreignRef)) {
      issues.add(
        "device endpoint-health for a device not discovered",
        msg.foreignRef,
      );
    }
  }
  return issues.issues();
};

/**
 * `invalidate-capabilities` must name a discovered device of the agent's
 * namespace
 */
export const invalidationIssues = (
  messages: Message<FromAgent>[],
  namespace: string,
  devices: DeviceRef[],
): string[] => {
  const discovered = new Set(devices.map((d) => d.foreignRef));
  const issues = groupIssues();
  for (const msg of messages) {
    if (msg.kind !== "invalidate-capabilities") continue;
    if (msg.provider !== namespace) {
      issues.add(
        `invalidate-capabilities with provider other than '${namespace}'`,
        `${msg.provider}/${msg.foreignRef}`,
      );
    } else if (!discovered.has(msg.foreignRef)) {
      issues.add(
        "invalidate-capabilities for a device not discovered",
        msg.foreignRef,
      );
    }
  }
  return issues.issues();
};

/** Declared endpoints and discovered devices without any health report */
export const unreportedHealth = (
  messages: Message<FromAgent>[],
  instance: IntegrationInstanceSpecs,
  devices: DeviceRef[],
): { endpoints: string[]; devices: string[] } => {
  const endpoints = new Set<string>();
  const reportedDevices = new Set<string>();
  for (const msg of messages) {
    if (msg.kind !== "endpoint-health") continue;
    if ("endpointId" in msg) endpoints.add(msg.endpointId);
    else reportedDevices.add(msg.foreignRef);
  }
  return {
    endpoints: instance.endpoints
      .map((e) => e.id)
      .filter((id) => !endpoints.has(id)),
    devices: devices
      .map((d) => d.foreignRef)
      .filter((ref) => !reportedDevices.has(ref)),
  };
};

/**
 * Every `provider` the agent sends must be its namespace: in messages that
 * carry one, in discovered devices and relations, and as the key of its
 * access control capabilities
 */
export const namespaceIssues = (
  messages: Message<FromAgent>[],
  namespace: string,
): string[] => {
  const issues = groupIssues();
  const check = (what: string, provider: string, ref: string) => {
    if (provider !== namespace) {
      issues.add(`${what} with provider '${provider}'`, ref);
    }
  };
  for (const msg of messages) {
    switch (msg.kind) {
      case "state":
      case "event":
      case "trackable-update":
      case "invalidate-capabilities":
        check(msg.kind, msg.provider, msg.foreignRef);
        break;
      case "endpoint-health":
        if ("provider" in msg) {
          check("device endpoint-health", msg.provider, msg.foreignRef);
        }
        break;
      case "unregister":
        check("unregister", msg.provider, msg.id);
        break;
      case "get-available-devices-rs":
        for (const device of msg.devices) {
          check("discovered device", device.provider, device.foreignRef);
        }
        for (const relation of msg.relations) {
          check(
            "discovered relation",
            relation.provider,
            `${relation.leftId} -${relation.kind}- ${relation.rightId}`,
          );
        }
        break;
      case "register":
        for (const key of Object.keys(msg.accessControlProviders ?? {})) {
          check("accessControlProviders entry", key, key);
        }
        break;
    }
  }
  return issues
    .issues()
    .map((issue) => `${issue} (expected provider '${namespace}')`);
};
