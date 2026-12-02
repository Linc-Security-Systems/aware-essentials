import { z } from 'zod';

export const CAMERA = 'camera' as const;

// SPECS

export const sWebRtcPlaybackSource = z
  .object({
    kind: z.string(),
  })
  .and(z.record(z.string(), z.unknown()));

/**
 * One lens of the camera: a thermal camera has a visible and a thermal one, a
 * quad camera four. A fact about the camera, like its streams. Every camera
 * has at least one; a vendor that does not report lenses gets one sensor
 * holding all its streams.
 */
export const sCameraSensor = z.object({
  id: z.string().nonempty(),
  displayName: z.string().nonempty(),
});

export const sStreamInfo = z.object({
  id: z.string().nonempty(),
  /** The sensor (lens) this stream comes from. */
  sensorId: z.string().nonempty(),
  displayName: z.string().nonempty(),
  externalPlayerUrl: z.string().nullable(),
  rtspUrl: z.string().nonempty().nullable(),
  width: z.number().positive().nullable(),
  height: z.number().positive().nullable(),
  lensType: z.enum(['flat', 'fisheye']),
  mountPoint: z.enum(['wall', 'ceiling', 'floor']),
});

/**
 * Sensor ids are unique, every stream's sensor exists, and no sensor id equals
 * a stream id: a `streamId` parameter may name either, and a stream wins.
 */
const checkSensors = (
  specs: {
    sensors: { id: string }[];
    streams: { id: string; sensorId: string }[];
  },
  ctx: z.RefinementCtx,
) => {
  const sensorIds = new Set<string>();
  const streamIds = new Set(specs.streams.map((stream) => stream.id));
  specs.sensors.forEach((sensor, index) => {
    if (sensorIds.has(sensor.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Sensor id ${sensor.id} is used more than once`,
        path: ['sensors', index, 'id'],
      });
    }
    if (streamIds.has(sensor.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Sensor id ${sensor.id} is also a stream id`,
        path: ['sensors', index, 'id'],
      });
    }
    sensorIds.add(sensor.id);
  });
  specs.streams.forEach((stream, index) => {
    if (!sensorIds.has(stream.sensorId)) {
      ctx.addIssue({
        code: 'custom',
        message: `Stream ${stream.id} names sensor ${stream.sensorId}, which the camera does not have`,
        path: ['streams', index, 'sensorId'],
      });
    }
  });
};

export const sCameraSpecs = z
  .object({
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
    /**
     * Required, at least one: specs without sensors do not parse. A camera
     * whose lenses are unknown has one sensor holding all its streams.
     */
    sensors: z.array(sCameraSensor).min(1),
    streams: z.array(sStreamInfo),
    defaultStreamId: z.string().nonempty(),
    autoSwitchStreams: z.boolean(),
    streamNaming: z.enum(['cameraStreamNo', 'cameraStream', 'stream']),
  })
  .superRefine(checkSensors);

export type CameraSensor = z.infer<typeof sCameraSensor>;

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
export const sCameraConfig = z.object({
  /** Privacy mode on: feed hidden, streams unmounted, recording paused. */
  privacyMode: z.boolean(),
  /** Streams offered in live view. Unmanaged: every stream. */
  liveStreamIds: z.array(z.string().nonempty()),
  /** Stream live view opens with. Unmanaged: the specs' `defaultStreamId`. */
  defaultStreamId: z.string().nonempty(),
  /** Unmanaged: the specs' `autoSwitchStreams`. */
  autoSwitchStreams: z.boolean(),
});

export type CameraConfig = z.infer<typeof sCameraConfig>;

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
