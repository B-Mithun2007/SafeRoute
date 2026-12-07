/**
 * Geographical, Routing, and Safety Scoring Type Definitions.
 */
export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface LocationPoint {
  name: string;
  address?: string;
  coordinates: Coordinates;
}

export type RiskLevel = 'LOW_RISK' | 'MODERATE_RISK' | 'HIGH_RISK' | 'UNKNOWN';

export interface RouteDataCoverage {
  hasIncidentData: boolean;
  hasSafetyZoneData: boolean;
  hasLightingData: boolean;
  coverageStatus: 'FULL' | 'PARTIAL' | 'NO_DATA';
  coverageRatio?: number;
  coverageNote?: string | null;
  latestIncidentAt?: string | null;
}

export type RouteTag = 'LOWEST_ESTIMATED_RISK' | 'FASTEST' | 'ALTERNATIVE';

export interface RouteOption {
  id: string;
  name: string;
  type: 'RECOMMENDED' | 'FASTEST' | 'ALTERNATIVE';
  tags?: RouteTag[];
  distanceMeters: number;
  durationSeconds: number;
  safetyScore: number | null; // 0 to 100, or null when UNKNOWN
  riskScore?: number | null;
  riskLevel: RiskLevel;
  reportedConcernsCount: number;
  verifiedConcernsCount?: number;
  unverifiedConcernsCount?: number;
  wellLitPercentage: number | null; // null when lighting data is unavailable
  isBackendGenerated: boolean;
  coordinates: Coordinates[];
  description: string;
  explanations?: string[];
  dataCoverage?: RouteDataCoverage | null;
  scoringMode?: string | null;
  modelVersion?: string | null;
  highlightPill?: string;
}

export interface RouteEvaluationRequest {
  origin: Coordinates;
  destination: Coordinates;
  travelMode?: 'walking' | 'driving';
  preferences?: {
    prioritize_lighting?: boolean;
    avoid_high_incident_zones?: boolean;
    max_detour_percent?: number;
  };
}

export interface RouteEvaluationResponse {
  routes: RouteOption[];
  disclaimer: string;
  evaluatedAt?: string;
}
