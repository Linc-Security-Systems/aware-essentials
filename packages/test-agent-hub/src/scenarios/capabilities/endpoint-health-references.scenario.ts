import {
  Scenario,
  scenarioFail,
  scenarioPass,
  scenarioSkip,
  TAG_CAPABILITIES,
  TAG_CORE,
} from "../../scenario.types";
import {
  healthReferenceIssues,
  invalidationIssues,
  unreportedHealth,
} from "../../helpers/capabilities";
import {
  instanceOf,
  LEGACY_SKIP_REASON,
  OBSERVE_WINDOW_MS,
  observeRun,
} from "./_utils";

// ----------------------------------------------------------------
// The platform keeps endpoint health per declared endpoint and per
// device (agent protocol README, "Health and availability"):
//   - endpoint-health names an endpoint of instance.endpoints, or a
//     discovered device of the agent's namespace
//   - invalidate-capabilities names a discovered device of the
//     namespace
// Health is undefined until first reported, so a declared endpoint or
// a discovered device that never reports it is a warning.
// ----------------------------------------------------------------

const s: Scenario = {
  name: "endpoint-health-references",
  description:
    "Starts the agent and records what it sends: every endpoint-health names a declared endpoint or a discovered device of the agent's namespace, and every invalidate-capabilities a discovered device. Warns about endpoints and devices that report no health",
  tags: [TAG_CORE, TAG_CAPABILITIES],

  async run(ctx) {
    const instance = instanceOf(ctx);
    if (!instance) return scenarioSkip(LEGACY_SKIP_REASON);

    const { devices, messages } = await observeRun(ctx, async () => undefined);

    const health = messages.filter((m) => m.kind === "endpoint-health");
    ctx.log(`${health.length} endpoint-health message(s)`);

    const errors = [
      ...healthReferenceIssues(messages, instance, ctx.provider, devices),
      ...invalidationIssues(messages, ctx.provider, devices),
    ];

    const unreported = unreportedHealth(messages, instance, devices);
    if (unreported.endpoints.length > 0) {
      ctx.warn(
        `No health reported within ${OBSERVE_WINDOW_MS}ms for declared endpoint(s) ${unreported.endpoints.join(", ")}: their health stays undefined`,
      );
    }
    if (unreported.devices.length > 0) {
      ctx.warn(
        `No device health reported within ${OBSERVE_WINDOW_MS}ms for ${unreported.devices.length} of ${devices.length} discovered device(s) (e.g. ${unreported.devices.slice(0, 3).join(", ")}). An agent with no per-device link concept reports its devices healthy`,
      );
    }

    return errors.length > 0 ? scenarioFail(...errors) : scenarioPass();
  },
};

export default s;
