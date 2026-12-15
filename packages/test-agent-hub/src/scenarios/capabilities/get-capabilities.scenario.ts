import {
  Scenario,
  scenarioFail,
  scenarioPass,
  scenarioSkip,
  TAG_CAPABILITIES,
  TAG_CORE,
} from "../../scenario.types";
import {
  instanceOf,
  LEGACY_SKIP_REASON,
  queryCapabilities,
  withRunningAgent,
} from "./_utils";

// ----------------------------------------------------------------
// After invalidate-capabilities, the platform sends get-capabilities
// for the device; the answer is the authority on what it supports.
// The agent must answer each with get-capabilities-rs, or refuse with
// error-rs code NOT_SUPPORTED. Anything else (another error, a timeout,
// an invalid reply) leaves the device's capabilities unknown.
// ----------------------------------------------------------------

const s: Scenario = {
  name: "get-capabilities",
  description:
    "Starts the agent and sends get-capabilities for its discovered devices: each must be answered with a valid get-capabilities-rs or refused with code NOT_SUPPORTED",
  tags: [TAG_CORE, TAG_CAPABILITIES],

  async run(ctx) {
    if (!instanceOf(ctx)) return scenarioSkip(LEGACY_SKIP_REASON);

    const { devices, result: answers } = await withRunningAgent(
      ctx,
      (devices) => queryCapabilities(ctx, devices),
    );
    if (devices.length === 0) {
      return scenarioSkip("No devices discovered: none to ask");
    }

    const all = [...answers.values()];
    const answered = all.filter((a) => a.status === "answered").length;
    const refused = all.filter((a) => a.status === "refused").length;
    ctx.log(
      `${answered} answered, ${refused} refused with NOT_SUPPORTED, ${all.length - answered - refused} failed`,
    );

    const errors = [...answers].flatMap(([foreignRef, answer]) =>
      answer.status === "failed" ? [`'${foreignRef}': ${answer.error}`] : [],
    );
    if (errors.length > 0) return scenarioFail(...errors);

    if (answered === 0) {
      return scenarioSkip(
        "The agent refuses get-capabilities with NOT_SUPPORTED for every device",
      );
    }
    return scenarioPass();
  },
};

export default s;
