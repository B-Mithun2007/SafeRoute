/**
 * Incident Reporting, Spatial Heatmap, and Data Provenance Type Definitions.
 * Strictly separates verified records, official aggregates, community reports,
 * estimated geographical indicators, and synthetic demonstration records.
 */
import { Coordinates } from './route';

export type IncidentCategory =
  | 'harassment'
  | 'poor_lighting'
  | 'isolated_road'
  | 'suspicious_activity'
  | 'unsafe_crowd'
  | 'other';

export type IncidentSeverity = 'low' | 'medium' | 'high';

export type DataProvenance =
  | 'verified_backend'
  | 'community_session'
  | 'official_aggregate'
  | 'estimated_indicator'
  | 'synthetic_demo';

export type VerificationStatus = 'verified' | 'unverified' | 'synthetic_demo';

export type LocationAccuracy = 'exact_pin' | 'neighbourhood_approx' | 'synthetic_scattered';

export interface IncidentReport {
  id: string;
  category: IncidentCategory;
  categoryLabel: string;
  description: string;
  latitude: number;
  longitude: number;
  locationName?: string;
  neighbourhood?: string;
  severity: IncidentSeverity;
  reportedAt: string;
  anonymous: boolean;
  status?: 'active' | 'investigating' | 'resolved';
  provenance?: DataProvenance;
  sourceLabel?: string;
  verificationStatus?: VerificationStatus;
  locationAccuracy?: LocationAccuracy;
}

export type TimeOfDayFilter = 'all' | 'morning' | 'afternoon' | 'evening' | 'night';

export type HistoricalTimeWindow = '1w' | '1m' | '6m' | '1y' | '2y' | '3y' | 'all';

export interface HeatmapSegment {
  id: string;
  title: string;
  riskLevel: 'LOW_RISK' | 'MODERATE_RISK' | 'HIGH_RISK';
  safetyScore: number;
  lightingRating: number;
  crowdDensity: number;
  recentIncidentsCount: number;
  timeOfDay: TimeOfDayFilter;
  coordinates: Coordinates[];
  description: string;
  provenance?: DataProvenance;
}

export interface CoimbatoreZone {
  id: string;
  name: string;
  pinCode: string;
  center: Coordinates;
  polygon: Coordinates[];
  description: string;
  roadType: string;
  estimatedLightingLevel: 'High' | 'Moderate' | 'Variable';
}
