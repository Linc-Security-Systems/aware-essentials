import { describe, it, expect, afterEach, expectTypeOf } from "vitest";
import {
  BehaviorSubject,
  EMPTY,
  Subject,
  filter,
  firstValueFrom,
  of,
  timeout,
} from "rxjs";
import {
  FromAgent,
  FromServer,
  IntegrationInstanceSpecs,
  Message,
  ProviderSpecs,
} from "@awarevue/api-types";
import { Agent, AgentApp, DuplexTransport } from "@awarevue/agent-sdk";
import {
  BrowserAgentAppOptions,
  createBrowserAgentApp,
} from "../browser-agent-app";

/* ---------------------------------------------------------------- */
/* Helpers                                                          */
/* ---------------------------------------------------------------- */

type AgentMsg = Message<FromAgent>;
type ServerMsg = Message<FromServer>;

/** A transport that records what the agent sends */
function createRecordingTransport() {
  const sent$ = new Subject<AgentMsg>();
  const transport: DuplexTransport<ServerMsg, AgentMsg> = {
    connected$: new BehaviorSubject(true).asObservable(),
    messages$: new Subject<ServerMsg>().asObservable(),
    send: (msg) => sent$.next(msg),
    close: () => sent$.complete(),
  };
  const register = firstValueFrom(
    sent$.pipe(
      filter((m) => m.kind === "register"),
      timeout(1000),
    ),
  );
  return { transport, register };
}

const agent: Agent = {
  getConfigIssues$: () => of([]),
  getDevicesAndRelations$: () => of({ devices: [], relations: [] }),
  run$: () => EMPTY,
  runCommand$: () => EMPTY,
};

const instance: IntegrationInstanceSpecs = {
  kind: "smart-lock",
  title: "Smart lock",
  configSchema: {},
  configDefault: {},
  endpoints: [{ id: "cloud", dependsOn: [], claims: [] }],
};

let app: AgentApp | null = null;

afterEach(() => {
  app?.stop();
  app = null;
});

/* ---------------------------------------------------------------- */
/* Tests                                                            */
/* ---------------------------------------------------------------- */

describe("createBrowserAgentApp", () => {
  it("registers an instance agent with empty providers", async () => {
    const { transport, register } = createRecordingTransport();
    app = createBrowserAgentApp(agent, {
      agentId: "lock-site-1",
      instance,
      transport,
    });
    app.start();

    expect(await register).toMatchObject({
      kind: "register",
      from: "lock-site-1",
      providers: {},
      instance,
    });
  });

  it("registers a legacy agent with its providers, as before", async () => {
    const { transport, register } = createRecordingTransport();
    const providers = {
      "smart-lock": {
        title: "Smart lock",
        configSchema: {},
        configDefault: {},
      },
    };
    app = createBrowserAgentApp(agent, {
      agentId: "demo_agent",
      providers,
      transport,
    });
    app.start();

    const msg = await register;
    expect(msg).toMatchObject({ kind: "register", providers });
    expect(msg).not.toHaveProperty("instance");
  });

  it("keeps legacy and instance options apart at compile time", () => {
    type Base = { agentId: string; targetOrigin: string };
    expectTypeOf<
      Base & { providers: Record<string, ProviderSpecs> }
    >().toExtend<BrowserAgentAppOptions>();
    expectTypeOf<
      Base & { instance: IntegrationInstanceSpecs }
    >().toExtend<BrowserAgentAppOptions>();
    expectTypeOf<
      Base & {
        instance: IntegrationInstanceSpecs;
        providers: Record<string, ProviderSpecs>;
      }
    >().not.toExtend<BrowserAgentAppOptions>();
  });
});
