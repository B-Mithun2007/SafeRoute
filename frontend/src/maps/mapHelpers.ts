/**
 * Pure map helpers & WebView <-> React Native message dispatcher.
 * Kept free of React Native / DOM imports so it can be unit-tested in Node.
 */
import { Coordinates, RouteOption } from '../types/route';
import { CoimbatoreZone, HeatmapSegment, IncidentReport } from '../types/incident';
import { MapBounds, SafetyFacility } from '../services/facilityService';

export interface MapViewportEvent {
  bounds: MapBounds;
  center: Coordinates;
  zoom: number;
}

export interface MapPayloadCallbacks {
  incidents: IncidentReport[];
  heatmapSegments: HeatmapSegment[];
  zones: CoimbatoreZone[];
  facilities: SafetyFacility[];
  onMapReady?: () => void;
  onTileLoad?: () => void;
  onTileError?: (message: string) => void;
  onMapError?: (message: string) => void;
  onSelectRoute?: (routeId: string) => void;
  onSelectIncident?: (incident: IncidentReport) => void;
  onSelectSegment?: (segment: HeatmapSegment) => void;
  onSelectZone?: (zone: CoimbatoreZone) => void;
  onSelectFacility?: (facility: SafetyFacility) => void;
  onSelectCoordinate?: (coords: Coordinates) => void;
  onViewportChange?: (viewport: MapViewportEvent) => void;
}

export const hasValidCoords = (coord?: Coordinates | null): coord is Coordinates =>
  Boolean(
    coord &&
      typeof coord.latitude === 'number' &&
      Number.isFinite(coord.latitude) &&
      typeof coord.longitude === 'number' &&
      Number.isFinite(coord.longitude)
  );

export const getRiskColor = (riskLevel: string): string => {
  if (riskLevel === 'LOW_RISK') return '#10B981';
  if (riskLevel === 'MODERATE_RISK') return '#F59E0B';
  if (riskLevel === 'UNKNOWN') return '#6366F1';
  return '#EF4444';
};

export const getSegmentColor = (riskLevel: string): string => {
  if (riskLevel === 'LOW_RISK') return '#10B981';
  if (riskLevel === 'MODERATE_RISK') return '#F59E0B';
  if (riskLevel === 'UNKNOWN') return '#64748B';
  return '#EF4444';
};

export const dispatchMapPayload = (data: unknown, cb: MapPayloadCallbacks): void => {
  if (!data || typeof data !== 'object') return;
  const msg = data as Record<string, unknown>;

  if (msg.type === 'SAFEROUTE_MAP_READY') {
    cb.onMapReady?.();
  } else if (msg.type === 'SAFEROUTE_TILE_LOAD') {
    cb.onTileLoad?.();
  } else if (msg.type === 'SAFEROUTE_TILE_ERROR') {
    cb.onTileError?.(
      typeof msg.message === 'string'
        ? msg.message
        : 'Map tiles could not be loaded. Controls and route overlays remain active.'
    );
  } else if (msg.type === 'SAFEROUTE_MAP_ERROR') {
    cb.onMapError?.(
      typeof msg.message === 'string' ? msg.message : 'Unable to initialize interactive map.'
    );
  } else if (msg.type === 'SAFEROUTE_ROUTE_CLICK' && typeof msg.id === 'string') {
    cb.onSelectRoute?.(msg.id);
  } else if (msg.type === 'SAFEROUTE_INCIDENT_CLICK' && typeof msg.id === 'string') {
    const matched = cb.incidents.find((inc) => inc.id === msg.id);
    if (matched) cb.onSelectIncident?.(matched);
  } else if (msg.type === 'SAFEROUTE_SEGMENT_CLICK' && typeof msg.id === 'string') {
    const matched = cb.heatmapSegments.find((seg) => seg.id === msg.id);
    if (matched) cb.onSelectSegment?.(matched);
  } else if (msg.type === 'SAFEROUTE_ZONE_CLICK' && typeof msg.id === 'string') {
    const matched = cb.zones.find((z) => z.id === msg.id);
    if (matched) cb.onSelectZone?.(matched);
  } else if (msg.type === 'SAFEROUTE_FACILITY_CLICK' && typeof msg.id === 'string') {
    const matched = cb.facilities.find((f) => f.id === msg.id);
    if (matched) cb.onSelectFacility?.(matched);
  } else if (
    msg.type === 'SAFEROUTE_MAP_CLICK' &&
    typeof msg.lat === 'number' &&
    Number.isFinite(msg.lat) &&
    typeof msg.lng === 'number' &&
    Number.isFinite(msg.lng)
  ) {
    cb.onSelectCoordinate?.({ latitude: msg.lat, longitude: msg.lng });
  } else if (
    msg.type === 'SAFEROUTE_VIEWPORT_CHANGE' &&
    msg.bounds &&
    typeof msg.bounds === 'object' &&
    msg.center &&
    typeof msg.center === 'object' &&
    typeof msg.zoom === 'number' &&
    Number.isFinite(msg.zoom)
  ) {
    const b = msg.bounds as Record<string, unknown>;
    const c = msg.center as Record<string, unknown>;
    if (
      typeof b.south === 'number' &&
      typeof b.west === 'number' &&
      typeof b.north === 'number' &&
      typeof b.east === 'number' &&
      typeof c.latitude === 'number' &&
      typeof c.longitude === 'number'
    ) {
      cb.onViewportChange?.({
        bounds: { south: b.south, west: b.west, north: b.north, east: b.east },
        center: { latitude: c.latitude, longitude: c.longitude },
        zoom: msg.zoom,
      });
    }
  }
};

