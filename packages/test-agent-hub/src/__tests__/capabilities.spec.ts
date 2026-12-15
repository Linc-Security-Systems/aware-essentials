import {
  FromAgent,
  IntegrationInstanceSpecs,
  Message,
} from "@awarevue/api-types";
import {
  claimedItems,
  DeviceRef,
  healthReferenceIssues,
  invalidationIssues,
  matchesFilter,
  namespaceIssues,
  sentItemsByDevice,
  uncoveredItems,
  unreportedHealth,
} from "../helpers/capabilities";
import { envelope } from "./fake-context";

const NS = "acme-site-1";

const door: DeviceRef = {
  type: "door",
  provider: NS,
  foreignRef: "door-1",
  providerMetadata: { onvif: true },
};
const reader: DeviceRef = {
  type: "reader",
  provider: NS,
  foreignRef: "reader-1",
  providerMetadata: {},
};

const instance: IntegrationInstanceSpecs = {
  kind: "acme",
  title: "ACME",
  configSchema: {},
  configDefault: {},
  endpoints: [
    {
      id: "api",
      dependsOn: [],
      claims: [
        {
          filter: { deviceTypes: ["door"] },
          commands: ["door.release"],
          stateProps: ["locked"],
        },
      ],
    },
    {
      id: "events",
      dependsOn: ["api"],
      claims: [
        { filter: { deviceTypes: ["door"] }, events: ["door-opened"] },
        { filter: { facets: ["onvif"] }, queries: ["snapshot"] },
      ],
    },
  ],
};

const msg = (payload: FromAgent): Message<FromAgent> => envelope(NS, payload);

describe("matchesFilter", () => {
  it("matches any device with an empty filter", () => {
    expect(matchesFilter({}, door)).toBe(true);
    expect(matchesFilter({}, reader)).toBe(true);
  });

  it("restricts by device type, provider and facets", () => {
    expect(matchesFilter({ deviceTypes: ["door"] }, door)).toBe(true);
    expect(matchesFilter({ deviceTypes: ["camera"] }, door)).toBe(false);
    expect(matchesFilter({ provider: NS }, door)).toBe(true);
    expect(matchesFilter({ provider: "other" }, door)).toBe(false);
    expect(matchesFilter({ facets: ["onvif"] }, door)).toBe(true);
    expect(matchesFilter({ facets: ["onvif", "ptz"] }, door)).toBe(false);
    expect(matchesFilter({ facets: ["onvif"] }, reader)).toBe(false);
  });
});

describe("claimedItems", () => {
  it("collects the items of every matching claim of every endpoint", () => {
    const claimed = claimedItems(instance, door);
    expect([...claimed.commands]).toEqual(["door.release"]);
    expect([...claimed.queries]).toEqual(["snapshot"]);
    expect([...claimed.events]).toEqual(["door-opened"]);
    expect([...claimed.stateProps]).toEqual(["locked"]);
  });

  it("claims nothing for a device no filter matches", () => {
    const claimed = claimedItems(instance, reader);
    expect(Object.values(claimed).every((items) => items.size === 0)).toBe(
      true,
    );
  });
});

describe("uncoveredItems", () => {
  it("lists served items no endpoint claims, connected included", () => {
    expect(
      uncoveredItems(instance, door, {
        commands: ["door.release", "door.lock"],
        events: ["door-opened"],
        stateProps: ["locked", "connected"],
      }),
    ).toEqual(["commands 'door.lock'", "stateProps 'connected'"]);
  });

  it("is empty when everything served is claimed", () => {
    expect(
      uncoveredItems(instance, door, {
        commands: ["door.release"],
        queries: ["snapshot"],
      }),
    ).toEqual([]);
  });
});

describe("sentItemsByDevice", () => {
  it("collects event kinds and merged or removed state props per device", () => {
    const sent = sentItemsByDevice([
      msg({
        kind: "event",
        provider: NS,
        foreignRef: "door-1",
        eventTimestamp: 1700000000000,
        eventForeignRef: "ev-1",
        event: { kind: "door-opened" },
      }),
      msg({
        kind: "state",
        provider: NS,
        foreignRef: "door-1",
        mergeProps: { locked: true },
        removeProps: ["alarm"],
      }),
    ]);
    expect([...(sent.get("door-1")?.events ?? [])]).toEqual(["door-opened"]);
    expect([...(sent.get("door-1")?.stateProps ?? [])]).toEqual([
      "locked",
      "alarm",
    ]);
  });
});

