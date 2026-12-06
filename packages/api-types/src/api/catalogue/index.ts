import { mqttCatalogue } from './mqtt';

export * from './types';
export * from './to-asyncapi';

// every catalogue here gets a generated AsyncAPI document
export const catalogues = [mqttCatalogue];
