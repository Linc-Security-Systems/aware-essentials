import { z } from 'zod';
import { sStreamOrSensorId } from '../../primitives';
import { sPaginatedQueryResponseOf } from './query';
import { sStreamMotionStats } from '../../motion';

export const sCreateExportRequest = z.object({
  name: z.string().nonempty(),
  deviceId: z.string().nonempty(),
  streamId: sStreamOrSensorId,
  timeFrom: z.number().nonnegative(),
  timeTo: z.number().nonnegative(),
});

export const sCreateExportResponse = z.object({
  exportId: z.string().nonempty(),
});

export const sRecordingSequence = z.object({
  start: z.number().nonnegative(),
  end: z.number().nonnegative(),
  motion: z.number().optional(),
  objects: z.number().optional(),
});

export const sGetRecordingsRequest = z.object({
  deviceId: z.string().nonempty(),
  streamId: sStreamOrSensorId,
  timeFrom: z.number().nonnegative(),
  timeTo: z.number().nonnegative(),
});

export const sGetRecordingsResponse =
  sPaginatedQueryResponseOf(sRecordingSequence);

export const sGetMotionStatsRequest = z.object({
  deviceId: z.string().nonempty(),
  streamId: sStreamOrSensorId,
  timeFrom: z.number().nonnegative(),
  timeTo: z.number().nonnegative(),
});

export const sGetMotionStatsResponse = sStreamMotionStats;

export const sGetPreviewImageRequest = z.object({
  deviceId: z.string().nonempty(),
  streamId: sStreamOrSensorId,
  time: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export const sGetScenePreviewClipRequest = z.object({
  deviceId: z.string().nonempty(),
  providerAssignedRef: z.string().nonempty(),
});

export const sGetObjectSnapshotRequest = z.object({
  deviceId: z.string().nonempty(),
  providerAssignedRef: z.string().nonempty(),
  crop: z.boolean(),
  boxes: z.boolean(),
  height: z.number().nonnegative().optional(),
  quality: z.number().nonnegative().optional(),
});

export const sGetObjectThumbnailRequest = z.object({
  deviceId: z.string().nonempty(),
  providerAssignedRef: z.string().nonempty(),
});

export const sSortOptions = z.union([
  z.literal('time_asc'),
  z.literal('time_desc'),
  z.literal('relevance'),
]);

export const sMediaSearchQueryDto = z
  .object({
    limit: z.number().nonnegative(),
    q: z.string(),
    deviceId: z.array(z.string().nonempty()),
    similarTo: z.string().optional(),
    label: z.array(z.string().nonempty()),
    subLabel: z.array(z.string().nonempty()),
    timeFrom: z.number().nonnegative(),
    timeTo: z.number().nonnegative(),
    sortBy: sSortOptions,
  })
  .partial();

export const sGetLatestFrameRequest = z.object({
  deviceId: z.string().nonempty(),
  streamId: sStreamOrSensorId,
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
});

export type CreateExportRequest = z.infer<typeof sCreateExportRequest>;

export type CreateExportResponse = z.infer<typeof sCreateExportResponse>;

export type RecordingSequence = z.infer<typeof sRecordingSequence>;

export type GetRecordingsRequest = z.infer<typeof sGetRecordingsRequest>;

export type GetRecordingsResponse = z.infer<typeof sGetRecordingsResponse>;

export type GetPreviewImageRequest = z.infer<typeof sGetPreviewImageRequest>;

export type GetScenePreviewClipRequest = z.infer<
  typeof sGetScenePreviewClipRequest
>;

export type GetObjectSnapshotRequest = z.infer<
  typeof sGetObjectSnapshotRequest
>;

export type GetObjectThumbnailRequest = z.infer<
  typeof sGetObjectThumbnailRequest
>;

export type MediaSearchQueryDto = z.infer<typeof sMediaSearchQueryDto>;

export type GetLatestFrameRequest = z.infer<typeof sGetLatestFrameRequest>;

export const sMediaSearchMatchDto = z.object({
  relevance: z.number(),
  providerAssignedRef: z.string(),
  deviceId: z.string(),
  probability: z.number(),
  objectKind: z.string(),
  subLabel: z.string().nullable(),
  startTime: z.number(),
  endTime: z.number().nullable(),
});

export type MediaSearchMatchDto = z.infer<typeof sMediaSearchMatchDto>;

export const sMediaFacePeopleDto = z.object({
  id: z.string(),
  name: z.string(),
});

export type MediaFacePeopleDto = z.infer<typeof sMediaFacePeopleDto>;
