/**
 * Route Calculation and Safety Evaluation Service.
 * Connects to POST /api/v1/routes/evaluate and maps backend responses
 * without fabricating safety scores or lighting data.
 */
import { apiClient } from './api';
import { Config } from '../constants/config';
import { getConfirmedRouteOrigin } from './locationBridge';
import {
  Coordinates,
  RiskLevel,
  RouteDataCoverage,
  RouteEvaluationRequest,
  RouteOption,
  RouteTag,
} from '../types/route';

const VALID_RISK_LEVELS = new Set<RiskLevel>([
  'LOW_RISK',
  'MODERATE_RISK',
  'HIGH_RISK',
  'UNKNOWN',
]);

const isValidCoordinate = (coord: any): coord is Coordinates =>
  coord !== null &&
  typeof coord === 'object' &&
  typeof coord.latitude === 'number' &&
  Number.isFinite(coord.latitude) &&
  coord.latitude >= -90 &&
  coord.latitude <= 90 &&
  typeof coord.longitude === 'number' &&
  Number.isFinite(coord.longitude) &&
  coord.longitude >= -180 &&
  coord.longitude <= 180;

/**
 * Decodes a Google/OSRM Encoded Polyline (precision 5) string into Coordinates.
 * Throws an Error on empty or malformed/truncated polylines rather than
 * silently fabricating straight-line geometry.
 */
export const decodePolyline = (encoded: string, precision = 5): Coordinates[] => {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    throw new Error('Route polyline is empty.');
  }

  const coordinates: Coordinates[] = [];
  const factor = Math.pow(10, precision);
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    for (const isLng of [false, true]) {
      let shift = 0;
      let result = 0;

      while (true) {
        if (index >= encoded.length) {
          throw new Error('Route polyline is truncated or malformed.');
        }
        const byte = encoded.charCodeAt(index) - 63;
        index += 1;
        if (byte < 0) {
          throw new Error('Route polyline contains invalid characters.');
        }
        result |= (byte & 0x1f) << shift;
        shift += 5;
        if (byte < 0x20) {
          break;
        }
      }

      const delta = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
      if (isLng) {
        lng += delta;
      } else {
        lat += delta;
      }
    }

    coordinates.push({
      latitude: Number((lat / factor).toFixed(precision)),
      longitude: Number((lng / factor).toFixed(precision)),
    });
  }

  if (coordinates.length < 2) {
    throw new Error('Decoded route polyline must contain at least 2 coordinates.');
  }

  return coordinates;
};

const mapDataCoverage = (raw: any): RouteDataCoverage | null => {
  if (!raw || typeof raw !== 'object') return null;
  return {
    hasIncidentData: Boolean(raw.has_incident_data),
    hasSafetyZoneData: Boolean(raw.has_safety_zone_data),
    hasLightingData: Boolean(raw.has_lighting_data),
    coverageStatus: raw.coverage_status || 'NO_DATA',
    coverageRatio: typeof raw.coverage_ratio === 'number' ? raw.coverage_ratio : undefined,
    coverageNote: raw.coverage_note ?? null,
    latestIncidentAt: raw.latest_incident_at ?? null,
  };
};

export const mapBackendRoute = (r: any): RouteOption => {
  const riskLevel: RiskLevel = VALID_RISK_LEVELS.has(r.risk_level) ? r.risk_level : 'UNKNOWN';
  const safetyScore: number | null =
    typeof r.safety_score === 'number' && Number.isFinite(r.safety_score) ? r.safety_score : null;
  const riskScore: number | null =
    typeof r.risk_score === 'number' && Number.isFinite(r.risk_score) ? r.risk_score : null;

  const isKnownSafest = r.type === 'SAFEST' && riskLevel !== 'UNKNOWN' && safetyScore !== null;
  const mappedType: RouteOption['type'] = isKnownSafest
    ? 'RECOMMENDED'
    : r.type === 'FASTEST'
    ? 'FASTEST'
    : 'ALTERNATIVE';

  const rawLighting = r.safety_factors?.well_lit_segments_ratio;
  const wellLitPercentage: number | null =
    typeof rawLighting === 'number' && Number.isFinite(rawLighting)
      ? Math.round(rawLighting * 100)
      : null;

  const incidentCount =
    r.safety_factors?.incident_count ??
    r.safety_factors?.incident_count_within_100m ??
    0;

  let coordinates: Coordinates[];
  if (Array.isArray(r.coordinates) && r.coordinates.length >= 2 && r.coordinates.every(isValidCoordinate)) {
    coordinates = r.coordinates;
  } else {
    coordinates = decodePolyline(r.polyline);
  }

  const explanations: string[] = Array.isArray(r.explanations)
    ? r.explanations.filter((item: unknown): item is string => typeof item === 'string')
    : [];

  const description =
    explanations.length > 0
      ? explanations[0]
      : riskLevel === 'UNKNOWN'
      ? 'Insufficient safety data exists to assess this route reliably.'
      : 'Evaluated by SafeRoute-AI route safety service.';

  const validTags: RouteTag[] = Array.isArray(r.tags)
    ? r.tags.filter(
        (t: unknown): t is RouteTag =>
          t === 'LOWEST_ESTIMATED_RISK' || t === 'FASTEST' || t === 'ALTERNATIVE'
      )
    : [];

  return {
    id: r.route_id || r.id,
    name: r.name || (isKnownSafest ? 'Lowest Estimated Risk Route' : mappedType === 'FASTEST' ? 'Fastest Route' : 'Alternative Route'),
    type: mappedType,
    tags: validTags,
    distanceMeters: typeof r.distance_meters === 'number' ? r.distance_meters : 0,
    durationSeconds: typeof r.estimated_duration_seconds === 'number' ? r.estimated_duration_seconds : 0,
    safetyScore,
    riskScore,
    riskLevel,
    reportedConcernsCount: incidentCount,
    verifiedConcernsCount: r.safety_factors?.verified_incident_count,
    unverifiedConcernsCount: r.safety_factors?.unverified_incident_count,
    wellLitPercentage,
    isBackendGenerated: true,
    coordinates,
    description,
    explanations,
    dataCoverage: mapDataCoverage(r.data_coverage),
    scoringMode: r.scoring_mode ?? null,
    modelVersion: r.model_version ?? null,
    highlightPill: isKnownSafest
      ? 'Lowest Estimated Risk'
      : mappedType === 'FASTEST'
      ? 'Fastest Route'
      : undefined,
  };
};

