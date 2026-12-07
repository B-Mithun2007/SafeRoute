import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildNativeOverlayPayload,
  dispatchMapPayload,
  hasValidCoords,
} from '../src/maps/mapHelpers';

test('hasValidCoords preserves 0.0 latitude and longitude and rejects null/NaN', () => {
  assert.equal(hasValidCoords({ latitude: 0, longitude: 0 }), true);
  assert.equal(hasValidCoords({ latitude: 11.0168, longitude: 76.9558 }), true);
  assert.equal(hasValidCoords(null), false);
  assert.equal(hasValidCoords({ latitude: Number.NaN, longitude: 76.9 }), false);
});

test('dispatchMapPayload handles zone, facility, coordinate pick, viewport, and route clicks', () => {
  const events: string[] = [];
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

  const callbacks = {
    incidents: [],
    heatmapSegments: [],
    zones,
    facilities,
    onSelectZone: (z: any) => events.push(`zone:${z.id}`),
    onSelectFacility: (f: any) => events.push(`fac:${f.id}`),
    onSelectRoute: (id: string) => events.push(`route:${id}`),
    onSelectCoordinate: (c: any) => events.push(`pick:${c.latitude},${c.longitude}`),
    onViewportChange: (vp: any) => events.push(`vp:${vp.zoom}:${vp.center.latitude}`),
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
  // Malformed / unknown messages must not throw
  dispatchMapPayload(null, callbacks);
  dispatchMapPayload({ type: 'SAFEROUTE_ZONE_CLICK', id: 'missing' }, callbacks);

  assert.deepEqual(events, [
    'zone:z1',
    'fac:f1',
    'route:r0',
    'pick:11.0168,76.9558',
    'vp:14:11.01',
  ]);
});

test('buildNativeOverlayPayload includes layers, pickedCoordinate, zones, facilities, and routes', () => {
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
    layers: { zones: false, facilities: true, incidents: true, routes: true, heatmapCorridors: false },
    allowCoordinatePick: true,
  });

  assert.equal(payload.allowCoordinatePick, true);
  assert.deepEqual(payload.pickedCoordinate, { latitude: 11.015, longitude: 76.955 });
  assert.equal(payload.layers.zones, false);
  assert.equal(payload.layers.heatmapCorridors, false);
  assert.equal(payload.zones[0].isSelected, true);
  assert.equal(payload.facilities[0].id, 'f1');
});
