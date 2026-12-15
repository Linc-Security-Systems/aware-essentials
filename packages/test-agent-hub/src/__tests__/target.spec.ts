import { IntegrationInstanceSpecs, ProviderSpecs } from "@awarevue/api-types";
import { resolveTarget } from "../helpers/target";
import { envelope } from "./fake-context";

const specs: ProviderSpecs = {
  title: "ACME",
  configSchema: {},
  configDefault: { host: "acme.local" },
};
const instance: IntegrationInstanceSpecs = {
  ...specs,
  kind: "acme",
  endpoints: [],
};

describe("resolveTarget", () => {
  it("uses the agent ID as namespace for an instance agent", () => {
    expect(
      resolveTarget(
        envelope("acme-site-1", { kind: "register", providers: {}, instance }),
      ),
    ).toEqual({ style: "instance", namespace: "acme-site-1", specs: instance });
  });

  it("uses the first provider of a legacy agent, as before", () => {
    expect(
      resolveTarget(
        envelope("paxton-agent", {
          kind: "register",
          providers: { paxton: specs, other: { ...specs, title: "Other" } },
        }),
      ),
    ).toEqual({ style: "legacy", namespace: "paxton", specs });
  });

  it("reports an agent with neither providers nor instance", () => {
    expect(
      resolveTarget(envelope("empty", { kind: "register", providers: {} })),
    ).toEqual({ error: "Agent registered with no providers and no instance" });
  });
});
