/**
 * Frontend unit tests for RouteService:
 *  - Precision-5 polyline decoding (positive & negative coordinates)
 *  - Malformed/empty polyline rejection
 *  - Backend response mapping (SAFEST -> RECOMMENDED, UNKNOWN, null lighting, null safety score)
 *  - Multiple candidate routes
 *  - Bearer authentication header attached by apiClient interceptor
 *  - API failure throws instead of fabricating mock routes
 */
import assert from 'node:assert/strict';
import Module from 'node:module';
import test from 'node:test';

// Stub React Native / Expo native modules for Node test execution
const origLoad = (Module as any)._load;
let storedToken: string | null = 'test-jwt-token-123';

(Module as any)._load = function (request: string, parent: any, isMain: boolean) {
  if (request === 'react-native') {
    return { Platform: { OS: 'web' } };
  }
  if (request === 'expo-secure-store') {
    return {
      getItemAsync: async () => storedToken,
      setItemAsync: async (_k: string, v: string) => {
        storedToken = v;
      },
      deleteItemAsync: async () => {
        storedToken = null;
      },
    };
  }
  if (request === '@react-native-async-storage/async-storage') {
    return {
      default: {
        getItem: async () => storedToken,
        setItem: async (_k: string, v: string) => {
          storedToken = v;
        },
        removeItem: async () => {
          storedToken = null;
        },
      },
      getItem: async () => storedToken,
      setItem: async (_k: string, v: string) => {
        storedToken = v;
      },
      removeItem: async () => {
        storedToken = null;
      },
    };
  }
  return origLoad.call(this, request, parent, isMain);
};

// Import after stubs are installed
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { decodePolyline, mapBackendRoute, RouteService } = require('../src/services/routeService');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { apiClient } = require('../src/services/api');

test('decodePolyline decodes precision-5 polyline including negative coordinates', () => {
  const coords = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  assert.equal(coords.length, 3);
  assert.ok(Math.abs(coords[0].latitude - 38.5) < 1e-5);
  assert.ok(Math.abs(coords[0].longitude - -120.2) < 1e-5);
  assert.ok(Math.abs(coords[2].latitude - 43.252) < 1e-5);
  assert.ok(Math.abs(coords[2].longitude - -126.453) < 1e-5);
});

test('decodePolyline throws on empty or malformed/truncated polylines', () => {
  assert.throws(() => decodePolyline(''), /empty/i);
  assert.throws(() => decodePolyline('_p~iF~ps'), /truncated|malformed/i);
});

test('mapBackendRoute maps SAFEST with known score to RECOMMENDED and preserves null lighting', () => {
  const mapped = mapBackendRoute({
    route_id: 'osrm_route_0',
    name: 'Lowest Estimated Risk Route',
    type: 'SAFEST',
    distance_meters: 1950,
    estimated_duration_seconds: 1440,
    polyline: '_p~iF~ps|U_ulLnnqC',
    safety_score: 82,
    risk_score: 18,
    risk_level: 'LOW_RISK',
    safety_factors: {
      incident_count: 1,
      verified_incident_count: 1,
      unverified_incident_count: 0,
      well_lit_segments_ratio: null,
    },
    explanations: ['1 verified incident report found within 100m.'],
  });

  assert.equal(mapped.type, 'RECOMMENDED');
  assert.equal(mapped.safetyScore, 82);
  assert.equal(mapped.wellLitPercentage, null);
  assert.equal(mapped.reportedConcernsCount, 1);
  assert.equal(mapped.coordinates.length, 2);
});

test('mapBackendRoute never labels UNKNOWN route as RECOMMENDED and preserves null scores', () => {
  const mapped = mapBackendRoute({
    route_id: 'osrm_route_1',
    name: 'Fastest Route',
    type: 'SAFEST', // even if erroneously marked SAFEST, UNKNOWN must not become RECOMMENDED
    distance_meters: 1400,
    estimated_duration_seconds: 900,
    polyline: '_p~iF~ps|U_ulLnnqC',
    safety_score: null,
    risk_score: null,
    risk_level: 'UNKNOWN',
    safety_factors: {
      incident_count: 0,
      well_lit_segments_ratio: null,
    },
    explanations: ['Insufficient safety data exists to assess this route reliably.'],
  });

  assert.notEqual(mapped.type, 'RECOMMENDED');
  assert.equal(mapped.riskLevel, 'UNKNOWN');
  assert.equal(mapped.safetyScore, null);
  assert.equal(mapped.wellLitPercentage, null);
});

