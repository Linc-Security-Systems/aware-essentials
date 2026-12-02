import { z } from 'zod';
import { sAiCapability } from './camera';

export const sDeviceRelationKind = z.enum([
  'attachedTo',
  'parent',
  'child',
  'holds',
  'isHeldBy',
  'observes',
  'isObservedBy',
  'sendsInputTo',
  'receivesInputFrom',
  'sendsOutputTo',
  'receivesOutputFrom',
  'unlocks',
  'isUnlockedBy',
  'controls',
  'isControlledBy',
  'records',
  'isRecordedBy',
  'reads',
  'isReadBy',
  'isIngestedBy',
  'ingests',
  /**
   * The self relation: a device's relation to itself, and the only kind that
   * may have both ends on one device. Its data is the device's desired
   * whole-device configuration, shaped by the device's type (see
   * `deviceConfigSchema` in any-device.ts).
   */
  'is',
]);

/**
 * `kind === 'is'` if and only if `leftId === rightId`. Enforced by the
 * server (and a database constraint); not expressed here because the
 * relation as seen from one side (`sDeviceRelationSide`) does not know its
 * owner's id.
 */
export const sDeviceRelationDto = z
  .object({
    leftId: z.string(),
    rightId: z.string(),
    kind: sDeviceRelationKind,
  })
  .catchall(z.unknown());

export const sDeviceRelationSide = z
  .object({
    id: z.string(),
    kind: sDeviceRelationKind,
  })
  .catchall(z.unknown());

export type DeviceRelationKind = z.infer<typeof sDeviceRelationKind>;

export const relationKinds: Record<DeviceRelationKind, DeviceRelationKind> = {
  attachedTo: 'attachedTo',
  parent: 'parent',
  child: 'child',
  holds: 'holds',
  isHeldBy: 'isHeldBy',
  observes: 'observes',
  isObservedBy: 'isObservedBy',
  sendsInputTo: 'sendsInputTo',
  receivesInputFrom: 'receivesInputFrom',
  sendsOutputTo: 'sendsOutputTo',
  receivesOutputFrom: 'receivesOutputFrom',
  unlocks: 'unlocks',
  isUnlockedBy: 'isUnlockedBy',
  controls: 'controls',
  isControlledBy: 'isControlledBy',
  records: 'records',
  isRecordedBy: 'isRecordedBy',
  reads: 'reads',
  isReadBy: 'isReadBy',
  ingests: 'ingests',
  isIngestedBy: 'isIngestedBy',
  is: 'is',
};

export const inverseRelationKinds: Record<
  DeviceRelationKind,
  DeviceRelationKind
> = {
  attachedTo: 'attachedTo',
  parent: 'child',
  child: 'parent',
  holds: 'isHeldBy',
  isHeldBy: 'holds',
  observes: 'isObservedBy',
  isObservedBy: 'observes',
  sendsInputTo: 'receivesInputFrom',
  receivesInputFrom: 'sendsInputTo',
  sendsOutputTo: 'receivesOutputFrom',
  receivesOutputFrom: 'sendsOutputTo',
  unlocks: 'isUnlockedBy',
  isUnlockedBy: 'unlocks',
  controls: 'isControlledBy',
  isControlledBy: 'controls',
  records: 'isRecordedBy',
  isRecordedBy: 'records',
  reads: 'isReadBy',
  isReadBy: 'reads',
  ingests: 'isIngestedBy',
  isIngestedBy: 'ingests',
  is: 'is',
};

export type DeviceRelationDto = z.infer<typeof sDeviceRelationDto>;

export type DeviceRelationSide = z.infer<typeof sDeviceRelationSide>;

// RECORDING RELATION DATA

