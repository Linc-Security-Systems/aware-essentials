import { z } from 'zod';
import { commandSchemas } from '../commands';
import { eventSchemaByKind } from '../events';
import { sMqttInboundEvent, sMqttInboundStateUpdate } from '../mqtt';
import { Catalogue, CatalogueMessage, CatalogueParameter } from './types';

// The MQTT gateway as implemented in aware-api `src/mqtt-gateway`.

const anyOf = (schemas: Record<string, z.ZodType>) =>
  z.union(Object.values(schemas) as [z.ZodType, ...z.ZodType[]]);

// The gateway validates in two steps: the envelope, then the command or
// event against its own schema. These describe both steps as one payload.
// Every command schema is `{command, params}`, so it covers the envelope.
const sInboundCommandPayload = anyOf(commandSchemas);
const sInboundEventPayload = sMqttInboundEvent.extend({
  event: anyOf(eventSchemaByKind).describe(
    'A device event; its `kind` selects the shape',
  ),
});

const root: CatalogueParameter = {
  description:
    'The configured root topic (`mqttRootTopic`). Must be a single topic level: inbound topics are parsed by position.',
  default: 'aware',
};

const provider: CatalogueParameter = {
  description:
    'The provider the device belongs to. With `foreignRef`, it identifies the device.',
};

const foreignRef: CatalogueParameter = {
  description:
    "The device's reference within its provider. Must be a single topic level: anything after it is ignored.",
};

const params = { root, provider, foreignRef };

const stateOut: CatalogueMessage = {
  name: 'state',
  summary: "A device's full state, after every change",
  description: [
    'Fields:',
    '- `deviceId`: `[provider, foreignRef]`',
    '- `deviceName`: the device name',
    "- `state`: the device's full state; its shape depends on the device type",
  ].join('\n'),
  payload: null,
};

const eventOut: CatalogueMessage = {
  name: 'event',
  summary: 'A device event, as the platform recorded it',
  description: [
    'Fields:',
    '- `id`, `timestamp` (ms since epoch), `deviceId` (platform device id), `observedBy` (optional)',
    '- `kind` and the fields of that event kind',
    '- `deviceName`: the device name',
  ].join('\n'),
  payload: null,
};

const stateIn: CatalogueMessage = {
  name: 'state-update',
  summary: "Changes to a device's state",
  description:
    '`mergeProps` are merged into the current state; `removeProps` are removed from it.',
  payload: sMqttInboundStateUpdate,
  examples: [{ timestamp: 1764979200000, mergeProps: { locked: true } }],
};

const eventIn: CatalogueMessage = {
  name: 'device-event',
  summary: 'An event that happened on a device',
  description:
    'Events whose `kind` is not a known device event kind, or that do not match its shape, are dropped.',
  payload: sInboundEventPayload,
  examples: [
    {
      eventTimestamp: 1764979200000,
      eventForeignRef: 'evt-1042',
      event: { kind: 'door-opened' },
    },
  ],
};

const commandIn: CatalogueMessage = {
  name: 'command',
  summary: 'A command to run on a device',
  description:
    'Runs with the platform system identity. There is no reply: unknown devices, unknown commands and invalid parameters are logged and dropped.',
  payload: sInboundCommandPayload,
  examples: [{ command: 'door.unlock', params: {} }],
};

export const mqttCatalogue: Catalogue = {
  id: 'mqtt',
  title: 'Aware MQTT gateway',
  description: [
    'The platform publishes device state and events to an MQTT broker, and takes state, events and commands for devices from it.',
    '',
    'Payloads are JSON. Topics the platform publishes and topics it reads have different layouts.',
  ].join('\n'),
  servers: {
    broker: {
      host: '{host}:{port}',
      protocol: 'mqtt',
      description: 'The broker configured for the deployment (`mqttBroker`).',
      variables: {
        host: { description: 'Broker host' },
        port: { description: 'Broker port', default: '1883' },
      },
    },
  },
  tags: {
    state: 'Device state',
    events: 'Device events',
    commands: 'Device commands',
  },
  channels: {
    stateOut: {
      address: '{root}/state/{provider}/{foreignRef}',
      title: 'Device state (published)',
      parameters: params,
      messages: [stateOut],
    },
    eventsOut: {
      address: '{root}/events/{provider}/{foreignRef}',
      title: 'Device events (published)',
      parameters: params,
      messages: [eventOut],
    },
    stateIn: {
      address: '{root}/providers/{provider}/state/{foreignRef}',
      title: 'Device state (read)',
      parameters: params,
      messages: [stateIn],
    },
    eventsIn: {
      address: '{root}/providers/{provider}/events/{foreignRef}',
      title: 'Device events (read)',
      parameters: params,
      messages: [eventIn],
    },
    commandsIn: {
      address: '{root}/providers/{provider}/commands/{foreignRef}',
      title: 'Device commands (read)',
      parameters: params,
      messages: [commandIn],
    },
  },
  operations: {
    publishState: {
      action: 'send',
      channel: 'stateOut',
      messages: [stateOut],
      title: 'Publish device state',
      description: 'Retained, so a new subscriber gets the current state.',
      tag: 'state',
      mqtt: { qos: 0, retain: true },
    },
    publishEvent: {
      action: 'send',
      channel: 'eventsOut',
      messages: [eventOut],
      title: 'Publish device event',
      description:
        "Retained, so a new subscriber gets the device's last event.",
      tag: 'events',
      mqtt: { qos: 0, retain: true },
    },
    readState: {
      action: 'receive',
      channel: 'stateIn',
      messages: [stateIn],
      title: 'Update device state',
      tag: 'state',
    },
    readEvent: {
      action: 'receive',
      channel: 'eventsIn',
      messages: [eventIn],
      title: 'Report device event',
      tag: 'events',
    },
    readCommand: {
      action: 'receive',
      channel: 'commandsIn',
      messages: [commandIn],
      title: 'Run device command',
      tag: 'commands',
    },
  },
};
