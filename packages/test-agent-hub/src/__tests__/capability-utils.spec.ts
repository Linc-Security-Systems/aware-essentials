import { FromAgent, IntegrationInstanceSpecs } from "@awarevue/api-types";
import { DeviceRef } from "../helpers/capabilities";
import {
  MAX_CAPABILITY_QUERIES,
  queryCapabilities,
} from "../scenarios/capabilities/_utils";
import { envelope, FakeAgent, fakeContext } from "./fake-context";

const NS = "acme-site-1";

const register = envelope(NS, {
  kind: "register",
  providers: {},
  instance: {
    kind: "acme",
    title: "ACME",
    configSchema: {},
    configDefault: {},
    endpoints: [],
  } satisfies IntegrationInstanceSpecs,
});

const device = (foreignRef: string): DeviceRef => ({
  type: "door",
  provider: NS,
  foreignRef,
  providerMetadata: {},
});

const capabilities = {
  commands: ["door.release"],
  queries: [],
  events: [],
  stateProps: ["locked"],
};

/** An agent answering get-capabilities per device with `reply` */
const answering =
  (
    reply: (foreignRef: string, requestId: string) => FromAgent | null,
    asked: string[] = [],
  ): FakeAgent =>
  (request) => {
    if (request.kind !== "get-capabilities") return null;
    asked.push(request.device.foreignRef);
    return reply(request.device.foreignRef, request.id);
  };

describe("queryCapabilities", () => {
  it("classifies answers, NOT_SUPPORTED refusals and failures", async () => {
    const { ctx } = fakeContext(
      register,
      answering((ref, requestId) => {
        switch (ref) {
          case "ok":
            return { kind: "get-capabilities-rs", requestId, ...capabilities };
          case "invalid":
            return {
              kind: "get-capabilities-rs",
              requestId,
              ...capabilities,
              commands: [""],
            };
          case "refused":
            return {
              kind: "error-rs",
              requestId,
              error: "not here",
              code: "NOT_SUPPORTED",
            };
          case "busy":
            return { kind: "error-rs", requestId, error: "busy" };
          default:
            return null; // no answer: times out
        }
      }),
    );

    const answers = await queryCapabilities(ctx, [
      device("ok"),
      device("invalid"),
      device("refused"),
      device("busy"),
      device("silent"),
    ]);

    expect(answers.get("ok")).toEqual({ status: "answered", capabilities });
    expect(answers.get("invalid")).toMatchObject({
      status: "failed",
      error: expect.stringContaining("invalid get-capabilities-rs: commands.0"),
    });
    expect(answers.get("refused")).toEqual({ status: "refused" });
    expect(answers.get("busy")).toEqual({
      status: "failed",
      error: "Server failed to process message get-capabilities: busy",
    });
    expect(answers.get("silent")).toMatchObject({ status: "failed" });
  });

  it(`asks at most ${MAX_CAPABILITY_QUERIES} devices`, async () => {
    const asked: string[] = [];
    const { ctx, logs } = fakeContext(
      register,
      answering(
        (_, requestId) => ({
          kind: "get-capabilities-rs",
          requestId,
          ...capabilities,
        }),
        asked,
      ),
    );
    const devices = Array.from({ length: MAX_CAPABILITY_QUERIES + 5 }, (_, i) =>
      device(`door-${i}`),
    );

    const answers = await queryCapabilities(ctx, devices);

    expect(asked).toHaveLength(MAX_CAPABILITY_QUERIES);
    expect(answers.size).toBe(MAX_CAPABILITY_QUERIES);
    expect(logs).toEqual([
      `Asking the first ${MAX_CAPABILITY_QUERIES} of ${devices.length} device(s) for their capabilities`,
    ]);
  });
});