describe("healthReferenceIssues", () => {
  const health = [
    msg({ kind: "endpoint-health", endpointId: "api", healthy: true }),
    msg({ kind: "endpoint-health", endpointId: "mqtt", healthy: true }),
    msg({ kind: "endpoint-health", endpointId: "mqtt", healthy: false }),
    msg({
      kind: "endpoint-health",
      provider: NS,
      foreignRef: "door-1",
      healthy: true,
    }),
    msg({
      kind: "endpoint-health",
      provider: NS,
      foreignRef: "door-9",
      healthy: true,
    }),
    msg({
      kind: "endpoint-health",
      provider: "other",
      foreignRef: "door-1",
      healthy: true,
    }),
  ];

  it("reports undeclared endpoints, undiscovered devices and other namespaces", () => {
    expect(healthReferenceIssues(health, instance, NS, [door])).toEqual([
      "2 × endpoint-health for an endpoint not declared in instance.endpoints: mqtt",
      "1 × device endpoint-health for a device not discovered: door-9",
      `1 × device endpoint-health with provider other than '${NS}': other/door-1`,
    ]);
  });

  it("accepts declared endpoints and discovered devices", () => {
    expect(
      healthReferenceIssues(health.slice(0, 1), instance, NS, [door]),
    ).toEqual([]);
    expect(
      healthReferenceIssues(health.slice(3, 4), instance, NS, [door]),
    ).toEqual([]);
  });
});

describe("invalidationIssues", () => {
  it("reports invalidations of undiscovered devices or other namespaces", () => {
    expect(
      invalidationIssues(
        [
          msg({
            kind: "invalidate-capabilities",
            provider: NS,
            foreignRef: "door-1",
          }),
          msg({
            kind: "invalidate-capabilities",
            provider: NS,
            foreignRef: "door-9",
          }),
          msg({
            kind: "invalidate-capabilities",
            provider: "other",
            foreignRef: "door-1",
          }),
        ],
        NS,
        [door],
      ),
    ).toEqual([
      "1 × invalidate-capabilities for a device not discovered: door-9",
      `1 × invalidate-capabilities with provider other than '${NS}': other/door-1`,
    ]);
  });
});

describe("unreportedHealth", () => {
  it("lists declared endpoints and discovered devices without health", () => {
    expect(
      unreportedHealth(
        [
          msg({ kind: "endpoint-health", endpointId: "api", healthy: true }),
          msg({
            kind: "endpoint-health",
            provider: NS,
            foreignRef: "door-1",
            healthy: false,
          }),
        ],
        instance,
        [door, reader],
      ),
    ).toEqual({ endpoints: ["events"], devices: ["reader-1"] });
  });
});

describe("namespaceIssues", () => {
  it("accepts an agent that uses its namespace everywhere", () => {
    expect(
      namespaceIssues(
        [
          msg({
            kind: "register",
            providers: {},
            instance,
            accessControlProviders: {
              [NS]: {
                tokens: [],
                accessObjects: [],
                oneSchedulePerDoor: false,
              },
            },
          }),
          msg({ kind: "endpoint-health", endpointId: "api", healthy: true }),
          msg({
            kind: "state",
            provider: NS,
            foreignRef: "door-1",
            mergeProps: {},
            removeProps: [],
          }),
        ],
        NS,
      ),
    ).toEqual([]);
  });

  it("reports every place another provider shows up", () => {
    expect(
      namespaceIssues(
        [
          msg({
            kind: "register",
            providers: {},
            instance,
            accessControlProviders: {
              acme: {
                tokens: [],
                accessObjects: [],
                oneSchedulePerDoor: false,
              },
            },
          }),
          msg({
            kind: "state",
            provider: "acme",
            foreignRef: "door-1",
            mergeProps: {},
            removeProps: [],
          }),
          msg({
            kind: "state",
            provider: "acme",
            foreignRef: "door-2",
            mergeProps: {},
            removeProps: [],
          }),
          msg({
            kind: "endpoint-health",
            provider: "acme",
            foreignRef: "door-1",
            healthy: true,
          }),
          msg({
            kind: "get-available-devices-rs",
            requestId: "rq-1",
            devices: [
              {
                type: "door",
                name: "Door 1",
                provider: "acme",
                foreignRef: "door-1",
                providerMetadata: {},
                canReportOpenState: true,
                canReportLockState: true,
                canControlLock: true,
                canRelease: true,
              },
            ],
            relations: [
              {
                provider: "acme",
                leftId: "door-1",
                rightId: "reader-1",
                kind: "attachedTo",
              },
            ],
          }),
        ],
        NS,
      ),
    ).toEqual([
      `1 × accessControlProviders entry with provider 'acme': acme (expected provider '${NS}')`,
      `2 × state with provider 'acme': door-1, door-2 (expected provider '${NS}')`,
      `1 × device endpoint-health with provider 'acme': door-1 (expected provider '${NS}')`,
      `1 × discovered device with provider 'acme': door-1 (expected provider '${NS}')`,
      `1 × discovered relation with provider 'acme': door-1 -attachedTo- reader-1 (expected provider '${NS}')`,
    ]);
  });
});
