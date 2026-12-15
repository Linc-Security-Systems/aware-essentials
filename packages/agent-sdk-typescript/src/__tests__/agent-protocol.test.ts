import { describe, it, expect } from 'vitest';
import { delay, filter, lastValueFrom } from 'rxjs';
import { FromAgent, FromServer, Message } from '@awarevue/api-types';
import { AgentProtocol } from '../agent-protocol';
import { AgentError } from '../agent-error';
import { AGENT_PROTOCOL_VERSION } from '../constants';
import { createTransportPair } from './in-memory-transport';

type AgentMsg = Message<FromAgent>;
type ServerMsg = Message<FromServer>;

/** A server protocol whose peer answers every request with `error-rs` */
const refusingPeer = (code?: 'NOT_SUPPORTED' | 'TIMEOUT') => {
  const [agentSide, serverSide] = createTransportPair<ServerMsg, AgentMsg>();
  agentSide.messages$
    .pipe(
      filter((m) => m.kind === 'get-capabilities'),
      // a real transport is asynchronous; getReply$ listens after sending
      delay(0),
    )
    .subscribe((m) =>
      agentSide.send({
        kind: 'error-rs',
        requestId: m.id,
        error: 'nope',
        code,
        id: 'agent-1',
        from: 'agent',
        version: AGENT_PROTOCOL_VERSION,
        on: Date.now(),
      }),
    );
  return new AgentProtocol<'server'>(serverSide, { id: 'server' });
};

const getCapabilities = (protocol: AgentProtocol<'server'>) =>
  lastValueFrom(
    protocol.getReply$({
      kind: 'get-capabilities',
      device: { provider: 'acme', foreignRef: 'door-1', providerMetadata: {} },
    }),
  );

describe('AgentProtocol.getReply$ errors', () => {
  it('keeps the error code of error-rs', async () => {
    const error = await getCapabilities(refusingPeer('NOT_SUPPORTED')).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(AgentError);
    expect(error).toMatchObject({
      code: 'NOT_SUPPORTED',
      message: 'Server failed to process message get-capabilities: nope',
    });
  });

  it('throws a plain Error, as before, when error-rs has no code', async () => {
    const error = await getCapabilities(refusingPeer()).catch(
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(AgentError);
    expect(error).toMatchObject({
      message: 'Server failed to process message get-capabilities: nope',
    });
  });
});
