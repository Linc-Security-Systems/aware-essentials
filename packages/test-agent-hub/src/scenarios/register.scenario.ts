import {
  Scenario,
  ScenarioContext,
  scenarioPass,
  scenarioFail,
  TAG_CORE,
} from "../scenario.types";

const checkSpecs = (
  label: string,
  spec: { title: string; configSchema: unknown },
): string[] => {
  const errors: string[] = [];
  if (!spec.title || spec.title.trim().length === 0) {
    errors.push(`${label} is missing a title`);
  }
  if (!spec.configSchema || typeof spec.configSchema !== "object") {
    errors.push(`${label} is missing a configSchema`);
  }
  return errors;
};

/**
 * Agents that register an `instance` send `providers: {}`, and their agent
 * ID is the namespace: access control is keyed by it, and claims filtering
 * on another namespace never match. The endpoint graph (unique IDs, known
 * dependencies, no cycles) is enforced by the register schema already.
 */
const checkInstance = (ctx: ScenarioContext): string[] => {
  const { registerPayload, provider: namespace } = ctx;
  const instance = registerPayload.instance;
  if (!instance) return [];

  ctx.log(
    `Instance of kind '${instance.kind}', namespace '${namespace}', ${instance.endpoints.length} endpoint(s)`,
  );

  const errors = checkSpecs(`Instance '${instance.kind}'`, instance);

  const providerNames = Object.keys(registerPayload.providers);
  if (providerNames.length > 0) {
    errors.push(
      `providers must be {} when instance is present, got: ${providerNames.join(", ")}`,
    );
  }

  const accessKeys = Object.keys(registerPayload.accessControlProviders ?? {});
  const foreignKeys = accessKeys.filter((key) => key !== namespace);
  if (foreignKeys.length > 0) {
    errors.push(
      `accessControlProviders must be keyed by the agent ID '${namespace}', got: ${foreignKeys.join(", ")}`,
    );
  }

  for (const endpoint of instance.endpoints) {
    for (const claim of endpoint.claims) {
      const filterProvider = claim.filter.provider;
      if (filterProvider !== undefined && filterProvider !== namespace) {
        ctx.warn(
          `Endpoint '${endpoint.id}' has a claim filtering on provider '${filterProvider}', which is not this agent's namespace '${namespace}': it never matches this agent's devices`,
        );
      }
    }
  }

  return errors;
};

const checkProviders = (ctx: ScenarioContext): string[] => {
  const { registerPayload } = ctx;

  // Check that providers exist
  const providerNames = Object.keys(registerPayload.providers);
  if (providerNames.length === 0) {
    return ["Agent registered with zero providers"];
  }

  ctx.log(`Providers: ${providerNames.join(", ")}`);

  // Validate each provider has a title and config schema
  return providerNames.flatMap((name) =>
    checkSpecs(`Provider '${name}'`, registerPayload.providers[name]),
  );
};

/**
 * Validates that the agent sent a well-formed `register` message: an
 * integration instance, or (legacy) at least one provider with valid specs.
 */
const scenario: Scenario = {
  name: "register",
  description:
    "Validates that the agent sends a valid register message: an integration instance (providers {}, access control keyed by the agent ID) or at least one provider",
  tags: [TAG_CORE],

  async run(ctx) {
    const errors =
      ctx.target.style === "instance"
        ? checkInstance(ctx)
        : checkProviders(ctx);

    if (errors.length > 0) {
      return scenarioFail(...errors);
    }

    return scenarioPass();
  },
};

export default scenario;
