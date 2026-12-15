import {
  DeviceCapabilities,
  FromAgent,
  IntegrationInstanceSpecs,
  Message,
  sDeviceCapabilities,
} from "@awarevue/api-types";
import { ScenarioContext } from "../../scenario.types";
import { DeviceRef } from "../../helpers/capabilities";

/** How long to record what the agent sends after it starts */
export const OBSERVE_WINDOW_MS = 15000;

/** At most this many devices are asked for their capabilities */
export const MAX_CAPABILITY_QUERIES = 25;

/** The registered instance, or null for a legacy agent */
export const instanceOf = (
  ctx: ScenarioContext,
): IntegrationInstanceSpecs | null =>
  ctx.target.style === "instance" ? ctx.target.specs : null;

export const LEGACY_SKIP_REASON =
  "The agent registers no instance (legacy protocol): it declares no endpoints or claims";

// ----------------------------------------------------------------
// withRunningAgent — starts the provider, discovers its devices, runs
//   `whileRunning` (device-addressed requests are only served while
//   running), then stops it, also when `whileRunning` fails.
// ----------------------------------------------------------------

export const withRunningAgent = async <T>(
  ctx: ScenarioContext,
  whileRunning: (devices: DeviceRef[]) => Promise<T>,
): Promise<{ devices: DeviceRef[]; result: T }> => {
  await ctx.getReply({
    kind: "start",
    provider: ctx.provider,
    config: ctx.config,
    lastEventForeignRef: null,
    lastEventTimestamp: null,
  });
  try {
    const discovery = await ctx.getReply({
      kind: "get-available-devices",
      provider: ctx.provider,
    });
    const devices: DeviceRef[] = discovery.devices;
    ctx.log(`Discovered ${devices.length} device(s)`);
    return { devices, result: await whileRunning(devices) };
  } finally {
    await ctx.getReply({ kind: "stop", provider: ctx.provider });
  }
};

// ----------------------------------------------------------------
// observeRun — like withRunningAgent, and records every message the
//   agent sends from just before `start` for OBSERVE_WINDOW_MS.
// ----------------------------------------------------------------

export const observeRun = async <T>(
  ctx: ScenarioContext,
  whileRunning: (devices: DeviceRef[]) => Promise<T>,
): Promise<{
  devices: DeviceRef[];
  messages: Message<FromAgent>[];
  result: T;
}> => {
  // subscribe before start so messages sent right away are not missed
  const recorded = ctx
    .waitForSomeMessages(() => true, OBSERVE_WINDOW_MS)
    .catch(() => [] as Message<FromAgent>[]);
  const { devices, result } = await withRunningAgent(ctx, async (devices) => {
    const result = await whileRunning(devices);
    // keep the provider running until the window closes
    return { result, messages: await recorded };
  });
  ctx.log(
    `Recorded ${result.messages.length} message(s) within ${OBSERVE_WINDOW_MS}ms`,
  );
  return { devices, messages: result.messages, result: result.result };
};

// ----------------------------------------------------------------
// queryCapabilities — asks the running agent what each device
//   supports. An error with code NOT_SUPPORTED is a refusal; any other
//   error, a timeout or an invalid reply is a failure.
// ----------------------------------------------------------------

export type CapabilityAnswer =
  | { status: "answered"; capabilities: DeviceCapabilities }
  | { status: "refused" }
  | { status: "failed"; error: string };

const isNotSupported = (err: unknown): boolean =>
  err instanceof Error && "code" in err && err.code === "NOT_SUPPORTED";

export const queryCapabilities = async (
  ctx: ScenarioContext,
  devices: DeviceRef[],
): Promise<Map<string, CapabilityAnswer>> => {
  const asked = devices.slice(0, MAX_CAPABILITY_QUERIES);
  if (asked.length < devices.length) {
    ctx.log(
      `Asking the first ${asked.length} of ${devices.length} device(s) for their capabilities`,
    );
  }
  const answers = new Map<string, CapabilityAnswer>();
  for (const device of asked) {
    try {
      const reply = await ctx.getReply({
        kind: "get-capabilities",
        device: {
          provider: device.provider,
          foreignRef: device.foreignRef,
          providerMetadata: device.providerMetadata,
        },
      });
      const parsed = sDeviceCapabilities.safeParse(reply);
      answers.set(
        device.foreignRef,
        parsed.success
          ? { status: "answered", capabilities: parsed.data }
          : {
              status: "failed",
              error: `invalid get-capabilities-rs: ${parsed.error.issues
                .slice(0, 3)
                .map((i) => `${i.path.join(".")} - ${i.message}`)
                .join("; ")}`,
            },
      );
    } catch (err) {
      answers.set(
        device.foreignRef,
        isNotSupported(err)
          ? { status: "refused" }
          : {
              status: "failed",
              error: err instanceof Error ? err.message : String(err),
            },
      );
    }
  }
  return answers;
};
