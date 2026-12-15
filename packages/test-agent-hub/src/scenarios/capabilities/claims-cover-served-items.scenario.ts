import {
  Scenario,
  scenarioFail,
  scenarioPass,
  scenarioSkip,
  TAG_CAPABILITIES,
  TAG_CORE,
} from "../../scenario.types";
import { sentItemsByDevice, uncoveredItems } from "../../helpers/capabilities";
import {
  instanceOf,
  LEGACY_SKIP_REASON,
  observeRun,
  queryCapabilities,
} from "./_utils";

// ----------------------------------------------------------------
// An item is fulfilled only when an endpoint claims it for the device
// and the device supports it (agent protocol README). What the agent
// serves must therefore be claimed:
//   - events and state props it sends for a device
//   - commands, queries, events and state props the device reports in
//     get-capabilities (commands are not run to find out: they act on
//     real hardware)
// `connected` is not special: it cannot be claimed, so an agent that
// registers an instance must not send it as state.
// ----------------------------------------------------------------

const s: Scenario = {
  name: "claims-cover-served-items",
  description:
    "Starts the agent, records the events and state it sends and asks each device for its capabilities: every item served for a device must be claimed for it by an endpoint",
  tags: [TAG_CORE, TAG_CAPABILITIES],

  async run(ctx) {
    const instance = instanceOf(ctx);
    if (!instance) return scenarioSkip(LEGACY_SKIP_REASON);

    const {
      devices,
      messages,
      result: answers,
    } = await observeRun(ctx, (devices) => queryCapabilities(ctx, devices));
    if (devices.length === 0) {
      return scenarioSkip("No devices discovered: nothing served to check");
    }

    const sent = sentItemsByDevice(messages);
    // "<how> <item>" -> devices it is not claimed for
    const unclaimed = new Map<string, string[]>();
    const add = (how: string, items: string[], foreignRef: string) => {
      for (const item of items) {
        const key = `${item} ${how}`;
        unclaimed.set(key, [...(unclaimed.get(key) ?? []), foreignRef]);
      }
    };
    let notAnswered = 0;

    for (const device of devices) {
      const sentItems = sent.get(device.foreignRef);
      if (sentItems) {
        add(
          "sent",
          uncoveredItems(instance, device, sentItems),
          device.foreignRef,
        );
      }
      const answer = answers.get(device.foreignRef);
      if (answer?.status === "answered") {
        add(
          "reported by get-capabilities",
          uncoveredItems(instance, device, answer.capabilities),
          device.foreignRef,
        );
      } else {
        notAnswered++;
      }
    }

    if (notAnswered > 0) {
      ctx.log(
        `${notAnswered} device(s) without a get-capabilities answer: only what they sent is checked`,
      );
    }
    const unknown = [...sent.keys()].filter(
      (ref) => !devices.some((d) => d.foreignRef === ref),
    );
    if (unknown.length > 0) {
      ctx.log(
        `${unknown.length} device(s) sent events or state but were not discovered, not checked: ${unknown.slice(0, 3).join(", ")}`,
      );
    }

    const errors = [...unclaimed].map(
      ([what, refs]) =>
        `${what}, but no endpoint claims it for ${refs.length} device(s): ${refs.slice(0, 3).join(", ")}${refs.length > 3 ? ", …" : ""}`,
    );
    return errors.length > 0 ? scenarioFail(...errors) : scenarioPass();
  },
};

export default s;
