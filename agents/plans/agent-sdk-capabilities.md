# Agent SDKs and tester: adopt the capability protocol


## Context

The agent protocol in `packages/api-types/src/api/agent-protocol/` (README.md + protocol.ts, locked) now has:
- `register.instance`: kind, config specs, and an endpoint DAG with claims.
- `endpoint-health`, for a declared endpoint or a device.
- `invalidate-capabilities`.
- `get-capabilities` / `get-capabilities-rs`.

None of the three packages supports it yet:
- **AgentApp** can't register an `instance`, can't emit health or invalidations, and leaves `get-capabilities` unanswered.
- **test-agent-hub** rejects agents that register zero providers, and has no checks for the new model.

Goal: support the new protocol while every legacy agent (e.g. aware-paxton: `providers` + `agentId`) compiles and behaves exactly as before.

## Findings (verified)

- **AgentApp:** all claims in the brief hold.
  - `AgentOptions.providers` is required.
  - There's no `get-capabilities` case, so the switch's `default` returns EMPTY.
  - `DeviceActivity` covers only state, event and trackable-update.
  - The switch in `runProvider$` is only reached after discovery succeeds.
- **AgentServer: no change needed.**
  - `processMessage` validates with `isMessageFromAgent`, which already knows the new kinds.
  - Every message goes to `messages$`, and `onRegister` spreads the whole register message, so `instance` reaches it.
  - The server can already send `getReply$({ kind: 'get-capabilities', … })`, since `ReplyKindByRequestKind` has the entry.
  - I'll add tests that pin this down.
- **AgentProtocol.getReply$** (agent-protocol.ts:90-97) turns `error-rs` into a plain `Error` and **drops `code`**. The tester can't tell NOT_SUPPORTED from other failures without it. Small fix below.
- **agent-sdk-browser:** `BrowserAgentAppOptions = Omit<AgentOptions,'transport'> & …`. The same pattern is in `AgentAppWithDefaultsOptions`. `Omit` isn't distributive, so once `AgentOptions` becomes a union these types must use a distributive omit.
- **test-agent-hub:**
  - runner.service.ts:96-102 requires a provider.
  - The `register` scenario fails on zero providers.
  - `validate-config` reads `registerPayload.providers[ctx.provider]`, so for instance agents it would silently skip its checks.
  - `(protocol as any).transport.messages$` is used in 5 places.
  - Discovery `relations[]` also carry `provider`.

## Decisions taken (from your answers)

1. **The SDK is a pure bridge.**
   - No translation between legacy `connected` state and `endpoint-health`, in either direction.
   - No SDK validation of endpoint IDs or of the DAG. The platform and the tester are the gates.
2. **Existing `connected`-based scenarios (`restart`, door helpers) are left unchanged.**
3. **`get-capabilities` is gated like `query`.** It's handled in the `runProvider$` switch and answered only after start and discovery succeed. Before that it goes unanswered, as commands and queries do today. Gating doesn't change.
4. **Tester logic is unit-tested.** I'll use the jest + ts-jest test-agent-hub already lists, with `*.spec.ts` files (nest build already excludes them). No dependency or yarn.lock change.

**Consequence to confirm while reviewing:** `connected` gets no special case in the tester. It's checked like any state prop, and claims can't include it (README). So a new-style agent that still sends `connected` in state fails the claims-coverage scenario below. Legacy agents aren't affected, because those scenarios skip them.

## Slice 1: SDK options and registration (agent-sdk-typescript)

`agent-app.ts`: `AgentOptions` becomes a discriminated union. The legacy branch is unchanged.

```ts
type AgentOptionsBase = {
  agentId: string;
  replyTimeout?: number;
  testerCliTags?: string[];
  transport: DuplexTransport<Message<FromServer>, Message<FromAgent>>;
};

/** Unchanged legacy shape. Namespace = the single `providers` key. */
export type LegacyAgentOptions = AgentOptionsBase & {
  providers: Record<string, ProviderSpecs>;
  accessControlProviders?: Record<string, AccessControlCapabilityReport>;
  instance?: never;
};

/** Serves one integration instance. Namespace = agentId. */
export type InstanceAgentOptions = AgentOptionsBase & {
  instance: IntegrationInstanceSpecs;           // kind, title, config specs, endpoints + claims
  accessControl?: AccessControlCapabilityReport; // sent as accessControlProviders: { [agentId]: … }
  providers?: never;
  accessControlProviders?: never;
};

export type AgentOptions = LegacyAgentOptions | InstanceAgentOptions;

export type DistributiveOmit<T, K extends PropertyKey> =
  T extends unknown ? Omit<T, K> : never;
```

- **Register payload:**
  - Legacy agents send exactly today's object: `{kind, providers, accessControlProviders, testerCliTags}`, with no `instance` key.
  - Instance agents send `{kind, providers: {}, instance, accessControlProviders: accessControl ? {[agentId]: accessControl} : undefined, testerCliTags}`.
- `accessControl` keys the report by the namespace for the author, so it can't be mis-keyed. It's an addition; nothing is renamed or removed.
- `agent-app-with-defaults.ts`: `AgentAppWithDefaultsOptions = DistributiveOmit<AgentOptions,'transport'> & {url, apiKey, transport?}`.