/** How one sensor of the camera is recorded. */
export const sSensorRecorderSettings = z.object({
  /** The sensor's stream that is recorded. */
  recordingStreamId: z.string().nonempty(),
  /** The sensor's stream thumbnails are taken from. Absent: the recorded stream. */
  thumbnailsStreamId: z.string().nonempty().optional(),
  /** The sensor's stream motion stats are taken from. Absent: the recorded stream. */
  motionStreamId: z.string().nonempty().optional(),
  retentionHours: z.number().int().positive().optional(),
  prebufferSeconds: z.number().int().nonnegative().optional(),
  /**
   * Whether we WANT this sensor recorded. Absent means true. Set by the
   * camera's start-recording and stop-recording commands as well as by
   * configuration; the recorder's own `isRecording` state says whether it
   * actually is.
   */
  enabled: z.boolean().optional(),
  /**
   * The recorder storage this sensor records into: footage, thumbnails and
   * motion stats kept together. Its id is given by the platform; the recorder
   * keeps the storage under it. It stays when `enabled` is false, so
   * recording again continues the same history. Absent when the recorder
   * does not keep storages the platform names.
   */
  storageId: z.string().nonempty().optional(),
});

/**
 * Keyed by the camera's sensor id: one entry per recorded sensor. A camera
 * whose sensors are unmanaged has one, `DEFAULT_SENSOR_ID`.
 */
export const sRecordingRelationData = z.object({
  sensors: z.record(z.string(), sSensorRecorderSettings),
});

export type SensorRecorderSettings = z.infer<typeof sSensorRecorderSettings>;

export type RecordingRelationData = z.infer<typeof sRecordingRelationData>;

// AI INFERENCE RELATION DATA

// --- motion detection module ---

export const sAiInferenceRelationData = z.object({
  capabilities: sAiCapability.array(),
});

export type AiInferenceRelationData = z.infer<typeof sAiInferenceRelationData>;

// IO BOARD CONNECTIONS RELATION DATA

export const sIoBoardRelationData = z.object({
  slots: z.record(z.string(), z.string()),
  invertedSlots: z.array(z.string()),
});

export type IoBoardRelationData = z.infer<typeof sIoBoardRelationData>;

const sEmptyRelationData = z.object({});

/** Compile-time map: relation kind → data type. */
export interface DeviceRelationDataMap {
  records: RecordingRelationData;
  isRecordedBy: RecordingRelationData;
  sendsInputTo: IoBoardRelationData;
  receivesInputFrom: IoBoardRelationData;
  sendsOutputTo: IoBoardRelationData;
  receivesOutputFrom: IoBoardRelationData;
  attachedTo: Record<string, never>;
  parent: Record<string, never>;
  child: Record<string, never>;
  holds: Record<string, never>;
  isHeldBy: Record<string, never>;
  observes: Record<string, never>;
  isObservedBy: Record<string, never>;
  unlocks: Record<string, never>;
  isUnlockedBy: Record<string, never>;
  controls: Record<string, never>;
  isControlledBy: Record<string, never>;
  reads: Record<string, never>;
  isReadBy: Record<string, never>;
  ingests: AiInferenceRelationData;
  isIngestedBy: AiInferenceRelationData;
  /**
   * Shaped by the owning device's type, which a kind-keyed map cannot know:
   * `DeviceConfigMap[T]` is the precise type and `deviceConfigSchema(type)`
   * the schema to validate with (any-device.ts).
   */
  is: Record<string, unknown>;
}

/** Runtime map: relation kind → Zod schema for its data. */
export const sDeviceRelationDataMap: {
  [K in DeviceRelationKind]: z.ZodType<DeviceRelationDataMap[K]>;
} = {
  records: sRecordingRelationData,
  isRecordedBy: sRecordingRelationData,
  sendsInputTo: sIoBoardRelationData,
  receivesInputFrom: sIoBoardRelationData,
  sendsOutputTo: sIoBoardRelationData,
  receivesOutputFrom: sIoBoardRelationData,
  attachedTo: sEmptyRelationData,
  parent: sEmptyRelationData,
  child: sEmptyRelationData,
  holds: sEmptyRelationData,
  isHeldBy: sEmptyRelationData,
  observes: sEmptyRelationData,
  isObservedBy: sEmptyRelationData,
  unlocks: sEmptyRelationData,
  isUnlockedBy: sEmptyRelationData,
  controls: sEmptyRelationData,
  isControlledBy: sEmptyRelationData,
  reads: sEmptyRelationData,
  isReadBy: sEmptyRelationData,
  ingests: sAiInferenceRelationData,
  isIngestedBy: sAiInferenceRelationData,
  // Validate with deviceConfigSchema(device.type) instead; see DeviceRelationDataMap.
  is: z.record(z.string(), z.unknown()),
};
