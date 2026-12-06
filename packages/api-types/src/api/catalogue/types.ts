import { z } from 'zod';

// The message catalogue: every message one interface carries, described once.
// AsyncAPI documents are generated from it (see to-asyncapi.ts); never edit
// the generated documents by hand.
//
// Directions are from the platform's point of view: `receive` means a client
// (UI, agent, partner system) sends it to the platform, `send` means the
// platform sends it out.

export interface CatalogueMessage {
  // name as it appears on the wire (e.g. the app WS `event`), or a readable
  // name where the wire has none (e.g. MQTT)
  name: string;
  summary: string;
  description?: string;
  // null = no schema yet; documented as untyped
  payload: z.ZodType | null;
  // JSON pointer inside the payload to the field that pairs a request with
  // its reply, e.g. '/data/requestId'
  correlation?: string;
  // must pass `payload`; checked on generation
  examples?: unknown[];
}

export interface CatalogueParameter {
  description: string;
  default?: string;
}

export interface CatalogueChannel {
  // `{name}` placeholders are parameters
  address: string;
  title: string;
  description?: string;
  parameters?: Record<string, CatalogueParameter>;
  messages: CatalogueMessage[];
}

export type CatalogueRecipients = 'all' | 'requester' | 'subscribers';

export interface CatalogueOperation {
  action: 'send' | 'receive';
  // key of the channel in `Catalogue.channels`
  channel: string;
  // messages of that channel this operation carries
  messages: CatalogueMessage[];
  title: string;
  description?: string;
  // key of a tag in `Catalogue.tags`
  tag: string;
  // who receives a message the platform sends (WS only)
  recipients?: CatalogueRecipients;
  reply?: { channel: string; messages: CatalogueMessage[] };
  mqtt?: { qos: 0 | 1 | 2; retain: boolean };
}

export interface CatalogueServer {
  host: string;
  protocol: 'ws' | 'wss' | 'mqtt' | 'mqtts';
  pathname?: string;
  description?: string;
  variables?: Record<string, { description: string; default?: string }>;
}

export interface Catalogue {
  // file name of the generated document
  id: string;
  title: string;
  description: string;
  servers: Record<string, CatalogueServer>;
  // in display order
  tags: Record<string, string>;
  channels: Record<string, CatalogueChannel>;
  operations: Record<string, CatalogueOperation>;
}
