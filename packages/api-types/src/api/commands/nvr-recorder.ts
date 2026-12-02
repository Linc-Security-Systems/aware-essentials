import { z } from 'zod';
import { sStorageId } from '../../primitives';

// COMMANDS

/**
 * PRIVATE: sent only by the platform (the camera planner) to its own
 * recorder, to give a storage its sources. The recorder creates the storage
 * under this id if it does not have it yet. Not public API: not for
 * integrators, macros or automation rules.
 */
export const sMountCommand = z.object({
  command: z.literal('nvr-recorder.mount'),
  params: z.object({
    storageId: sStorageId,
    /** Where the storage's footage is recorded from. */
    rtspUrl: z.string().nonempty(),
    /** Where its thumbnails are taken from. Absent means `rtspUrl`. */
    thumbnailsRtspUrl: z.string().nonempty().optional(),
    /** Where its motion is measured from. Absent means `rtspUrl`. */
    motionRtspUrl: z.string().nonempty().optional(),
    retentionHours: z.number().int().positive().optional(),
    prebufferSeconds: z.number().int().nonnegative().optional(),
    /** Whether it should be recording once mounted. Absent means true. */
    isRecording: z.boolean().optional(),
  }),
});

export type MountCommand = z.infer<typeof sMountCommand>;

/**
 * PRIVATE: sent only by the platform (the camera planner) to its own
 * recorder. Takes the storage's sources away; the storage stays on the
 * recorder with its footage until it is purged. Not public API: not for
 * integrators, macros or automation rules.
 */
export const sUnmountCommand = z.object({
  command: z.literal('nvr-recorder.unmount'),
  params: z.object({
    storageId: sStorageId,
  }),
});

export type UnmountCommand = z.infer<typeof sUnmountCommand>;

/**
 * Deletes an unmounted storage, with its footage, thumbnails and motion
 * stats, for good. Sent to the recorder, only when a user explicitly asks;
 * not for macros or automation rules.
 */
export const sPurgeStorageCommand = z.object({
  command: z.literal('nvr-recorder.purge'),
  params: z.object({
    storageId: sStorageId,
  }),
});

export type PurgeStorageCommand = z.infer<typeof sPurgeStorageCommand>;

export type NvrRecorderCommand =
  | MountCommand
  | UnmountCommand
  | PurgeStorageCommand;

export const nvrRecorderCommandSchemas = {
  'nvr-recorder.mount': sMountCommand,
  'nvr-recorder.unmount': sUnmountCommand,
  'nvr-recorder.purge': sPurgeStorageCommand,
} as const;
