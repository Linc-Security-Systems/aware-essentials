import { z } from 'zod';
import {
  sProviderMetadata,
  sDeviceRelationSide,
  sDeviceType,
  sEventDescription,
  sDeviceRelationDto,
  DeviceType,
  sEventVariantDescription,
  sDeviceDto,
  sChangeset,
  sRelationDeltaDto,
} from '../../objects';
import { sDeviceRef } from '../../primitives';

export const sAddDeviceRequest = z.object({
  name: z.string().nonempty(),
  foreignRef: z.string().nonempty(),
  notes: z.string().nullable(),
  provider: z.string().nonempty(),
  providerMetadata: sProviderMetadata,
  tags: z.array(z.string().nonempty()),
  relations: z.array(sDeviceRelationSide),
  type: sDeviceType,
  specs: z.object({}).catchall(z.unknown()).optional(),
  displaySettings: z.record(z.string(), z.unknown()).optional(),
});

export const sUpdateDeviceRequest = z.object({
  id: z.string().nonempty(),
  name: z.string().optional(),
  notes: z.string().nullable().optional(),
  providerMetadata: z.object({}).catchall(z.unknown()).optional(),
  displaySettings: z.record(z.string(), z.unknown()).optional(),
  specs: z.object({}).catchall(z.unknown()).optional(),
  tags: z.array(z.string()).optional(),
  relations: z.array(sDeviceRelationSide).optional(),
  enabled: z.boolean().optional(),
});

/** Relations of a changeset go in its `relations` list, never under a device. */
const sNoDeviceRelations = z
  .never({ error: 'Relations go in the top-level relations list' })
  .optional();

/** A relation delta whose ends are device references. */
export const sApplyRelationDelta = z.object({
  relation: sDeviceRelationDto.extend({
    leftId: sDeviceRef,
    rightId: sDeviceRef,
  }),
  action: sRelationDeltaDto.shape.action,
});

/**
 * A set of device changes applied as one changeset: PUT /devices/changes.
 * Validated, planned and committed as one; 202 with the changeset while it
 * is being applied, 409 if any touched device is held by a pending one.
 *
 * Every device it names is a reference: an id, or `[provider, foreignRef]`.
 * References resolve against existing devices plus the ones it adds, so one
 * request can add devices and relate them. One that matches nothing refuses
 * the request.
 */
export const sApplyDeviceChangesRequest = z.object({
  /** No id: the server assigns one. Named elsewhere in the request by `[provider, foreignRef]`. */
  added: z.array(
    sAddDeviceRequest.omit({ relations: true }).extend({
      relations: sNoDeviceRelations,
    }),
  ),
  updated: z.array(
    sUpdateDeviceRequest.omit({ relations: true }).extend({
      id: sDeviceRef,
      relations: sNoDeviceRelations,
    }),
  ),
  removed: z.array(sDeviceRef),
  relations: z.array(sApplyRelationDelta),
});

export const sOverrideDeviceSpecsRequest = z.object({
  id: z.string(),
  specs: z.object({}).catchall(z.unknown()),
  specUpdates: z
    .array(z.object({ path: z.string(), value: z.unknown() }))
    .optional(),
});

export const sAddDevicePresetRequest = z.object({
  name: z.string().nonempty(),
  params: z.object({}).catchall(z.unknown()),
  assignedRef: z.string().nullable(),
  isDefault: z.boolean(),
  deviceId: z.string().nonempty(),
});

export const sUpdateDevicePresetRequest = z.object({
  name: z.string().optional(),
  isDefault: z.boolean().optional(),
  assignedRef: z.string().nullable().optional(),
  deviceId: z.string().nonempty(),
  presetId: z.string().nonempty(),
});

export const sRemoveDevicePresetRequest = z.object({
  deviceId: z.string().nonempty(),
  presetId: z.string().nonempty(),
});

export const sGetEventCatalogResponse = z.array(sEventDescription);

export const sSetUnsetRelationRequest = sDeviceRelationDto;

export type AddDeviceRequest = z.infer<typeof sAddDeviceRequest>;

export type UpdateDeviceRequest = z.infer<typeof sUpdateDeviceRequest>;

export type ApplyDeviceChangesRequest = z.infer<
  typeof sApplyDeviceChangesRequest
>;

export type ApplyRelationDelta = z.infer<typeof sApplyRelationDelta>;

export type OverrideDeviceSpecsRequest = z.infer<
  typeof sOverrideDeviceSpecsRequest
>;

export type AddDevicePresetRequest = z.infer<typeof sAddDevicePresetRequest>;

export type UpdateDevicePresetRequest = z.infer<
  typeof sUpdateDevicePresetRequest
>;

export type RemoveDevicePresetRequest = z.infer<
  typeof sRemoveDevicePresetRequest
>;

export type SetUnsetDeviceRelationRequest = z.infer<
  typeof sSetUnsetRelationRequest
>;

export type DeviceSearchCriteria = {
  type: DeviceType;
};

export type EventVariantDescription = z.infer<typeof sEventVariantDescription>;

export type GetEventCatalogResponse = z.infer<typeof sGetEventCatalogResponse>;

/** The 202 body of a device write that is being applied. */
export const sPendingDeviceWrite = z.object({
  device: sDeviceDto.nullable(), // import sDeviceDto from the device schemas
  changeset: sChangeset,
});

export type PendingDeviceWrite = z.infer<typeof sPendingDeviceWrite>;
