import { z } from 'zod';
import { sFileResponse, sStreamOrSensorId } from '../../primitives';
import { sRecordingSequence } from '../rest/media';
import { sStreamMotionStats } from '../../motion';

// QUERIES

// -- RTSP DATA

// export const QUERY_RTSP_DATA = 'cctv:rtsp-data';

// export const sRtspDataArgs = z.object({});

// export const sRtspDataResponse = z.object({
//   cameraName: z.string(),
//   username: z.string(),
//   password: z.string(),
//   streams: z.array(
//     z.object({
//       streamId: z.string(),
//       displayName: z.string(),
//       resolution: z.string().nullable(),
//       rtspUrl: z.string(),
//     }),
//   ),
// });

// export type RtspDataArgs = z.infer<typeof sRtspDataArgs>;
// export type RtspDataResponse = z.infer<typeof sRtspDataResponse>;

// RECORDED MEDIA
//
// Asked of the camera. Whoever records the named sensor (or the sensor of the
// named stream) answers, from that sensor's storage.

// -- Recordings by Time Range

export const QUERY_RECORDINGS_BY_TIME_RANGE = 'cctv:recordings-by-time-range';

export const sRecordingsByTimeRangeArgs = z.object({
  streamId: sStreamOrSensorId,
  timeFrom: z.number(),
  timeTo: z.number(),
});

export const sRecordingsResponse = z.array(sRecordingSequence);

export type RecordingsByTimeRangeArgs = z.infer<
  typeof sRecordingsByTimeRangeArgs
>;

export type RecordingsResponse = z.infer<typeof sRecordingsResponse>;

// -- Motion Stats by Time Range

export const QUERY_MOTION_STATS_BY_TIME_RANGE =
  'cctv:motion-stats-by-time-range';

export const sMotionStatsByTimeRangeArgs = z.object({
  streamId: sStreamOrSensorId,
  timeFrom: z.number(),
  timeTo: z.number(),
});

export const sMotionStatsResponse = sStreamMotionStats;

export type MotionStatsByTimeRangeArgs = z.infer<
  typeof sMotionStatsByTimeRangeArgs
>;

export type MotionStatsResponse = z.infer<typeof sMotionStatsResponse>;

// -- Preview Image

export const QUERY_PREVIEW_IMAGE = 'cctv:preview-image';

export const sPreviewImageArgs = z.object({
  streamId: sStreamOrSensorId,
  time: z.number(),
  height: z.number(),
});

export const sPreviewImageResponse = sFileResponse;

export type PreviewImageArgs = z.infer<typeof sPreviewImageArgs>;

export type PreviewImageResponse = z.infer<typeof sPreviewImageResponse>;

// -- Camera Latest Frame

export const QUERY_CAMERA_LATEST_FRAME = 'cctv:latest-frame';

export const sCameraLatestFrameArgs = z.object({
  streamId: sStreamOrSensorId,
  width: z.number(),
  height: z.number(),
});

export const sCameraLatestFrameResponse = sFileResponse;

export type CameraLatestFrameArgs = z.infer<typeof sCameraLatestFrameArgs>;

export type CameraLatestFrameResponse = z.infer<
  typeof sCameraLatestFrameResponse
>;

// Dictionary of request schemas by query type
export const cameraRequestSchemas = {
  //[QUERY_RTSP_DATA]: sRtspDataArgs,
  [QUERY_RECORDINGS_BY_TIME_RANGE]: sRecordingsByTimeRangeArgs,
  [QUERY_MOTION_STATS_BY_TIME_RANGE]: sMotionStatsByTimeRangeArgs,
  [QUERY_PREVIEW_IMAGE]: sPreviewImageArgs,
  [QUERY_CAMERA_LATEST_FRAME]: sCameraLatestFrameArgs,
} as const;

// Dictionary of response schemas by query type
export const cameraResponseSchemas = {
  //[QUERY_RTSP_DATA]: sRtspDataResponse,
  [QUERY_RECORDINGS_BY_TIME_RANGE]: sRecordingsResponse,
  [QUERY_MOTION_STATS_BY_TIME_RANGE]: sMotionStatsResponse,
  [QUERY_PREVIEW_IMAGE]: sPreviewImageResponse,
  [QUERY_CAMERA_LATEST_FRAME]: sCameraLatestFrameResponse,
} as const;

// TypeScript mapping types for requests and responses
export type CameraQueryRequestMap = {
  [QUERY_RECORDINGS_BY_TIME_RANGE]: RecordingsByTimeRangeArgs;
  [QUERY_MOTION_STATS_BY_TIME_RANGE]: MotionStatsByTimeRangeArgs;
  [QUERY_PREVIEW_IMAGE]: PreviewImageArgs;
  [QUERY_CAMERA_LATEST_FRAME]: CameraLatestFrameArgs;
};

export type CameraQueryResponseMap = {
  [QUERY_RECORDINGS_BY_TIME_RANGE]: RecordingsResponse;
  [QUERY_MOTION_STATS_BY_TIME_RANGE]: MotionStatsResponse;
  [QUERY_PREVIEW_IMAGE]: PreviewImageResponse;
  [QUERY_CAMERA_LATEST_FRAME]: CameraLatestFrameResponse;
};
