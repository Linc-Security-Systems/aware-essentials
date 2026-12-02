import { AlarmCommand, alarmCommandSchemas } from './alarm';
import { CameraCommand, cameraCommands } from './camera';
import { CameraLiftCommand, cameraLiftCommands } from './camera-lift';
import { DisplayCommand, displayCommands } from './display';
import { DoorCommand, doorCommands } from './door';
import { IoBoardCommand, ioBoardCommands } from './io-board';
import { NvrExporterCommand, nvrExporterCommandSchemas } from './nvr-exporter';
import { PbxCommand, pbxCommands } from './pbx';
import {
  PlaybackServerCommand,
  playbackServerCommandSchemas,
} from './playback-server';
import {
  PresenceTrackerCommand,
  presenceTrackerCommands,
} from './presence-tracker';
import { ServerCommand, serverCommands } from './server';
import { PermissionId } from '../../permissions';
import { NvrRecorderCommand, nvrRecorderCommandSchemas } from './nvr-recorder';
import {
  NvrAnalyticsServerCommand,
  nvrAnalyticsServerCommandSchemas,
} from './nvr-analytics-server';

export type AnyDeviceCommand =
  | ServerCommand
  | CameraCommand
  | DoorCommand
  | IoBoardCommand
  | CameraLiftCommand
  | AlarmCommand
  | PbxCommand
  | PresenceTrackerCommand
  | DisplayCommand
  | NvrRecorderCommand
  | NvrExporterCommand
  | PlaybackServerCommand
  | NvrAnalyticsServerCommand;

export type CommandRun<TCommand extends AnyDeviceCommand = AnyDeviceCommand> = {
  timestamp: number;
  requestId: string;
  deviceId: string;
  senderId?: number;
} & TCommand;

export const commandSchemas = {
  ...alarmCommandSchemas,
  ...cameraCommands,
  ...cameraLiftCommands,
  ...doorCommands,
  ...ioBoardCommands,
  ...pbxCommands,
  ...presenceTrackerCommands,
  ...displayCommands,
  ...nvrRecorderCommandSchemas,
  ...nvrExporterCommandSchemas,
  ...playbackServerCommandSchemas,
  ...nvrAnalyticsServerCommandSchemas,
  ...serverCommands,
} as const;

export const commandDescriptions: Record<
  AnyDeviceCommand['command'],
  { description: string; permission: PermissionId }
> = {
  'camera.ptz-set': { description: 'PTZ Set', permission: 'camera:ptz' },
  'camera.ptz-move': { description: 'PTZ Move', permission: 'camera:ptz' },
  'camera.ptz-begin-move': {
    description: 'PTZ Begin Move',
    permission: 'camera:ptz',
  },
  'camera.ptz-end-move': {
    description: 'PTZ End Move',
    permission: 'camera:ptz',
  },
  'camera.enable': {
    description: 'Camera Enable',
    permission: 'camera:privacy-mode',
  },
  'camera.disable': {
    description: 'Camera Disable',
    permission: 'camera:privacy-mode',
  },
  'camera.enable-detection': {
    description: 'Camera Enable Detection',
    permission: 'camera:detection',
  },
  'camera.disable-detection': {
    description: 'Camera Disable Detection',
    permission: 'camera:detection',
  },
  'camera.start-recording': {
    description: 'Camera Start Recording',
    permission: 'camera:record',
  },
  'camera.stop-recording': {
    description: 'Camera Stop Recording',
    permission: 'camera:record',
  },
  'door.unlock': { description: 'Door Unlock', permission: 'door:lock' },
  'door.lock': { description: 'Door Lock', permission: 'door:lock' },
  'door.release': { description: 'Door Release', permission: 'door:release' },
  'door.alarm-ack': {
    description: 'Door Alarm Acknowledge',
    permission: 'alarm:acknowlede',
  },
  'io-board.set-output': {
    description: 'IO board Set Output',
    permission: 'io-board:activate',
  },
  'camera-lift.raise': {
    description: 'Camera Lift Raise',
    permission: 'camera-lift:activate',
  },
  'camera-lift.lower': {
    description: 'Camera Lift Lower',
    permission: 'camera-lift:activate',
  },
  'alarm.acknowledge': {
    description: 'Alarm Acknowledge',
    permission: 'alarm:acknowlede',
  },
  'alarm.arm': { description: 'Device Arm', permission: 'alarm:arm' },
  'alarm.arm-all': { description: 'Device Arm All', permission: 'alarm:arm' },
  'alarm.disarm': { description: 'Device Disarm', permission: 'alarm:arm' },
  'alarm.disarm-all': {
    description: 'Device Disarm All',
    permission: 'alarm:arm',
  },
  'alarm.bypass': {
    description: 'Alarm Bypass',
    permission: 'alarm:bypass',
  },
  'alarm.unbypass': {
    description: 'Alarm Unbypass',
    permission: 'alarm:bypass',
  },
  'alarm.set-trigger': {
    description: 'Alarm Trigger',
    permission: 'alarm:trigger',
  },
  'pbx.call': {
    description: 'Automated Phone Call',
    permission: 'alarm:trigger',
  },
  'camera.preset-activate': {
    description: 'Camera Preset Activate',
    permission: 'preset:read',
  },
  'camera.preset-delete': {
    description: 'Camera Preset Delete',
    permission: 'preset:delete',
  },
  'camera.preset-save': {
    description: 'Camera Preset Save',
    permission: 'preset:update',
  },
  'presence-tracker.check-in': {
    description: 'Person Check In',
    permission: 'presence:update',
  },
  'presence-tracker.check-out': {
    description: 'Person Check Out',
    permission: 'presence:update',
  },
  'presence-tracker.toggle-presence': {
    description: 'Person Toggle Presence',
    permission: 'presence:update',
  },
  'server.run-macro': { description: 'Run Macro', permission: 'macro:run' },
  'server.notify': {
    description: 'Publish Notification',
    permission: 'notification:create',
  },
  'server.set-security-level': {
    description: 'Set Security Level',
    permission: 'security-level:update',
  },
  'display.set-view': {
    description: 'Display Set View',
    permission: 'display:read',
  },
  'nvr-exporter.start-export': {
    description: 'NVR Exporter Start Export',
    permission: 'camera:playback-export',
  },
  'nvr-exporter.delete-export': {
    description: 'NVR Exporter Delete Export',
    permission: 'camera:playback-export',
  },
  'playback-server.open-session': {
    description: 'Playback Server Open Session',
    permission: 'camera:playback',
  },
  'playback-server.close-session': {
    description: 'Playback Server Close Session',
    permission: 'camera:playback',
  },
  'playback-server.play': {
    description: 'Playback Server Play',
    permission: 'camera:playback',
  },
  'playback-server.pause': {
    description: 'Playback Server Pause',
    permission: 'camera:playback',
  },
  'playback-server.seek': {
    description: 'Playback Server Seek',
    permission: 'camera:playback',
  },
  'nvr-recorder.mount': {
    description: 'NVR Recorder Mount',
    permission: 'camera:record',
  },
  'nvr-recorder.unmount': {
    description: 'NVR Recorder Unmount',
    permission: 'camera:record',
  },
  'nvr-recorder.purge': {
    description: 'NVR Recorder Purge Storage',
    permission: 'camera:purge-footage',
  },
  'nvr-analytics-server.set-stream-analytics': {
    description: 'Configure Stream Analytics',
    permission: 'camera:detection',
  },
};
