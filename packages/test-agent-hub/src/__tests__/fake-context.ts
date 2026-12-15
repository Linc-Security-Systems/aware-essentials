import { BehaviorSubject, lastValueFrom, Subject } from "rxjs";
import {
  FromAgent,
  FromServer,
  Message,
  RegisterRq,
} from "@awarevue/api-types";
import { AgentProtocol, Outbound, RequestKind } from "@awarevue/agent-sdk";
import { ScenarioContext } from "../scenario.types";
import { DeviceStateStoreImpl } from "../helpers/device-state-store";
import { AgentTarget, resolveTarget } from "../helpers/target";

let seq = 0;

export const envelope = <T extends FromAgent>(
  from: string,
  payload: T,
): Message<T> => ({
  ...payload,
  id: `msg-${++seq}`,
  from,
  version: 2,
  on: 1700000000000,
});

export const target = (register: Message<RegisterRq>): AgentTarget => {
  const resolved = resolveTarget(register);
  if ("error" in resolved) throw new Error(resolved.error);
  return resolved;
};

/** Answers a request the way an agent would; null sends nothing */
export type FakeAgent = (request: Message<FromServer>) => FromAgent | null;

const unavailable = (): never => {
  throw new Error("Not available in unit tests");
};

/**
 * A ScenarioContext over an in-memory connection to `agent`, which answers
 * requests (asynchronously, as a real transport does). Without `agent`,
 * requests get no answer. Operator and wait helpers throw.
 */
export const fakeContext = (
  register: Message<RegisterRq>,
  agent: FakeAgent = () => null,
) => {
  const logs: string[] = [];
  const warnings: string[] = [];
  const messages$ = new Subject<Message<FromAgent>>();
  const transport = {
    connected$: new BehaviorSubject(true).asObservable(),
    messages$: messages$.asObservable(),
    send: (request: Message<FromServer>) => {
      const reply = agent(request);
      if (reply) {
        setTimeout(() => messages$.next(envelope(register.from, reply)), 0);
      }
    },
    close: () => messages$.complete(),
  };
  const protocol = new AgentProtocol<"server">(transport, {
    id: "test-hub",
    replyTimeout: 1000,
  });
  const resolved = target(register);
  const ctx: ScenarioContext = {
    protocol,
    registerPayload: register,
    target: resolved,
    provider: resolved.namespace,
    config: resolved.specs.configDefault,
    tags: [],
    interactive: false,
    deviceState: new DeviceStateStoreImpl(messages$, 1000),
    askOperator: unavailable,
    tellOperator: unavailable,
    log: (msg) => logs.push(msg),
    warn: (msg) => warnings.push(msg),
    registerCleanup: unavailable,
    runCleanups: async () => undefined,
    getReply: <K extends RequestKind>(
      payload: Extract<Outbound<"server">, { kind: K }>,
    ) => lastValueFrom(protocol.getReply$(payload)),
    waitForMessage: unavailable,
    waitForSomeMessages: unavailable,
    waitForAllMessages: unavailable,
    waitForKind: unavailable,
  };
  return { ctx, logs, warnings };
};
