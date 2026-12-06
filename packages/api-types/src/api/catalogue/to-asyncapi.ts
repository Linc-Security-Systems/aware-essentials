import { z } from 'zod';
import { Catalogue, CatalogueMessage, CatalogueOperation } from './types';

type Json = Record<string, unknown>;

// literal-valued properties that select the shape of a union branch
const DISCRIMINATORS = ['command', 'kind', 'event'];

// AsyncAPI keys allow only these characters
const toKey = (name: string) => name.replace(/[^A-Za-z0-9._-]/g, '_');

const constOf = (schema: Json, prop: string): string | undefined => {
  const p = (schema.properties as Json | undefined)?.[prop] as Json | undefined;
  if (p && typeof p.const === 'string') return p.const;
  if (Array.isArray(schema.allOf)) {
    for (const member of schema.allOf) {
      const c = constOf(member as Json, prop);
      if (c !== undefined) return c;
    }
  }
  return undefined;
};

// zod never emits `discriminator`; add it, and title each branch with its
// selector value so renderers list branches by name
const annotateUnions = (node: unknown): void => {
  if (Array.isArray(node)) {
    node.forEach(annotateUnions);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const schema = node as Json;
  for (const key of ['oneOf', 'anyOf']) {
    const branches = schema[key];
    if (!Array.isArray(branches) || branches.length < 2) continue;
    const prop = DISCRIMINATORS.find((p) =>
      branches.every((b) => constOf(b as Json, p) !== undefined),
    );
    if (!prop) continue;
    schema.discriminator = prop;
    for (const b of branches as Json[]) b.title ??= constOf(b, prop);
  }
  Object.values(schema).forEach(annotateUnions);
};

export const toJsonSchema = (schema: z.ZodType): Json => {
  // io 'input': the shape a sender must produce. It also leaves out
  // `additionalProperties: false`, which would make every `.and()`
  // unsatisfiable and every `z.object({})` placeholder reject real data.
  const json = z.toJSONSchema(schema, {
    io: 'input',
    target: 'draft-7',
    unrepresentable: 'any',
  }) as Json;
  delete json.$schema;
  // a local $ref would resolve against the AsyncAPI document, not the schema
  if (JSON.stringify(json).includes('"$ref"')) {
    throw new Error('Schema contains $ref; inline it before documenting it');
  }
  annotateUnions(json);
  return json;
};

const UNTYPED: Json = {
  description: 'No schema yet; see the message description.',
};

const RECIPIENTS = {
  all: 'Sent to all connected clients.',
  requester: 'Sent to the client that made the request.',
  subscribers: 'Sent to clients subscribed to it.',
} as const;

const joinText = (...parts: (string | undefined)[]) =>
  parts.filter(Boolean).join('\n\n') || undefined;

const toMessage = (m: CatalogueMessage): Json => {
  for (const example of m.examples ?? []) {
    if (!m.payload) throw new Error(`${m.name}: examples need a payload`);
    const result = m.payload.safeParse(example);
    if (!result.success) {
      throw new Error(`${m.name}: example fails its schema: ${result.error}`);
    }
  }
  return {
    name: m.name,
    title: m.name,
    summary: m.summary,
    description: m.description,
    contentType: 'application/json',
    payload: m.payload ? toJsonSchema(m.payload) : UNTYPED,
    correlationId: m.correlation && {
      location: `$message.payload#${m.correlation}`,
    },
    examples: m.examples?.map((payload) => ({ payload })),
  };
};

const messageRef = (c: Catalogue, channel: string, m: CatalogueMessage) => {
  if (!c.channels[channel]?.messages.includes(m)) {
    throw new Error(`${m.name} is not a message of channel ${channel}`);
  }
  return { $ref: `#/channels/${channel}/messages/${toKey(m.name)}` };
};

const toOperation = (c: Catalogue, op: CatalogueOperation): Json => ({
  action: op.action,
  channel: { $ref: `#/channels/${op.channel}` },
  title: op.title,
  description: joinText(
    op.description,
    op.recipients && RECIPIENTS[op.recipients],
  ),
  messages: op.messages.map((m) => messageRef(c, op.channel, m)),
  tags: [{ name: op.tag }],
  reply: op.reply && {
    channel: { $ref: `#/channels/${op.reply.channel}` },
    messages: op.reply.messages.map((m) => messageRef(c, op.reply!.channel, m)),
  },
  bindings: op.mqtt && {
    mqtt: { ...op.mqtt, bindingVersion: '0.2.0' },
  },
});

const byName = (a: CatalogueMessage, b: CatalogueMessage) =>
  a.name.localeCompare(b.name);

// by tag, then what the platform receives before what it sends, then by name
const sortOperations = (c: Catalogue) => {
  const tagOrder = Object.keys(c.tags);
  const firstName = (op: CatalogueOperation) =>
    [...op.messages].sort(byName)[0]?.name ?? '';
  return Object.entries(c.operations).sort(
    ([, a], [, b]) =>
      tagOrder.indexOf(a.tag) - tagOrder.indexOf(b.tag) ||
      (a.action === b.action ? 0 : a.action === 'receive' ? -1 : 1) ||
      firstName(a).localeCompare(firstName(b)),
  );
};

// drops undefined values so the document has no empty keys
const clean = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

export const toAsyncApi = (c: Catalogue, version: string): Json => {
  for (const [key, op] of Object.entries(c.operations)) {
    if (!(op.tag in c.tags)) throw new Error(`${key}: unknown tag ${op.tag}`);
  }
  return clean({
    asyncapi: '3.1.0',
    info: {
      title: c.title,
      version,
      description: c.description,
      tags: Object.entries(c.tags).map(([name, description]) => ({
        name,
        description,
      })),
    },
    defaultContentType: 'application/json',
    servers: c.servers,
    channels: Object.fromEntries(
      Object.entries(c.channels).map(([key, ch]) => [
        key,
        {
          address: ch.address,
          title: ch.title,
          description: ch.description,
          parameters: ch.parameters,
          messages: Object.fromEntries(
            [...ch.messages]
              .sort(byName)
              .map((m) => [toKey(m.name), toMessage(m)]),
          ),
        },
      ]),
    ),
    operations: Object.fromEntries(
      sortOperations(c).map(([key, op]) => [key, toOperation(c, op)]),
    ),
  }) as Json;
};
