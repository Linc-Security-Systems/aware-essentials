import {
  FromAgent,
  Message,
  PayloadByKind,
  RegisterRq,
} from "@awarevue/api-types";
import {
  AgentProtocol,
  RequestKind,
  Outbound,
  ResponseKind,
} from "@awarevue/agent-sdk";
import { AgentTarget } from "./helpers/target";

// for agents that support describe-object, we use this tag to mark scenarios that rely on it
export const TAG_ACCESS_PROPS = "access-props";
export const TAG_CORE = "core";
export const TAG_LIFECYCLE = "lifecycle";
export const TAG_DEVICES = "devices";
export const TAG_ACCESS = "access";
export const TAG_DOORS = "doors";
// the capability model: instance, endpoints, claims, health
export const TAG_CAPABILITIES = "capabilities";

export const ALL_TAGS = [
  TAG_CORE,
  TAG_LIFECYCLE,
  TAG_DEVICES,
  TAG_ACCESS,
  TAG_ACCESS_PROPS,
  TAG_DOORS,
  TAG_CAPABILITIES,
] as const;

/* ---------------------------------------------------------------- */
/* Device state store                                               */
/* ---------------------------------------------------------------- */

/** Accumulated state for a single device, keyed by property name. */
export type DeviceState = Record<string, unknown>;

/**
 * Reduces incoming `state` messages from the agent into accumulated
 * per-device state maps. Provides query, wait, and assertion helpers
 * so scenarios can verify that the agent reports expected device states.
 *
 * A fresh store is created for each scenario — it only contains state
 * received during that scenario's execution.
 */
export interface DeviceStateStore {
  /* ---- Observe ------------------------------------------------- */

  /** Get the current accumulated state for a device, or `undefined` if the agent hasn't reported any. */
  get(foreignRef: string): DeviceState | undefined;

  /** Get all accumulated device states reported by the agent so far. */
  getAll(): ReadonlyMap<string, DeviceState>;

  /** Whether the agent has reported any state for this device. */
  has(foreignRef: string): boolean;

  /* ---- Wait ---------------------------------------------------- */

  /**
   * Resolves when the accumulated state for `foreignRef` satisfies `predicate`.
   * Checks the current state first — resolves immediately if already satisfied.
   * Otherwise waits for future state updates from the agent.
   */
  waitUntil(
    foreignRef: string,
    predicate: (state: DeviceState) => boolean,
    timeoutMs?: number,
  ): Promise<DeviceState>;

  /**
   * Resolves on the **next** state update the agent sends for `foreignRef`,
   * regardless of current state. Useful after sending a command — "wait for
   * the agent to report the resulting state change."
   */
  waitForChange(foreignRef: string, timeoutMs?: number): Promise<DeviceState>;

  /**
   * Multi-device variant of `waitUntil`. Resolves when **every** listed device
   * has accumulated state satisfying `predicate`.
   */
  waitForDevices(
    foreignRefs: string[],
    predicate: (state: DeviceState) => boolean,
    timeoutMs?: number,
  ): Promise<Map<string, DeviceState>>;

  /* ---- Assert -------------------------------------------------- */

  /**
   * Like `waitUntil`, but on timeout throws a descriptive error containing
   * `message` and a snapshot of the device's current state (or "no state received").
   * Use as an assertion: the scenario fails with a clear diagnostic if the agent
   * doesn't report the expected state in time.
   */
  assertState(
    foreignRef: string,
    predicate: (state: DeviceState) => boolean,
    message: string,
    timeoutMs?: number,
  ): Promise<void>;
}

/* ---------------------------------------------------------------- */
/* Scenario result                                                  */
/* ---------------------------------------------------------------- */

export interface ScenarioResult {
  passed: boolean;
  errors: string[];
  durationMs: number;
  /**
   * Set when the scenario could not test anything against this agent or
   * setup (e.g. an unsupported feature, no readers, no operator). Skipped
   * scenarios count as passed for the exit code.
   */
  skipped?: string;
  /**
   * Things that did not fully work but are acceptable for some agents
   * (e.g. an event that cannot be replayed). Raised with `ctx.warn`; a
   * passing scenario with warnings is reported as "passed with warnings".
   */
  warnings?: string[];
}

/** Convenience: build a passing result */
export const scenarioPass = (): Omit<ScenarioResult, "durationMs"> => ({
  passed: true,
  errors: [],
});

/** Convenience: build a skipped result, with the reason it could not test anything */
export const scenarioSkip = (
  reason: string,
): Omit<ScenarioResult, "durationMs"> => ({
  passed: true,
  errors: [],
  skipped: reason,
});

