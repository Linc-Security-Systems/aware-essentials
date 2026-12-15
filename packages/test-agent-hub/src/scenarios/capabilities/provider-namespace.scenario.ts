import {
  Scenario,
  scenarioFail,
  scenarioPass,
  TAG_CAPABILITIES,
  TAG_CORE,
} from "../../scenario.types";
import { namespaceIssues } from "../../helpers/capabilities";
import { observeRun } from "./_utils";

// ----------------------------------------------------------------
// Devices are identified by (provider, foreignRef), and `provider` is
// the agent's namespace: its agent ID when it registers an instance,
// else its single providers key. Every message carrying `provider`
// carries the namespace (agent protocol README, "Identity"), and so
// do discovered devices and relations and the access control keys.
// ----------------------------------------------------------------

const s: Scenario = {
  name: "provider-namespace",
  description:
    "Starts the agent and records what it sends: every provider in its messages, discovered devices and relations, and access control registration is the agent's namespace",
  tags: [TAG_CORE, TAG_CAPABILITIES],

  async run(ctx) {
    ctx.log(`Namespace '${ctx.provider}' (${ctx.target.style} agent)`);

    const { messages } = await observeRun(ctx, async () => undefined);

    const errors = namespaceIssues(
      [ctx.registerPayload, ...messages],
      ctx.provider,
    );
    return errors.length > 0 ? scenarioFail(...errors) : scenarioPass();
  },
};

export default s;
