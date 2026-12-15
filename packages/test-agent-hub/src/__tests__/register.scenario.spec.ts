import {
  AccessControlCapabilityReport,
  IntegrationInstanceSpecs,
  Message,
  RegisterRq,
} from "@awarevue/api-types";
import scenario from "../scenarios/register.scenario";
import { envelope, fakeContext } from "./fake-context";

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
        { filter: { deviceTypes: ["door"] }, commands: ["door.release"] },
      ],
    },
  ],
};

const accessControl: AccessControlCapabilityReport = {
  tokens: [],
  accessObjects: ["person"],
  oneSchedulePerDoor: false,
};

const run = async (register: Message<RegisterRq>) => {
  const { ctx, warnings } = fakeContext(register);
  return { result: await scenario.run(ctx), warnings };
};

const instanceRegister = (overrides: Partial<RegisterRq> = {}) =>
  envelope("acme-site-1", {
    kind: "register" as const,
    providers: {},
    instance,
    ...overrides,
  });

describe("register scenario", () => {
  it("passes a well-formed instance registration", async () => {
    const { result, warnings } = await run(
      instanceRegister({
        accessControlProviders: { "acme-site-1": accessControl },
      }),
    );
    expect(result).toEqual({ passed: true, errors: [] });
    expect(warnings).toEqual([]);
  });

  it("fails an instance registration that also lists providers", async () => {
    const { result } = await run(
      instanceRegister({ providers: { acme: instance } }),
    );
    expect(result.passed).toBe(false);
    expect(result.errors).toEqual([
      "providers must be {} when instance is present, got: acme",
    ]);
  });

  it("fails access control not keyed by the agent ID", async () => {
    const { result } = await run(
      instanceRegister({ accessControlProviders: { acme: accessControl } }),
    );
    expect(result.errors).toEqual([
      "accessControlProviders must be keyed by the agent ID 'acme-site-1', got: acme",
    ]);
  });

  it("fails an instance without a title", async () => {
    const { result } = await run(
      instanceRegister({ instance: { ...instance, title: " " } }),
    );
    expect(result.errors).toEqual(["Instance 'acme' is missing a title"]);
  });

  it("warns about a claim filtering on another namespace", async () => {
    const { result, warnings } = await run(
      instanceRegister({
        instance: {
          ...instance,
          endpoints: [
            {
              id: "api",
              dependsOn: [],
              claims: [{ filter: { provider: "elsewhere" }, events: ["x"] }],
            },
          ],
        },
      }),
    );
    expect(result.passed).toBe(true);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("provider 'elsewhere'");
  });

  it("checks a legacy registration as before", async () => {
    const ok = await run(
      envelope("paxton-agent", {
        kind: "register",
        providers: {
          paxton: { title: "Paxton", configSchema: {}, configDefault: {} },
        },
      }),
    );
    expect(ok.result).toEqual({ passed: true, errors: [] });

    const untitled = await run(
      envelope("paxton-agent", {
        kind: "register",
        providers: {
          paxton: { title: "", configSchema: {}, configDefault: {} },
        },
      }),
    );
    expect(untitled.result.errors).toEqual([
      "Provider 'paxton' is missing a title",
    ]);
  });
});