/** Convenience: build a failing result */
export const scenarioFail = (
  ...errors: string[]
): Omit<ScenarioResult, "durationMs"> => ({
  passed: false,
  errors,
});

/* ---------------------------------------------------------------- */
/* Context handed to each scenario's run()                          */
/* ---------------------------------------------------------------- */

export interface ScenarioContext {
  /** Protocol handle — send messages and await replies from the agent */
  protocol: AgentProtocol<"server">;

  /** The register payload the agent sent on connect */
  registerPayload: Message<RegisterRq>;

  /**
   * Accumulated device state reported by the agent via `state` messages.
   * Provides query, wait, and assertion helpers.
   * Fresh instance per scenario — only contains state from this scenario's run.
   */
  deviceState: DeviceStateStore;

  /**
   * What the run targets: the registered instance (namespace = agent ID) or,
   * for a legacy agent, its first provider. Holds the config specs.
   */
  target: AgentTarget;

  /**
   * The namespace for this run (`target.namespace`): sent as `provider` in
   * requests, and expected in every message that carries a `provider`
   */
  provider: string;

  /** Provider config to send with start */
  config: Record<string, unknown>;

  tags: string[];

  /** True when run with --interactive: an operator is present to perform physical actions */
  interactive: boolean;

  /**
   * Shows `instruction` to the operator and resolves with `until` (typically a
   * waitForMessage for the event the action should produce), or with "skipped"
   * if the operator presses Enter because the action is not possible on their
   * site. Rejects if `until` rejects (e.g. times out). Only use when `interactive`.
   */
  askOperator<T>(
    instruction: string,
    until: Promise<T>,
  ): Promise<T | "skipped">;

  /**
   * Shows a progress message to the operator straight away (scenario logs
   * only print at the end), e.g. that an action was seen or that nothing
   * more is needed from them. Only use when `interactive`.
   */
  tellOperator(message: string): void;

  /** Collect log lines that appear in the scenario report */
  log(msg: string): void;

  /**
   * Record something that did not fully work but is not a failure. It is
   * shown in the log, and a passing scenario is reported as "passed with
   * warnings" so it stands out from a clean pass.
   */
  warn(msg: string): void;

  /**
   * Register a best-effort cleanup callback that runs in reverse registration
   * order before the scenario result is finalised.
   * Errors thrown by the callback are logged but do not affect the scenario result.
   */
  registerCleanup(label: string, fn: () => Promise<void>): void;

  /**
   * Drain all registered cleanups immediately, in reverse registration order.
   * Call this inside `run()` **before** sending `stop` so the agent is still
   * reachable. The runner also calls this in `finally` as a safety net for
   * scenarios that throw before reaching this call.
   */
  runCleanups(): Promise<void>;

  /**
   * Send a request and await the reply (promise version of protocol.getReply$).
   * Automatically handles timeout.
   */
  getReply<K extends RequestKind>(
    payload: Extract<Outbound<"server">, { kind: K }>,
  ): Promise<PayloadByKind[ResponseKind<K>]>;

  /**
   * Wait for the next inbound message matching a predicate.
   * Resolves with the message or rejects on timeout.
   */
  waitForMessage(
    predicate: (msg: Message<FromAgent>) => boolean,
    timeoutMs?: number,
  ): Promise<Message<FromAgent>>;

  waitForSomeMessages(
    predicate: (msg: Message<FromAgent>) => boolean,
    timeoutMs?: number,
  ): Promise<Message<FromAgent>[]>;

  waitForAllMessages(
    predicates: ((msg: Message<FromAgent>) => boolean)[],
    timeoutMs?: number,
  ): Promise<Message<FromAgent>[]>;

  /**
   * Wait for the next inbound message of a given kind.
   */
  waitForKind<K extends FromAgent["kind"]>(
    kind: K,
    timeoutMs?: number,
  ): Promise<Message<Extract<FromAgent, { kind: K }>>>;
}

/* ---------------------------------------------------------------- */
/* Scenario definition                                              */
/* ---------------------------------------------------------------- */

export interface Scenario {
  /** Short unique name (used in reports) */
  name: string;

  /** Human-readable description */
  description: string;

  /** Tags used for filtering (e.g. ['core', 'lifecycle']) */
  tags: string[];

  /**
   * Run the scenario.
   * Return `scenarioPass()` / `scenarioFail(...)` / `scenarioSkip(reason)` or throw.
   */
  run(ctx: ScenarioContext): Promise<Omit<ScenarioResult, "durationMs">>;
}
