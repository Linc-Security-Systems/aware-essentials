import { z } from 'zod';
import { sStorageId } from '../../primitives';

// QUERIES
//
// The recorded media queries (recordings, motion stats, preview, latest
// frame) are asked of the camera; see camera.ts.

// -- Storages

export const QUERY_RECORDER_STORAGES = 'cctv:recorder-storages';

export const sRecorderStoragesArgs = z.object({});

/**
 * One storage the recorder keeps. Which sensor it belongs to, if any, is not
 * the recorder's to know: the platform's bindings say that.
 */
export const sRecorderStorage = z.object({
  id: sStorageId,
  /** Has sources. Only an unmounted storage can be purged. */
  mounted: z.boolean(),
  isRecording: z.boolean(),
  /** Oldest footage kept, epoch milliseconds. Null when there is none. */
  head: z.number().nullable(),
  /** Newest footage kept, epoch milliseconds. Null when there is none. */
  tail: z.number().nullable(),
  /** Bytes stored. */
  totalSize: z.number().nullable(),
  /** Length of footage stored, milliseconds. */
  totalLengthMs: z.number().nullable(),
});

/** Every storage the recorder keeps, mounted or not. */
export const sRecorderStoragesResponse = z.array(sRecorderStorage);

export type RecorderStoragesArgs = z.infer<typeof sRecorderStoragesArgs>;

export type RecorderStorage = z.infer<typeof sRecorderStorage>;

export type RecorderStoragesResponse = z.infer<
  typeof sRecorderStoragesResponse
>;

// Dictionary of request schemas by query type
export const nvrRecorderRequestSchemas = {
  [QUERY_RECORDER_STORAGES]: sRecorderStoragesArgs,
} as const;

// Dictionary of response schemas by query type
export const nvrRecorderResponseSchemas = {
  [QUERY_RECORDER_STORAGES]: sRecorderStoragesResponse,
} as const;

// TypeScript mapping types for requests and responses
export type NvrRecorderQueryRequestMap = {
  [QUERY_RECORDER_STORAGES]: RecorderStoragesArgs;
};

export type NvrRecorderQueryResponseMap = {
  [QUERY_RECORDER_STORAGES]: RecorderStoragesResponse;
};
