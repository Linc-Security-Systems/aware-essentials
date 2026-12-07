import { z } from 'zod';

/** One camera to probe: where it lives and what it will accept as credentials. */
export const sOnvifTarget = z.object({
  ip: z.ipv4().meta({ title: 'IP Address' }),
  port: z.coerce.number().int().positive().default(80).meta({ title: 'Port' }),
  username: z.string().meta({ title: 'Username' }),
  password: z.string().meta({ title: 'Password' }),
  /**
   * Overrides the name the camera reports for itself. Cameras of the same model
   * often ship with identical names, and device names are unique, so an
   * operator importing a batch needs a way to say which is which.
   */
  name: z.string().trim().min(1).optional().meta({ title: 'Name' }),
});

/** A Scan: the candidates an operator typed in, probed as given. */
export const sOnvifScanRequest = z
  .object({
    cameras: z.array(sOnvifTarget).min(1),
  })
  .meta({ title: 'ONVIF Cameras' });

/**
 * A Rescan: cameras already imported, probed with the ONVIF access stored on
 * each of them.
 */
export const sOnvifRescanRequest = z.object({
  cameraIds: z.array(z.string()).min(1),
});

export type OnvifTarget = z.infer<typeof sOnvifTarget>;
export type OnvifScanRequest = z.infer<typeof sOnvifScanRequest>;
export type OnvifRescanRequest = z.infer<typeof sOnvifRescanRequest>;
