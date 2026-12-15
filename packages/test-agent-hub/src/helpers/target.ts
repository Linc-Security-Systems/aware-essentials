import {
  IntegrationInstanceSpecs,
  Message,
  ProviderSpecs,
  RegisterRq,
} from "@awarevue/api-types";

/**
 * What the tester runs against, resolved from the agent's `register`:
 * - `instance`: the agent registered an integration instance; its agent ID
 *   is the device namespace.
 * - `legacy`: the agent registered `providers`; the first key is used as the
 *   namespace (the tester always did so).
 *
 * `namespace` is the `provider` sent in requests and expected in every
 * message that carries one. `specs` holds the config specs.
 */
export type AgentTarget =
  | {
      style: "instance";
      namespace: string;
      specs: IntegrationInstanceSpecs;
    }
  | {
      style: "legacy";
      namespace: string;
      specs: ProviderSpecs;
    };

export const resolveTarget = (
  register: Message<RegisterRq>,
): AgentTarget | { error: string } => {
  if (register.instance) {
    return {
      style: "instance",
      namespace: register.from,
      specs: register.instance,
    };
  }
  const [provider] = Object.keys(register.providers);
  if (provider === undefined) {
    return { error: "Agent registered with no providers and no instance" };
  }
  return {
    style: "legacy",
    namespace: provider,
    specs: register.providers[provider],
  };
};
