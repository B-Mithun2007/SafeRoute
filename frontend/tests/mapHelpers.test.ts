import { describe, it, expect, vi } from 'vitest';
import {
  buildNativeOverlayPayload,
  dispatchMapPayload,
  hasValidCoords,
} from '../src/maps/mapHelpers';

describe('hasValidCoords', () => {
  it('preserves 0.0 latitude and longitude', () => {
    expect(hasValidCoords({ latitude: 0, longitude: 0 })).toBe(true);
    expect(hasValidCoords({ latitude: 11.0168, longitude: 76.9558 })).toBe(true);
  });

  it('rejects null, undefined, and non-finite coordinates', () => {
    expect(hasValidCoords(null)).toBe(false);
    expect(hasValidCoords(undefined)).toBe(false);
    expect(hasValidCoords({ latitude: Number.NaN, longitude: 76.9 })).toBe(false);
    expect(hasValidCoords({ latitude: 11.0, longitude: Number.POSITIVE_INFINITY })).toBe(false);
  });
});

describe('dispatchMapPayload', () => {
  const zones = [
    {
      id: 'z1',
      name: 'RS Puram',
      pinCode: '641002',
      center: { latitude: 11.0, longitude: 76.95 },
      polygon: [],
      description: 'Zone',
      roadType: 'Urban',
      estimatedLightingLevel: 'High' as const,
    },
  ];
  const facilities = [
    {
      id: 'f1',
      name: 'GH',
      type: 'hospital' as const,
      latitude: 11.01,
      longitude: 76.96,
      address: 'Coimbatore',
      distanceMeters: 250,
      open24Hours: true,
      isDemoData: false,
      sourceLabel: 'Test',
    },
  ];

  it('dispatches zone, facility, route, coordinate pick, and viewport callbacks', () => {
    const onSelectZone = vi.fn();
    const onSelectFacility = vi.fn();
    const onSelectRoute = vi.fn();
    const onSelectCoordinate = vi.fn();
    const onViewportChange = vi.fn();

    const callbacks = {
      incidents: [],
      heatmapSegments: [],
      zones,
      facilities,
      onSelectZone,
      onSelectFacility,
      onSelectRoute,
      onSelectCoordinate,
      onViewportChange,
    };

    dispatchMapPayload({ type: 'SAFEROUTE_ZONE_CLICK', id: 'z1' }, callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_FACILITY_CLICK', id: 'f1' }, callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_ROUTE_CLICK', id: 'r0' }, callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_MAP_CLICK', lat: 11.0168, lng: 76.9558 }, callbacks);
    dispatchMapPayload(
      {
        type: 'SAFEROUTE_VIEWPORT_CHANGE',
        bounds: { south: 10.9, west: 76.8, north: 11.1, east: 77.0 },
        center: { latitude: 11.01, longitude: 76.95 },
        zoom: 14,
      },
      callbacks
    );

    expect(onSelectZone).toHaveBeenCalledWith(zones[0]);
    expect(onSelectFacility).toHaveBeenCalledWith(facilities[0]);
    expect(onSelectRoute).toHaveBeenCalledWith('r0');
    expect(onSelectCoordinate).toHaveBeenCalledWith({ latitude: 11.0168, longitude: 76.9558 });
    expect(onViewportChange).toHaveBeenCalledWith({
      bounds: { south: 10.9, west: 76.8, north: 11.1, east: 77.0 },
      center: { latitude: 11.01, longitude: 76.95 },
      zoom: 14,
    });
  });

  it('dispatches lifecycle/error messages and safely ignores malformed or unknown IDs', () => {
    const onMapReady = vi.fn();
    const onTileLoad = vi.fn();
    const onTileError = vi.fn();
    const onMapError = vi.fn();
    const onSelectZone = vi.fn();

    const callbacks = {
      incidents: [],
      heatmapSegments: [],
      zones,
      facilities,
      onMapReady,
      onTileLoad,
      onTileError,
      onMapError,
      onSelectZone,
    };

    dispatchMapPayload({ type: 'SAFEROUTE_MAP_READY' }, callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_TILE_LOAD' }, callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_TILE_ERROR', message: 'Tile timeout' }, callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_MAP_ERROR', message: 'Init failed' }, callbacks);
    dispatchMapPayload(null, callbacks);
    dispatchMapPayload('invalid', callbacks);
    dispatchMapPayload({ type: 'SAFEROUTE_ZONE_CLICK', id: 'missing' }, callbacks);

    expect(onMapReady).toHaveBeenCalledTimes(1);
    expect(onTileLoad).toHaveBeenCalledTimes(1);
    expect(onTileError).toHaveBeenCalledWith('Tile timeout');
    expect(onMapError).toHaveBeenCalledWith('Init failed');
    expect(onSelectZone).not.toHaveBeenCalled();
  });
});

describe('buildNativeOverlayPayload', () => {
  it('builds layers, pickedCoordinate, zones, facilities, and route selection state', () => {
    const payload = buildNativeOverlayPayload({
      origin: { latitude: 11.01, longitude: 76.95 },
      destination: { latitude: 11.02, longitude: 76.96 },
      pickedCoordinate: { latitude: 11.015, longitude: 76.955 },
      incidents: [],
      heatmapSegments: [],
      zones: [
        {
          id: 'z1',
          name: 'Zone 1',
          pinCode: '641002',
          center: { latitude: 11.0, longitude: 76.95 },
          polygon: [{ latitude: 11.0, longitude: 76.95 }],
          description: 'Desc',
          roadType: 'Urban',
          estimatedLightingLevel: 'High',
        },
      ],
      selectedZoneId: 'z1',
      facilities: [
        {
          id: 'f1',
          name: 'Police',
          type: 'police',
          latitude: 11.01,
          longitude: 76.95,
          address: 'Coimbatore',
          distanceMeters: 120,
          open24Hours: true,
          isDemoData: false,
          sourceLabel: 'Test',
        },
      ],
      routes: [],
      layers: {
        zones: false,
        facilities: true,
        incidents: true,
        routes: true,
        heatmapCorridors: false,
      },
      allowCoordinatePick: true,
    });

    expect(payload.allowCoordinatePick).toBe(true);
    expect(payload.pickedCoordinate).toEqual({ latitude: 11.015, longitude: 76.955 });
    expect(payload.layers.zones).toBe(false);
    expect(payload.layers.heatmapCorridors).toBe(false);
    expect(payload.zones[0].isSelected).toBe(true);
    expect(payload.facilities[0].id).toBe('f1');
  });
});