test('RouteService.evaluateRoutes attaches Bearer token, maps multiple routes, and rejects on API error', async () => {
  storedToken = 'jwt-bearer-xyz';
  let capturedAuthHeader: string | undefined;

  const origAdapter = apiClient.defaults.adapter;
  apiClient.defaults.adapter = async (config: any) => {
    capturedAuthHeader = config.headers?.Authorization;
    return {
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        disclaimer: 'Not a safety guarantee.',
        routes: [
          {
            route_id: 'osrm_route_0',
            name: 'Fastest Route',
            type: 'FASTEST',
            distance_meters: 1200,
            estimated_duration_seconds: 800,
            polyline: '_p~iF~ps|U_ulLnnqC',
            safety_score: null,
            risk_score: null,
            risk_level: 'UNKNOWN',
            safety_factors: { incident_count: 0, well_lit_segments_ratio: null },
            explanations: ['Insufficient safety data exists to assess this route reliably.'],
          },
          {
            route_id: 'osrm_route_1',
            name: 'Alternative Route 1',
            type: 'ALTERNATIVE',
            distance_meters: 1500,
            estimated_duration_seconds: 1000,
            polyline: '_p~iF~ps|U_ulLnnqC_mqNvxq`@',
            safety_score: null,
            risk_score: null,
            risk_level: 'UNKNOWN',
            safety_factors: { incident_count: 0, well_lit_segments_ratio: null },
            explanations: ['Insufficient safety data exists to assess this route reliably.'],
          },
        ],
      },
    };
  };

  try {
    const res = await RouteService.evaluateRoutes({
      origin: { latitude: 38.5, longitude: -120.2 },
      destination: { latitude: 43.252, longitude: -126.453 },
      travelMode: 'walking',
    });
    assert.equal(capturedAuthHeader, 'Bearer jwt-bearer-xyz');
    assert.equal(res.isMock, false);
    assert.equal(res.routes.length, 2);
    assert.equal(res.routes[0].type, 'FASTEST');
    assert.equal(res.routes[1].type, 'ALTERNATIVE');
    assert.equal(res.routes[1].coordinates.length, 3);

    // API failure must throw instead of fabricating mock routes
    apiClient.defaults.adapter = async (config: any) => {
      const err: any = new Error('Network Error');
      err.config = config;
      throw err;
    };
    await assert.rejects(
      () =>
        RouteService.evaluateRoutes({
          origin: { latitude: 38.5, longitude: -120.2 },
          destination: { latitude: 43.252, longitude: -126.453 },
        }),
      (err: any) => err && err.isNetworkError === true
    );
  } finally {
    apiClient.defaults.adapter = origAdapter;
  }
});

test('mapBackendRoute treats retired ELEVATED_RISK as UNKNOWN and accepts LOW/MODERATE/HIGH/UNKNOWN', () => {
  const retired = mapBackendRoute({
    route_id: 'r_retired',
    type: 'ALTERNATIVE',
    distance_meters: 900,
    estimated_duration_seconds: 300,
    polyline: '_p~iF~ps|U_ulLnnqC',
    risk_level: 'ELEVATED_RISK',
    safety_score: null,
  });
  assert.equal(retired.riskLevel, 'UNKNOWN');

  for (const lvl of ['LOW_RISK', 'MODERATE_RISK', 'HIGH_RISK', 'UNKNOWN'] as const) {
    const valid = mapBackendRoute({
      route_id: `r_${lvl}`,
      type: 'ALTERNATIVE',
      distance_meters: 900,
      estimated_duration_seconds: 300,
      polyline: '_p~iF~ps|U_ulLnnqC',
      risk_level: lvl,
      safety_score: lvl === 'UNKNOWN' ? null : 70,
    });
    assert.equal(valid.riskLevel, lvl);
  }
});