export const buildNativeOverlayPayload = (params: {
  origin?: Coordinates | null;
  destination?: Coordinates | null;
  pickedCoordinate?: Coordinates | null;
  incidents: IncidentReport[];
  heatmapSegments: HeatmapSegment[];
  selectedSegmentId?: string;
  zones: CoimbatoreZone[];
  selectedZoneId?: string;
  facilities: SafetyFacility[];
  routes: RouteOption[];
  selectedRouteId?: string;
  layers?: {
    incidents?: boolean;
    heatmapCorridors?: boolean;
    facilities?: boolean;
    zones?: boolean;
    routes?: boolean;
  };
  allowCoordinatePick: boolean;
}) => ({
  origin: hasValidCoords(params.origin) ? params.origin : null,
  destination: hasValidCoords(params.destination) ? params.destination : null,
  pickedCoordinate: hasValidCoords(params.pickedCoordinate) ? params.pickedCoordinate : null,
  allowCoordinatePick: params.allowCoordinatePick,
  layers: {
    incidents: params.layers?.incidents !== false,
    heatmapCorridors: params.layers?.heatmapCorridors !== false,
    facilities: params.layers?.facilities !== false,
    zones: params.layers?.zones !== false,
    routes: params.layers?.routes !== false,
  },
  incidents: params.incidents.map((inc) => ({
    id: inc.id,
    latitude: inc.latitude,
    longitude: inc.longitude,
    category: inc.category,
    categoryLabel: inc.categoryLabel || inc.category,
    severity: inc.severity,
    description: inc.description,
    locationName: inc.locationName,
    reportedAt: inc.reportedAt,
  })),
  heatmapSegments: params.heatmapSegments.map((seg) => ({
    id: seg.id,
    title: seg.title,
    riskLevel: seg.riskLevel,
    safetyScore: seg.safetyScore,
    description: seg.description,
    lightingRating: seg.lightingRating,
    crowdDensity: seg.crowdDensity,
    recentIncidentsCount: seg.recentIncidentsCount,
    coordinates: seg.coordinates || [],
    isSelected: seg.id === params.selectedSegmentId,
  })),
  zones: params.zones.map((z) => ({
    id: z.id,
    name: z.name,
    description: z.description,
    polygon: z.polygon || [],
    isSelected: z.id === params.selectedZoneId,
  })),
  facilities: params.facilities.map((f) => ({
    id: f.id,
    name: f.name,
    type: f.type,
    latitude: f.latitude,
    longitude: f.longitude,
  })),
  routes: params.routes.map((r) => ({
    id: r.id,
    name: r.name,
    safetyScore: r.safetyScore,
    riskLevel: r.riskLevel,
    coordinates: r.coordinates || [],
    isSelected: r.id === (params.selectedRouteId || params.routes[0]?.id),
  })),
});
