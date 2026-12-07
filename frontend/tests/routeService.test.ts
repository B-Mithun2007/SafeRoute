/**
 * Frontend unit tests for RouteService (Vitest):
 *  - Precision-5 polyline decoding (positive & negative coordinates)
 *  - Malformed/empty polyline rejection
 *  - Backend response mapping (SAFEST -> RECOMMENDED, UNKNOWN, null lighting, null safety score)
 *  - 4-level RiskLevel handling (LOW_RISK, MODERATE_RISK, HIGH_RISK, UNKNOWN; ELEVATED_RISK retired)
 *  - Bearer authentication header attached by apiClient interceptor
 *  - Confirmed-origin gating via locationBridge
 *  - API failure throws instead of fabricating mock routes
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

let storedToken: string | null = 'test-jwt-token-123';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(async () => storedToken),
  setItemAsync: vi.fn(async (_k: string, v: string) => {
    storedToken = v;
  }),
  deleteItemAsync: vi.fn(async () => {
    storedToken = null;
  }),
}));

vi.mock('@react-native-async-storage/async-storage', () => {
  const storage = {
    getItem: vi.fn(async () => storedToken),
    setItem: vi.fn(async (_k: string, v: string) => {
      storedToken = v;
    }),
    removeItem: vi.fn(async () => {
      storedToken = null;
    }),
  };
  return { default: storage, ...storage };
});

import { decodePolyline, mapBackendRoute, RouteService } from '../src/services/routeService';
import { apiClient } from '../src/services/api';
import { _syncLocationSnapshot } from '../src/services/locationBridge';

describe('decodePolyline', () => {
  it('decodes precision-5 polyline including negative coordinates', () => {
    const coords = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(coords).toHaveLength(3);
    expect(coords[0].latitude).toBeCloseTo(38.5, 5);
    expect(coords[0].longitude).toBeCloseTo(-120.2, 5);
    expect(coords[2].latitude).toBeCloseTo(43.252, 5);
    expect(coords[2].longitude).toBeCloseTo(-126.453, 5);
  });

  it('throws on empty or malformed/truncated polylines', () => {
    expect(() => decodePolyline('')).toThrow(/empty/i);
    expect(() => decodePolyline('_p~iF~ps')).toThrow(/truncated|malformed/i);
  });
});

describe('mapBackendRoute', () => {
  it('maps SAFEST with known score to RECOMMENDED and preserves null lighting', () => {
    const mapped = mapBackendRoute({
      route_id: 'osrm_route_0',
      name: 'Lowest Estimated Risk Route',
      type: 'SAFEST',
      tags: ['LOWEST_ESTIMATED_RISK'],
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

    expect(mapped.type).toBe('RECOMMENDED');
    expect(mapped.tags).toEqual(['LOWEST_ESTIMATED_RISK']);
    expect(mapped.safetyScore).toBe(82);
    expect(mapped.wellLitPercentage).toBeNull();
    expect(mapped.reportedConcernsCount).toBe(1);
    expect(mapped.coordinates).toHaveLength(2);
  });

  it('never labels UNKNOWN route as RECOMMENDED and preserves null scores', () => {
    const mapped = mapBackendRoute({
      route_id: 'osrm_route_1',
      name: 'Fastest Route',
      type: 'SAFEST',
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

    expect(mapped.type).not.toBe('RECOMMENDED');
    expect(mapped.riskLevel).toBe('UNKNOWN');
    expect(mapped.safetyScore).toBeNull();
    expect(mapped.wellLitPercentage).toBeNull();
  });

  it('treats retired ELEVATED_RISK as UNKNOWN and accepts LOW/MODERATE/HIGH/UNKNOWN', () => {
    const retired = mapBackendRoute({
      route_id: 'r_retired',
      type: 'ALTERNATIVE',
      distance_meters: 900,
      estimated_duration_seconds: 300,
      polyline: '_p~iF~ps|U_ulLnnqC',
      risk_level: 'ELEVATED_RISK',
      safety_score: null,
    });
    expect(retired.riskLevel).toBe('UNKNOWN');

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
      expect(valid.riskLevel).toBe(lvl);
    }
  });
});

describe('RouteService.evaluateRoutes & confirmed origin', () => {
  const origAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    storedToken = 'jwt-bearer-xyz';
    _syncLocationSnapshot({
      latitude: null,
      longitude: null,
      accuracy: null,
      timestamp: null,
      status: 'idle',
      permissionStatus: 'unknown',
      error: null,
      isStale: false,
    });
  });

  afterEach(() => {
    apiClient.defaults.adapter = origAdapter;
  });

  it('attaches Bearer token, maps multiple routes, and rejects on API error', async () => {
    let capturedAuthHeader: string | undefined;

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
              tags: ['FASTEST'],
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

    const res = await RouteService.evaluateRoutes({
      origin: { latitude: 11.0168, longitude: 76.9558 },
      destination: { latitude: 11.0283, longitude: 76.9688 },
      travelMode: 'driving',
    });

    expect(capturedAuthHeader).toBe('Bearer jwt-bearer-xyz');
    expect(res.isMock).toBe(false);
    expect(res.routes).toHaveLength(2);
    expect(res.routes[0].type).toBe('FASTEST');
    expect(res.routes[1].type).toBe('ALTERNATIVE');
    expect(res.routes[1].coordinates).toHaveLength(3);

    apiClient.defaults.adapter = async (config: any) => {
      const err: any = new Error('Network Error');
      err.config = config;
      throw err;
    };

    await expect(
      RouteService.evaluateRoutes({
        origin: { latitude: 11.0168, longitude: 76.9558 },
        destination: { latitude: 11.0283, longitude: 76.9688 },
      })
    ).rejects.toMatchObject({ isNetworkError: true });
  });

  it('enforces confirmed GPS origin before calling evaluateFromConfirmedOrigin', async () => {
    expect(RouteService.getConfirmedOriginCoordinates()).toBeNull();
    await expect(
      RouteService.evaluateFromConfirmedOrigin({ latitude: 11.0283, longitude: 76.9688 })
    ).rejects.toThrow(/not confirmed/i);

    _syncLocationSnapshot({
      latitude: 11.0168,
      longitude: 76.9558,
      accuracy: 10,
      timestamp: Date.now(),
      status: 'confirmed',
      permissionStatus: 'granted',
      error: null,
      isStale: false,
    });

    expect(RouteService.getConfirmedOriginCoordinates()).toEqual({
      latitude: 11.0168,
      longitude: 76.9558,
    });

    apiClient.defaults.adapter = async (config: any) => ({
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
      data: {
        routes: [
          {
            route_id: 'osrm_route_0',
            name: 'Fastest Route',
            type: 'FASTEST',
            distance_meters: 1000,
            estimated_duration_seconds: 200,
            polyline: '_p~iF~ps|U_ulLnnqC',
            risk_level: 'UNKNOWN',
            safety_score: null,
          },
        ],
      },
    });

    const res = await RouteService.evaluateFromConfirmedOrigin({
      latitude: 11.0283,
      longitude: 76.9688,
    });
    expect(res.routes).toHaveLength(1);
  });
});
