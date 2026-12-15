# Agent protocol

Agents connect to the aware platform over a WebSocket and exchange the messages defined in [protocol.ts](protocol.ts). Every message carries the envelope `{ version, id, from, on }`; the protocol version is `2`.

This document covers the integration model: identity, registration, endpoints, capability claims and health. Message shapes are in `protocol.ts`.

## Identity

An agent serves one integration instance (e.g. one Paxton NET2 environment). Its identity is the namespace of every device it discovers: devices are identified by the pair `(provider, foreignRef)`, and `provider` is that namespace.

- **Agents that register an `instance`:** the namespace is the agent ID (`from`). They send `providers: {}`.
- **Legacy agents (no `instance`):** if `providers` has a single key, that key is the namespace and overrides the agent ID. E.g. an agent connecting as `paxton-agent` with `providers: { paxton: … }` owns the `paxton` namespace.

The namespace must stay stable for the life of the deployment. Changing it gives every device of the agent a new identity: they are discovered again as new devices. To run a second environment of the same technology, deploy a second agent with its own agent ID.

Every message that carries `provider` (`start`, `stop`, `state`, `event`, `invalidate-capabilities`, discovery, access sync) carries the agent's namespace.

The platform may bind an API key to a namespace; an agent using that key is accepted only for that namespace. Several keys can be bound to the same namespace, so a key can be rotated (issue a new one, redeploy, revoke the old one) without changing the namespace.

## Registration

`register` describes the agent once per connection.

- `providers`: legacy map of provider → config specs. `{}` when `instance` is present.
- `instance`: `{ kind, title, configSchema, configDefault, configFormUiHints?, endpoints }`.
  - `kind` is the technology (e.g. `paxton`); several instances can share a kind.
  - The config fields have the same meaning as in a legacy provider entry.
- `accessControlProviders`: unchanged, keyed by the namespace.

Endpoints and claims live exactly as long as the registration. When the agent disconnects they are gone; to change them, the agent registers again.

## Endpoints

An endpoint is something the agent relies on to serve capabilities: a server, a broker, an API, an event stream. Each declared endpoint is `{ id, dependsOn, claims }`.

- `dependsOn` lists the declared endpoints this one requires. An endpoint is usable only if **all** of them are. An empty list means it depends only on the agent connection.
- The agent connection is an implicit endpoint added by the platform; agents never declare it and cannot claim capabilities on it. Its health is decided by the platform (the agent is connected or not).
- The declared endpoints form a directed acyclic graph: IDs are unique, `dependsOn` references declared endpoints only, and there are no cycles. A registration that breaks these rules is rejected.

Declare an endpoint per channel that can fail on its own. E.g. an integration that receives events over MQTT and runs commands over HTTP declares both, so that when MQTT is down its events and state are known to be unavailable while commands still work. An item that needs both channels belongs to an endpoint that depends on both.

## Capability claims

Each endpoint claims the capabilities that depend on it: `{ filter, commands?, queries?, events?, stateProps? }`.

- `filter` selects devices: `deviceTypes?`, `provider?` (a namespace), `facets?` (providerMetadata keys that must all be present on the device). An omitted filter field does not restrict; in particular an omitted `provider` matches every namespace.
- The lists name the items claimed for the matching devices. An omitted list means none; there is no wildcard.
- One device item (a command, query, event or state prop) is served by one endpoint only. Where claims overlap, the platform resolves each item separately: the most specific filter wins the items it claims, and the other items fall to a less specific claim that offers them. A conflict that cannot be resolved this way is refused and reported.

## Device capabilities

Claims address devices through filters. What an individual device supports is asked per device:

1. The agent sends `invalidate-capabilities` `{ provider, foreignRef }` when a device's capabilities may have changed.
2. The platform sends `get-capabilities` `{ device: { provider, foreignRef, providerMetadata } }`.
3. The agent answers `get-capabilities-rs` `{ commands, queries, events, stateProps }`: the items this device supports.

An item is fulfilled only when both hold: an endpoint claims it and the device supports it. The `get-capabilities` answer is the authority on what a device supports.

## Health and availability

A device is conceptually an endpoint too: the last link to the hardware. `endpoint-health` reports the health of either kind, and has no response:

- a declared endpoint: `{ endpointId, healthy }`;
- a device: `{ provider, foreignRef, healthy }`, e.g. a door controller going offline. Devices are not declared as endpoints, and `connected` is not claimed as a state prop: a device doesn't "support" being connected.

Health is undefined until first reported. An agent with no per-device link concept reports its devices healthy.

A device behind another device (e.g. a reader on its door controller) gets its health from the agent: the agent reports the controller's health for the reader too.

Two views are derived from these facts:

- An item is **available** when its claiming endpoint and every endpoint it depends on (directly or indirectly) are healthy, and the device's own health is healthy. A device that reports itself unhealthy serves nothing. E.g. a door's `door.release` stays available while the event poll is down, as long as the API is healthy.
- A device is **connected** when its own health is healthy and every endpoint serving it (claiming any of its items), with everything those depend on, is healthy. This is the plain yes/no for badges and the like. Item availability is never derived from it.

Access control sync is not a claimed item. It isn't gated by endpoint health or by device connectedness: e.g. syncing permissions for an offline door is valid when the server stores them.

Events carry the timestamp of their origin (`eventTimestamp`). An event delivered late, e.g. replayed after a polling outage, is not an availability concern.

Legacy agents keep reporting `connected` through `state`; the platform reads it as the device's own health.

## Messages added for this model

| Message | Direction | Response |
|---|---|---|
| `register` (`instance`) | agent → platform | `register-rs` |
| `endpoint-health` | agent → platform | none |
| `invalidate-capabilities` | agent → platform | none |
| `get-capabilities` | platform → agent | `get-capabilities-rs` |

All other messages are unchanged. Agents that don't register an `instance` keep working as before.