**Tests:**
- New `src/__tests__/agent-app.test.ts` (vitest, using `createTransportPair`):
  - The legacy register payload equals today's object exactly and has no `instance` property.
  - The instance register payload is built as above.
  - A compile-time fixture mirrors aware-paxton's `createAgentApp({url, apiKey, providers, accessControlProviders, testerCliTags, agentId})` call and its `Agent` object, so the build type-checks compatibility. I'll use `expectTypeOf` where useful; no ts directives.
- `agent-server.test.ts`:
  - An instance register reaches `onRegister` with `instance`.
  - `endpoint-health` and `invalidate-capabilities` pass through `messages$`.
  - The server's `get-capabilities` `getReply$` resolves with `get-capabilities-rs`.

## Slice 2: SDK runtime (health, invalidation, get-capabilities)

```ts
// agent-app.ts
export type DeviceActivity = /* unchanged */;
export type EndpointHealthActivity =
  | Extract<EndpointHealth, { endpointId: string }>                    // sent as is (no provider)
  | Omit<Extract<EndpointHealth, { foreignRef: string }>, 'provider'>; // provider stamped
export type CapabilityInvalidation = Omit<InvalidateCapabilities, 'provider'>; // provider stamped
export type AgentActivity = DeviceActivity | EndpointHealthActivity | CapabilityInvalidation;

// agent.ts
export interface Agent {
  run$: (context: RunContext) => Observable<AgentActivity>; // widened; Observable<DeviceActivity> still assignable
  getCapabilities$?: (
    context: RunCommandContext,
    request: GetCapabilitiesRq,
  ) => Observable<DeviceCapabilities>;
  // …all other members unchanged
}
```

- **How authors report things:** they emit health and invalidations from `run$`, alongside state and events. This keeps the existing rxjs pattern and needs no new channel. Health stays undefined until `run$` starts (accepted).
- `runProvider$` maps each activity to the wire with a small `toWire(activity, context.provider)`:
  - the declared-endpoint form is sent as is;
  - everything else gets `provider` stamped, as today.
- **New `case 'get-capabilities'`** in the `runProvider$` switch, modelled on `query`:
  - If `getCapabilities$` is absent, the agent replies `error-rs` with code `NOT_SUPPORTED`.
  - If `getCapabilities$` completes without emitting, it's `throwIfEmpty`, which also gives NOT_SUPPORTED.
  - Otherwise the agent replies `get-capabilities-rs` with the capabilities.
  - Errors go through the existing `handleResponse$`, so an `AgentError` keeps its code.
- **`agent-protocol.ts` `getReply$`:** if `error-rs` has a `code`, it throws `new AgentError(sameText, code)`; otherwise it throws a plain `Error`, as now. `AgentError extends Error` and the message text is identical, so this is backward compatible. It's needed by the tester.

**Tests:**
- `agent-app.test.ts`, using vitest fake timers for the 1s `delay`:
  - endpoint-health, both forms (endpoint form without `provider`, device form with it stamped);
  - invalidate-capabilities is stamped;
  - state and event output is unchanged (regression);
  - get-capabilities answered;
  - get-capabilities not implemented gives NOT_SUPPORTED;
  - an empty completion gives NOT_SUPPORTED;
  - another `AgentError` code is propagated;
  - before `start`, there's no reply (gating unchanged).
- New `agent-protocol.test.ts`: the error-code mapping.

**Docs:** an SDK README section, "Integration instances". It covers:
- declaring `instance` and endpoints;
- emitting health and invalidations from `run$`;
- `getCapabilities$` and the NOT_SUPPORTED default;
- answers are served only after start;
- the SDK doesn't translate `connected`;
- legacy usage is unchanged.

## Slice 3: agent-sdk-browser

- `browser-agent-app.ts`: `BrowserAgentAppOptions = DistributiveOmit<AgentOptions,'transport'> & {targetOrigin?, transport?}`.
- New `src/__tests__/browser-agent-app.test.ts`: `createBrowserAgentApp` with a custom transport registers with `instance`, and the legacy options still work.
- README:
  - an `instance` variant of Example 1;
  - API reference: the options are a union of the legacy and instance shapes.

## Slice 4: tester, new-style agents can run

- `hub.service.ts`:
  - `ConnectedAgent` gains `messages$: Observable<Message<FromAgent>>`, taken from `hub.connection(peer)`. This removes the `(protocol as any).transport` uses in the runner.
  - The debug log shows the providers or the instance kind.
- New `src/helpers/target.ts`:

  ```ts
  export type AgentTarget =
    | { style: 'instance'; namespace: string /* = register.from */; specs: IntegrationInstanceSpecs }
    | { style: 'legacy';   namespace: string /* first providers key, as today */; specs: ProviderSpecs };
  export const resolveTarget: (register: Message<RegisterRq>) => AgentTarget | { error: string };
  ```

