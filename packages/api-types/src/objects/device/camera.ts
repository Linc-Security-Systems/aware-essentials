import { z } from 'zod';

export const CAMERA = 'camera' as const;

// SPECS

export const sWebRtcPlaybackSource = z
  .object({
    kind: z.string(),
  })
  .and(z.record(z.string(), z.unknown()));

export const sStreamInfo = z.object({
  id: z.string().nonempty(),
  displayName: z.string().nonempty(),
  externalPlayerUrl: z.string().nullable(),
  rtspUrl: z.string().nonempty().nullable(),
  width: z.number().positive().nullable(),
  height: z.number().positive().nullable(),
  lensType: z.enum(['flat', 'fisheye']),
  mountPoint: z.enum(['wall', 'ceiling', 'floor']),
});

/**
 * What the device reports. Discovery owns these and may rewrite them at any
 * time; nothing a user arranges lives here (sensors are in `sCameraConfig`).
 */
export const sCameraSpecs = z.object({
  ptzCapable: z.boolean(),
  ptzPanSpeed: z.number(),
  ptzTiltSpeed: z.number(),
  ptzZoomSpeed: z.number(),
  panMin: z.number().min(-1).max(1),
  panMax: z.number().min(-1).max(1),
  tiltMin: z.number().min(-1).max(1),
  tiltMax: z.number().min(-1).max(1),
  zoomMin: z.number().min(0).max(1),
  zoomMax: z.number().min(0).max(1),
  streams: z.array(sStreamInfo),
  defaultStreamId: z.string().nonempty(),
  autoSwitchStreams: z.boolean(),
  streamNaming: z.enum(['cameraStreamNo', 'cameraStream', 'stream']),
});

export type WebRtcPlaybackSource = z.infer<typeof sWebRtcPlaybackSource>;

export type CameraSpecs = z.infer<typeof sCameraSpecs>;

// CONFIG

/**
 * What we WANT for the camera as a whole, carried on its own `is` relation.
 *
 * Specs describe what a camera is (discovery may rewrite them) and state
 * reports what the outside world says is the case; this is the desired value
 * the changeset pipeline converges the world towards. Declared in full here;
 * `deviceConfigSchema` makes the whole object partial, because the relation
 * may be missing and any key absent from it is "unmanaged".
 */
/**
 * The id of the sensor a camera has while its sensors are unmanaged: one
 * sensor holding every stream. Stable, so macros, automation rules and
 * recording relations can name it. When a user first arranges a camera's
 * sensors, the first sensor keeps this id, so whatever named it carries on.
 */
export const DEFAULT_SENSOR_ID = 'main';

/**
 * One lens of the camera: a thermal camera has a visible and a thermal one, a
 * quad camera four. A fact about the camera, but one only the installer knows,
 * so it is kept as desired configuration rather than in the specs discovery
 * rewrites.
 */
export const sCameraSensor = z.object({
  /**
   * Unique within the camera. A user-issued id must not equal a stream id of
   * the camera: a `streamId` parameter may name either, and a stream wins.
   * The server checks this when a change introduces the id.
   */
  id: z.string().nonempty(),
  displayName: z.string().nonempty(),
  /**
   * Streams of the camera this sensor holds. May name a stream the device no
   * longer reports: that is drift, reported as an issue, not invalid data.
   */
  streamIds: z.array(z.string().nonempty()).min(1),
});

/** Sensor ids are unique, and a stream belongs to at most one sensor. */
export const sCameraSensors = z
  .array(sCameraSensor)
  .min(1)
  .superRefine((sensors, ctx) => {
    const sensorIds = new Set<string>();
    const streamIds = new Set<string>();
    sensors.forEach((sensor, index) => {
      if (sensorIds.has(sensor.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Sensor id ${sensor.id} is used more than once`,
          path: [index, 'id'],
        });
      }
      sensorIds.add(sensor.id);
      sensor.streamIds.forEach((streamId, streamIndex) => {
        if (streamIds.has(streamId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Stream ${streamId} is held by more than one sensor`,
            path: [index, 'streamIds', streamIndex],
          });
        }
        streamIds.add(streamId);
      });
    });
  });

export type CameraSensor = z.infer<typeof sCameraSensor>;

export const sCameraConfig = z.object({
  /** Privacy mode on: feed hidden, streams unmounted, recording paused. */
  privacyMode: z.boolean(),
  /**
   * How the camera's streams are split across its lenses. Unmanaged: one
   * sensor, `DEFAULT_SENSOR_ID`, holding every stream. Use `cameraSensors`
   * to read the sensors as they stand.
   */
  sensors: sCameraSensors,
  /** Streams offered in live view. Unmanaged: every stream. */
  liveStreamIds: z.array(z.string().nonempty()),
  /** Stream live view opens with. Unmanaged: the specs' `defaultStreamId`. */
  defaultStreamId: z.string().nonempty(),
  /** Unmanaged: the specs' `autoSwitchStreams`. */
  autoSwitchStreams: z.boolean(),
});

export type CameraConfig = z.infer<typeof sCameraConfig>;

// SENSORS AS THEY STAND

/** A sensor as it stands: its arrangement read against what the device reports. */
export interface EffectiveCameraSensor {
  id: string;
  displayName: string;
  /** Streams it holds that the device reports. Empty: the sensor has no streams. */
  streamIds: string[];
  /** Streams it holds that the device no longer reports. */
  missingStreamIds: string[];
}

export interface EffectiveCameraSensors {
  sensors: EffectiveCameraSensor[];
  /**
   * Streams the device reports that no sensor holds. Always empty with one
   * sensor, which takes them; with several, each needs its sensor chosen.
   */
  unassignedStreamIds: string[];
}

