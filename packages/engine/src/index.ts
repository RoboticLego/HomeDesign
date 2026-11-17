// Shared spatial engine: node placement, RF protocol selection, AI hub sizing,
// BOM/ROI, and edge config generation (ESPHome + hub docker-compose).
// Consumed by apps/web (in-browser preview) and apps/api (authoritative device plans).
export * from './types';
export * from './spatialEngine';
export * from './retail';
export * from './samples';