- `runner.service.ts`: uses `resolveTarget`. `provider = target.namespace`, and `config = --config ?? target.specs.configDefault`. Legacy resolution is identical to today.
- `ScenarioContext` gains `target: AgentTarget`. `provider` and `config` keep their meaning.
- `register.scenario.ts`:
  - Legacy agents: the checks are unchanged.
  - Instance agents fail if `providers` isn't `{}`, if `instance.title` or `configSchema` is missing, or if an `accessControlProviders` key isn't the namespace.
  - It warns on a claim whose `filter.provider` names another namespace, since such a claim never matches.
  - The DAG itself is already enforced by the schema at registration.
- `validate-config.scenario.ts`: reads the schema from `ctx.target.specs`. Same behaviour for legacy agents.
- **Jest setup:** a `jest` block in package.json (preset `ts-jest`, `testRegex: \.spec\.ts$`, rootDir `src`). New `src/helpers/target.spec.ts`.
- **Docs:** architecture.md, runner step 3 (target selection), the `ScenarioContext` table and the `register` row.

## Slice 5: tester conformance scenarios

**Pure checkers** in `src/helpers/capabilities.ts`, each unit-tested in `capabilities.spec.ts`:

- `matchesFilter(filter, device)`:
  - `deviceTypes` omitted, or it includes `device.type`;
  - `provider` omitted, or it equals `device.provider`;
  - every key in `facets` is present in `device.providerMetadata`.
- `claimedItems(instance, device)`: the union of `{commands, queries, events, stateProps}` over all claims of all endpoints whose filter matches the device.
- `healthReferenceIssues`, `invalidationIssues`, `namespaceIssues`, `uncoveredItems`. These return error strings.

**Scenarios** go in `src/scenarios/capabilities/`. There's a new tag `capabilities`, and each scenario is tagged `[core, capabilities]`.
- **Shared helper `observeRun(ctx, windowMs)`:**
  1. subscribes first;
  2. sends `start`, then `get-available-devices`;
  3. collects every message for 15 s;
  4. sends `stop`.

  It returns the devices and the messages.
- Scenarios that need an instance call `scenarioSkip` on legacy agents.

| Scenario | Applies to | Fails when |
|---|---|---|
| `endpoint-health-references` | instance | `endpointId` not declared; device-form `provider` ≠ namespace or `foreignRef` not discovered; `invalidate-capabilities` for an undiscovered device or another namespace. **Warns:** a declared endpoint, or a discovered device, with no health reported in the window |
| `get-capabilities` | instance | For each discovered device, sends `get-capabilities {provider, foreignRef, providerMetadata}`. Fails on a timeout, an error without code NOT_SUPPORTED, or a reply that doesn't match `sDeviceCapabilities`. Skips if every device is refused with NOT_SUPPORTED |
| `claims-cover-served-items` | instance | For each device: an observed event kind not in its claimed events; an observed state prop key (merge or remove) not in its claimed stateProps; a command, query, event or state prop from its `get-capabilities` answer not claimed. Commands are taken from `get-capabilities` because running them has physical effects; if the agent refuses get-capabilities, this part is logged as not checkable |
| `provider-namespace` | both | Any message carrying `provider` differs from the namespace (state, event, trackable-update, invalidate-capabilities, device endpoint-health, unregister, and discovery `devices[]` and `relations[]`); an `accessControlProviders` key differs from it |

**Docs:** architecture.md:
- scenario table rows and the new tag;
- a "Testing the tester" note (`yarn workspace @awarevue/agent-tester-cli test`).

## Verification (after every slice)

```sh
export PATH=/opt/homebrew/bin:$PATH
cd /Users/yaserawajan/Desktop/dev/aware-essentials
yarn build                                              # whole workspace, incl. demo packages
yarn workspace @awarevue/agent-sdk lint && yarn workspace @awarevue/agent-sdk test
yarn workspace @awarevue/agent-sdk-browser lint && yarn workspace @awarevue/agent-sdk-browser test
yarn workspace @awarevue/agent-tester-cli lint && yarn workspace @awarevue/agent-tester-cli test
```

- **Backward compatibility:**
  - The paxton-shaped fixture compiles inside `yarn build`.
  - demo-agent-iframe (`new AgentApp(agent, {agentId, providers, transport})`) still builds.
  - The legacy register payload is asserted byte-for-byte.
  - As a best-effort extra, I'll typecheck aware-paxton's `init.service.ts` against the local SDK build through a scratchpad tsconfig path mapping, without touching paxton, and report the result.
- **End-to-end smoke for slice 5:** a throwaway instance agent on AgentApp, kept in the scratchpad, run against `agent-tester --tags capabilities`.

## Rules I follow

- No `any` and no eslint or ts directives in new code.
- No version bumps, no yarn.lock changes, and no git add, commit or push. Demo packages stay untouched.
- If anything needs a protocol or api-types change, I stop and report.

**Pre-existing breakages, not fixed:**
- The root `yarn lint` has no ESLint config.
- The root `yarn test` (jest) fails on vitest files.
- agent-sdk-typescript's vitest also runs `dist/__tests__`. That folder contains a stale `ws-json-encoder.test.js` with no source.
- test-agent-hub's eslint config turns off `no-explicit-any`, and loader.ts already has an eslint-disable line.