/**
 * The camera's sensors as they stand. Pure: the arrangement in its `is`
 * config (or, unmanaged, the one default sensor) against the streams its
 * specs report. Drift between the two is reported, never resolved by guessing.
 */
export const cameraSensors = (
  specs: Pick<CameraSpecs, 'streams'>,
  config: Pick<Partial<CameraConfig>, 'sensors'> | null | undefined,
): EffectiveCameraSensors => {
  const reported = specs.streams.map((stream) => stream.id);
  const arranged = config?.sensors ?? [
    { id: DEFAULT_SENSOR_ID, displayName: 'Main', streamIds: reported },
  ];
  const reportedSet = new Set(reported);
  const held = new Set(arranged.flatMap((sensor) => sensor.streamIds));
  const unheld = reported.filter((id) => !held.has(id));
  const single = arranged.length === 1;

  return {
    sensors: arranged.map((sensor) => ({
      id: sensor.id,
      displayName: sensor.displayName,
      streamIds: [
        ...sensor.streamIds.filter((id) => reportedSet.has(id)),
        ...(single ? unheld : []),
      ],
      missingStreamIds: sensor.streamIds.filter((id) => !reportedSet.has(id)),
    })),
    unassignedStreamIds: single ? [] : unheld,
  };
};

/** What a `streamId` parameter (`sStreamOrSensorId`) names on a camera. */
export type StreamOrSensorTarget =
  /** A stream; `sensorId` is null while the stream is unassigned. */
  | { kind: 'stream'; streamId: string; sensorId: string | null }
  | { kind: 'sensor'; sensorId: string };

/**
 * Resolves a `streamId` parameter: a stream the device reports wins, else a
 * sensor with that id. Null when it names neither.
 */
export const resolveStreamOrSensor = (
  specs: Pick<CameraSpecs, 'streams'>,
  config: Pick<Partial<CameraConfig>, 'sensors'> | null | undefined,
  id: string,
): StreamOrSensorTarget | null => {
  const { sensors } = cameraSensors(specs, config);
  if (specs.streams.some((stream) => stream.id === id)) {
    const holder = sensors.find((sensor) => sensor.streamIds.includes(id));
    return { kind: 'stream', streamId: id, sensorId: holder?.id ?? null };
  }
  return sensors.some((sensor) => sensor.id === id)
    ? { kind: 'sensor', sensorId: id }
    : null;
};

// STATE

export const sMotionDetectionConfiguration = z.object({
  threshold: z.number().min(0).max(1).optional(),
  fps: z.number().int().positive().optional(),
  enabled: z.boolean(),
});

export type MotionDetectionConfiguration = z.infer<
  typeof sMotionDetectionConfiguration
>;

// --- label detection module ---

export const sAiLabelConfiguration = z.object({
  threshold: z.number().min(0).max(1).optional(),
  enabled: z.boolean(),
});

export type AiLabelConfiguration = z.infer<typeof sAiLabelConfiguration>;

export const sAiDetectionConfiguration = z.object({
  labels: z.record(z.string(), sAiLabelConfiguration),
  fps: z.number().int().positive().optional(),
});

export type AiDetectionConfiguration = z.infer<
  typeof sAiDetectionConfiguration
>;

// --- face recognition module ---

export const sAiFaceRecognitionConfiguration = z.object({
  threshold: z.number().min(0).max(1).optional(),
  fps: z.number().int().positive().optional(),
  enabled: z.boolean(),
});

export type AiFaceRecognitionConfiguration = z.infer<
  typeof sAiFaceRecognitionConfiguration
>;

// --- semantic search module ---

export const sAiSemanticSearchConfiguration = z.object({
  fps: z.number().int().positive().optional(),
  enabled: z.boolean(),
});

export type AiSemanticSearchConfiguration = z.infer<
  typeof sAiSemanticSearchConfiguration
>;

// --- stream configuration ---

export const sAiStreamConfiguration = z.object({
  motionDetection: sMotionDetectionConfiguration.optional(),
  labelDetection: sAiDetectionConfiguration.optional(),
  faceRecognition: sAiFaceRecognitionConfiguration.optional(),
  semanticSearch: sAiSemanticSearchConfiguration.optional(),
});

export const sAiCapability = z.enum([
  'motionDetection',
  'labelDetection',
  'faceRecognition',
  'semanticSearch',
]);

export type AiCapability = z.infer<typeof sAiCapability>;

export type AiStreamConfiguration = z.infer<typeof sAiStreamConfiguration>;

// all together now: AI inference relation data

export const sAnalyticsConfigData = z.object({
  streams: z.record(z.string(), sAiStreamConfiguration),
});

// RECORDING

/** How one sensor's recording is doing, as its recorder reports it. */
export const sSensorRecordingStateDto = z.object({
  upstreamState: z.enum(['connecting', 'connected', 'disconnected', 'error']),
  upstreamError: z.string().nonempty().nullable(),
  isRecording: z.boolean(),
  head: z.number().nullable(),
  tail: z.number().nullable(),
  totalSize: z.number().nullable(),
  totalLengthMs: z.number().nullable(),
});

export type SensorRecordingStateDto = z.infer<typeof sSensorRecordingStateDto>;

/** Keyed by the camera's sensor id. */
export const sRecordingState = z.record(z.string(), sSensorRecordingStateDto);

export const sCameraState = z.object({
  pan: z.number().min(-1).max(1),
  tilt: z.number().min(-1).max(1),
  zoom: z.number().min(0).max(1),
  enabled: z.boolean(),
  connected: z.boolean(),
  analytics: sAnalyticsConfigData,
  recording: sRecordingState,
});

export type CameraStateDto = z.infer<typeof sCameraState>;

export type AnalyticsConfigData = z.infer<typeof sAnalyticsConfigData>;
