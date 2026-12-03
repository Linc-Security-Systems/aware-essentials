/**
 * P R I M I T I V E S
 * These are the basic building blocks used throughout the API type definitions.
 * Funactionally, product components compare schema attribute types to these primitives - by reference equality - to provide custom handling
 * for common data types. We're not talking about int, string and that, we're talking about
 * domain-specific types like DeviceId, PresetId, Duration, URL, etc.
 */

import { z } from 'zod';
import {
  sAnyDeviceSpecs,
  sForeignDeviceInfo,
  sPresetDto,
} from './objects/device';

export const sDeviceId = z.string().nonempty();
export const sPresetId = z.string().nonempty();
export const sDeviceEvent = z.record(z.string(), z.unknown());
export const sPersonId = z.string().nonempty();
export const sPersonTypeId = z.string().nonempty();
export const sZoneId = z.string().nonempty();
export const sMacroId = z.string().nonempty();
export const sSecurityLevelId = z.uuid();
/** Stands for "no security level is active" where a level reference must not be null. */
export const NO_SECURITY_LEVEL = 'none' as const;
/** A security level id, or NO_SECURITY_LEVEL when no level is active. */
export const sSecurityLevelRef = z.union([
  sSecurityLevelId,
  z.literal(NO_SECURITY_LEVEL),
]);
export type SecurityLevelRef = z.infer<typeof sSecurityLevelRef>;
export const sUserId = z.string().nonempty();

export const sWorldObjectId = z.string().nonempty();

export const sIoInputSlotId = z.string().nonempty();

export type IoInputSlotId = z.infer<typeof sIoInputSlotId>;

export const sIoOutputSlotId = z.string().nonempty();

export type IoOutputSlotId = z.infer<typeof sIoOutputSlotId>;

// general
export const sDuration = z.number().min(0).describe('Duration in milliseconds');
export const sUrl = z.string().url().describe('A valid URL');

export const sFileResponse = z
  .object({
    mimeType: z.string().nonempty(),
    data: z.string().nonempty(),
  })
  .nullable();

export const sAgentDeviceInfo = z.intersection(
  sForeignDeviceInfo.merge(
    z.object({
      presets: z.array(sPresetDto),
    }),
  ),
  sAnyDeviceSpecs,
);

export type AgentDeviceInfo = z.infer<typeof sAgentDeviceInfo>;

export const sForeignDeviceId = z.tuple([
  z.string().nonempty().describe('Foreign system identifier'),
  z.string().nonempty().describe('Device identifier in foreign system'),
]);

// a pointer to a device, can be local device id, foreign device info, or full device info for agents
export const sDeviceParam = sDeviceId.or(sAgentDeviceInfo).or(sForeignDeviceId);

export type DeviceParam = z.infer<typeof sDeviceParam>;

/**
 * A device a request names: its id, or its stable identity `[provider, foreignRef]`.
 * The pair lets one request name a device it adds, whose id the server assigns.
 */
export const sDeviceRef = sDeviceId.or(sForeignDeviceId);

export type DeviceRef = z.infer<typeof sDeviceRef>;

export const sStreamId = z.string().nonempty();

export type StreamId = z.infer<typeof sStreamId>;

/**
 * A stream of the camera, or one of its sensors. If the camera has a stream
 * with this id, it is that stream (and, for recording and media, the sensor it
 * belongs to); otherwise it is the sensor with this id.
 */
export const sStreamOrSensorId = z
  .string()
  .nonempty()
  .describe('A stream of the camera, or one of its sensors');

/** The id the platform gives a recorder storage. */
export const sStorageId = z.string().nonempty();

export const sNotificationSeverity = z.enum(['info', 'warning', 'critical']);

export type NotificationSeverity = z.infer<typeof sNotificationSeverity>;

export const sCameraPresetInfo = z.object({
  name: z.string().nonempty(),
  isDefault: z.boolean(),
  values: z.unknown(),
});

export type CameraPresetInfo = z.infer<typeof sCameraPresetInfo>;

export const sCallState = z.enum([
  'connecting',
  'connected',
  'ringing',
  'terminated',
]);

export const sCallDirection = z.enum(['incoming', 'outgoing']);

export const sSpeed = z.object({
  value: z.number().min(0),
  unit: z.enum(['m/s', 'km/h', 'mph', 'knots']),
});

export type Speed = z.infer<typeof sSpeed>;