export const RouteService = {
  /**
   * Retrieves confirmed origin coordinates `{ latitude, longitude }` from shared
   * location state ONLY when real GPS status === 'confirmed', or returns null.
   */
  getConfirmedOriginCoordinates(): Coordinates | null {
    const confirmed = getConfirmedRouteOrigin();
    if (!confirmed) return null;
    return {
      latitude: confirmed.originLatitude,
      longitude: confirmed.originLongitude,
    };
  },

  /**
   * Convenience wrapper for backend route evaluation that automatically uses
   * the confirmed current GPS location as `origin`. Rejects if GPS is unconfirmed.
   */
  async evaluateFromConfirmedOrigin(
    destination: Coordinates,
    travelMode: 'walking' | 'driving' = 'driving',
    preferences?: RouteEvaluationRequest['preferences']
  ): Promise<{ routes: RouteOption[]; isMock: boolean; disclaimer?: string }> {
    const confirmedOrigin = this.getConfirmedOriginCoordinates();
    if (!confirmedOrigin) {
      throw new Error(
        'Cannot evaluate route from current location: GPS coordinates are not confirmed yet.'
      );
    }
    return this.evaluateRoutes({
      origin: confirmedOrigin,
      destination,
      travelMode,
      preferences,
    });
  },

  /**
   * Request alternative routes evaluated for safety from the FastAPI backend.
   */
  async evaluateRoutes(
    request: RouteEvaluationRequest
  ): Promise<{ routes: RouteOption[]; isMock: boolean; disclaimer?: string }> {
    if (Config.FORCE_MOCK_API) {
      return {
        routes: this._generateSampleRoutes(request.origin, request.destination),
        isMock: true,
        disclaimer: 'Development sample routes only.',
      };
    }

    const payload = {
      origin: request.origin,
      destination: request.destination,
      travel_mode: request.travelMode || 'driving',
      ...(request.preferences ? { preferences: request.preferences } : {}),
    };

    try {
      const response = await apiClient.post('/api/v1/routes/evaluate', payload);
      const rawRoutes = Array.isArray(response.data?.routes) ? response.data.routes : [];
      const routes: RouteOption[] = rawRoutes.map(mapBackendRoute);

      return {
        routes,
        isMock: false,
        disclaimer: typeof response.data?.disclaimer === 'string' ? response.data.disclaimer : undefined,
      };
    } catch (error: any) {
      if (Config.AUTO_FALLBACK_TO_MOCK && (error?.status === 404 || error?.isNetworkError)) {
        console.warn('[RouteService] Backend routing endpoint unavailable. Returning clearly labelled sample corridors.');
        return {
          routes: this._generateSampleRoutes(request.origin, request.destination),
          isMock: true,
          disclaimer: 'Development sample routes only.',
        };
      }
      throw error;
    }
  },

  /**
   * Generates sample routes ONLY when EXPO_PUBLIC_USE_MOCK_API=true.
   */
  _generateSampleRoutes(origin: Coordinates, destination: Coordinates): RouteOption[] {
    const latDiff = destination.latitude - origin.latitude;
    const lngDiff = destination.longitude - origin.longitude;

    return [
      {
        id: 'route_sample_safest',
        name: 'Development Sample Route 1',
        type: 'RECOMMENDED',
        distanceMeters: 1950,
        durationSeconds: 1440,
        safetyScore: 91,
        riskLevel: 'LOW_RISK',
        reportedConcernsCount: 0,
        wellLitPercentage: null,
        isBackendGenerated: false,
        coordinates: [
          { latitude: origin.latitude, longitude: origin.longitude },
          { latitude: origin.latitude + latDiff * 0.5, longitude: origin.longitude + lngDiff * 0.35 },
          { latitude: destination.latitude, longitude: destination.longitude },
        ],
        description: 'Development sample route.',
      },
    ];
  },

  _decodePolyline(encoded: string): Coordinates[] {
    return decodePolyline(encoded);
  },
};

export default RouteService;
