/**
 * Incident Reporting, Historical/Temporal Filtering & Regional Risk Service.
 * Strictly separates:
 *  - Verified backend / community session reports
 *  - Isolated Coimbatore Synthetic Demonstration records (explicitly tagged)
 * Preserves Abhaya Grid's historical time-window & hour-of-day filtering and
 * regional radius breakdown without falsifying real crime provenance.
 */
import { apiClient } from './api';
import { Config } from '../constants/config';
import {
  HistoricalTimeWindow,
  IncidentCategory,
  IncidentReport,
  IncidentSeverity,
} from '../types/incident';
import { Coordinates } from '../types/route';
import { computeDistanceMeters } from './facilityService';

let localSubmittedReports: IncidentReport[] = [];

export interface IncidentFetchResult {
  incidents: IncidentReport[];
  verifiedCount: number;
  communitySessionCount: number;
  isDemoData: boolean;
  sourceMessage: string;
}

export interface IncidentSubmitResult {
  success: boolean;
  persistedToBackend: boolean;
  isLocalOnly: boolean;
  statusMessage: string;
  report: IncidentReport;
}

export interface RegionalSummary {
  total: number;
  verifiedCount: number;
  sessionCount: number;
  syntheticCount: number;
  breakdown: Record<string, number>;
  radiusKm: number;
}

export const CATEGORY_LABELS: Record<IncidentCategory, string> = {
  poor_lighting: 'Poor Street Lighting',
  harassment: 'Harassment / Stalking',
  isolated_road: 'Isolated / Deserted Stretch',
  suspicious_activity: 'Suspicious Activity',
  unsafe_crowd: 'Unruly Gathering',
  other: 'Environmental Hazard',
};

export const ALL_INCIDENT_CATEGORIES: IncidentCategory[] = [
  'poor_lighting',
  'harassment',
  'isolated_road',
  'suspicious_activity',
  'unsafe_crowd',
  'other',
];

export const IncidentService = {
  async getNearbyIncidents(lat: number, lng: number, radiusMeters = 3000): Promise<IncidentReport[]> {
    const result = await this.getNearbyIncidentsWithMeta(lat, lng, radiusMeters);
    return result.incidents;
  },

  /**
   * Fetch verified/backend reports + session community submissions.
   * Never silently injects synthetic points into verified arrays; synthetic demo points
   * must be retrieved explicitly via `getSyntheticDemoIncidents()`.
   */
  async getNearbyIncidentsWithMeta(
    lat: number,
    lng: number,
    radiusMeters = 3000
  ): Promise<IncidentFetchResult> {
    if (Config.FORCE_MOCK_API) {
      return {
        incidents: [...localSubmittedReports],
        verifiedCount: 0,
        communitySessionCount: localSubmittedReports.length,
        isDemoData: true,
        sourceMessage: 'Mock Mode Active — Showing community session submissions only.',
      };
    }

    try {
      const response = await apiClient.get('/api/reports', {
        params: { lat, lng, radius: radiusMeters },
      });
      const backendList: IncidentReport[] = (response.data || []).map((r: any) => ({
        ...r,
        provenance: 'verified_backend' as const,
        sourceLabel: 'SafeRoute Backend Database',
        verificationStatus: r.is_verified ? 'verified' : 'unverified',
        locationAccuracy: 'exact_pin' as const,
      }));
      return {
        incidents: [...localSubmittedReports, ...backendList],
        verifiedCount: backendList.length,
        communitySessionCount: localSubmittedReports.length,
        isDemoData: false,
        sourceMessage: 'Live SafeRoute Incident Feed',
      };
    } catch {
      return {
        incidents: [...localSubmittedReports],
        verifiedCount: 0,
        communitySessionCount: localSubmittedReports.length,
        isDemoData: true,
        sourceMessage:
          'Backend /api/reports unavailable — showing session community submissions. Toggle Synthetic Demo Layer for visual testing.',
      };
    }
  },

  /**
   * Isolated Synthetic Coimbatore Demonstration Dataset.
   * Clearly labelled as synthetic test records (NOT real NCRB or police reports).
   */
  getSyntheticDemoIncidents(): IncidentReport[] {
    const now = Date.now();
    const hourMs = 3600000;
    const dayMs = 86400000;

    return [
      {
        id: 'synth_cbe_1',
        category: 'poor_lighting',
        categoryLabel: CATEGORY_LABELS.poor_lighting,
        description: 'Synthetic demo record: streetlamp outage simulation along Crosscut side street.',
        latitude: 11.0199,
        longitude: 76.9649,
        locationName: 'Gandhipuram Crosscut (Synthetic Demo)',
        neighbourhood: 'Gandhipuram',
        severity: 'medium',
        reportedAt: new Date(now - 2 * hourMs).toISOString(),
        anonymous: true,
        status: 'active',
        provenance: 'synthetic_demo',
        sourceLabel: 'Synthetic Coimbatore Demo Layer (Not Real Data)',
        verificationStatus: 'synthetic_demo',
        locationAccuracy: 'synthetic_scattered',
      },
      {
        id: 'synth_cbe_2',
        category: 'isolated_road',
        categoryLabel: CATEGORY_LABELS.isolated_road,
        description: 'Synthetic demo record: quiet industrial perimeter stretch near Ukkadam bypass.',
        latitude: 10.9901,
        longitude: 76.9628,
        locationName: 'Ukkadam Bypass Perimeter (Synthetic Demo)',
        neighbourhood: 'Ukkadam',
        severity: 'high',
        reportedAt: new Date(now - 4 * dayMs).toISOString(),
        anonymous: true,
        status: 'active',
        provenance: 'synthetic_demo',
        sourceLabel: 'Synthetic Coimbatore Demo Layer (Not Real Data)',
        verificationStatus: 'synthetic_demo',
        locationAccuracy: 'synthetic_scattered',
      },
      {
        id: 'synth_cbe_3',
        category: 'suspicious_activity',
        categoryLabel: CATEGORY_LABELS.suspicious_activity,
        description: 'Synthetic demo record: late-night transit junction check-in simulation.',
        latitude: 10.9982,
        longitude: 76.9675,
        locationName: 'Town Hall Junction (Synthetic Demo)',
        neighbourhood: 'Town Hall',
        severity: 'medium',
        reportedAt: new Date(now - 14 * dayMs).toISOString(),
        anonymous: true,
        status: 'active',
        provenance: 'synthetic_demo',
        sourceLabel: 'Synthetic Coimbatore Demo Layer (Not Real Data)',
        verificationStatus: 'synthetic_demo',
        locationAccuracy: 'synthetic_scattered',
      },
      {
        id: 'synth_cbe_4',
        category: 'poor_lighting',
        categoryLabel: CATEGORY_LABELS.poor_lighting,
        description: 'Synthetic demo record: dimly lit feeder lane east of Peelamedu.',
        latitude: 11.0232,
        longitude: 77.0012,
        locationName: 'Peelamedu Side Lane (Synthetic Demo)',
        neighbourhood: 'Peelamedu',
        severity: 'low',
        reportedAt: new Date(now - 45 * dayMs).toISOString(),
        anonymous: true,
        status: 'active',
        provenance: 'synthetic_demo',
        sourceLabel: 'Synthetic Coimbatore Demo Layer (Not Real Data)',
        verificationStatus: 'synthetic_demo',
        locationAccuracy: 'synthetic_scattered',
      },
      {
        id: 'synth_cbe_5',
        category: 'harassment',
        categoryLabel: CATEGORY_LABELS.harassment,
        description: 'Synthetic demo record: late evening alert simulation near Singanallur terminal.',
        latitude: 10.9999,
        longitude: 77.0258,
        locationName: 'Singanallur Terminus (Synthetic Demo)',
        neighbourhood: 'Singanallur',
        severity: 'high',
        reportedAt: new Date(now - 120 * dayMs).toISOString(),
        anonymous: true,
        status: 'active',
        provenance: 'synthetic_demo',
        sourceLabel: 'Synthetic Coimbatore Demo Layer (Not Real Data)',
        verificationStatus: 'synthetic_demo',
        locationAccuracy: 'synthetic_scattered',
      },
      {
        id: 'synth_cbe_6',
        category: 'unsafe_crowd',
        categoryLabel: CATEGORY_LABELS.unsafe_crowd,
        description: 'Synthetic demo record: evening rush congestion simulation at RS Puram.',
        latitude: 11.0078,
        longitude: 76.9492,
        locationName: 'RS Puram West (Synthetic Demo)',
        neighbourhood: 'RS Puram',
        severity: 'medium',
        reportedAt: new Date(now - 240 * dayMs).toISOString(),
        anonymous: true,
        status: 'active',
        provenance: 'synthetic_demo',
        sourceLabel: 'Synthetic Coimbatore Demo Layer (Not Real Data)',
        verificationStatus: 'synthetic_demo',
        locationAccuracy: 'synthetic_scattered',
      },
    ];
  },

  /**
   * Apply Abhaya Grid's historical time window + planned travel hour range + category filters.
   * Correctly handles overnight hour windows (e.g., startHour = 22, endHour = 4).
   */
  filterIncidents(
    records: IncidentReport[],
    options: {
      categories?: IncidentCategory[];
      timeWindow?: HistoricalTimeWindow;
      startHour?: number;
      endHour?: number;
      filterByHour?: boolean;
    }
  ): IncidentReport[] {
    const {
      categories,
      timeWindow = 'all',
      startHour = 0,
      endHour = 23,
      filterByHour = false,
    } = options;

    let cutoffTime = 0;
    if (timeWindow !== 'all') {
      const now = new Date();
      const d = new Date(now);
      if (timeWindow === '1w') d.setDate(now.getDate() - 7);
      else if (timeWindow === '1m') d.setMonth(now.getMonth() - 1);
      else if (timeWindow === '6m') d.setMonth(now.getMonth() - 6);
      else if (timeWindow === '1y') d.setFullYear(now.getFullYear() - 1);
      else if (timeWindow === '2y') d.setFullYear(now.getFullYear() - 2);
      else if (timeWindow === '3y') d.setFullYear(now.getFullYear() - 3);
      cutoffTime = d.getTime();
    }

    return records.filter((rec) => {
      if (categories && categories.length > 0 && !categories.includes(rec.category)) {
        return false;
      }

      const ts = new Date(rec.reportedAt).getTime();
      if (cutoffTime > 0 && !isNaN(ts) && ts < cutoffTime) {
        return false;
      }

      if (filterByHour && !isNaN(ts)) {
        const hour = new Date(ts).getHours();
        if (startHour <= endHour) {
          if (hour < startHour || hour > endHour) return false;
        } else {
          // Overnight wraparound (e.g., 22:00 -> 04:00)
          if (hour < startHour && hour > endHour) return false;
        }
      }

      return true;
    });
  },

  /**
   * Compute regional radius risk summary (adapted from Abhaya Grid's 20km zone breakdown).
   */
  computeRegionalSummary(
    records: IncidentReport[],
    center: Coordinates,
    radiusKm: number
  ): RegionalSummary {
    const maxMeters = radiusKm * 1000;
    const breakdown: Record<string, number> = {};
    let total = 0;
    let verifiedCount = 0;
    let sessionCount = 0;
    let syntheticCount = 0;

    for (const r of records) {
      const dist = computeDistanceMeters(center, { latitude: r.latitude, longitude: r.longitude });
      if (dist <= maxMeters) {
        total++;
        const label = r.categoryLabel || CATEGORY_LABELS[r.category] || r.category;
        breakdown[label] = (breakdown[label] || 0) + 1;

        if (r.provenance === 'verified_backend') verifiedCount++;
        else if (r.provenance === 'synthetic_demo') syntheticCount++;
        else sessionCount++;
      }
    }

    return {
      total,
      verifiedCount,
      sessionCount,
      syntheticCount,
      breakdown,
      radiusKm,
    };
  },

  async submitReport(reportData: {
    category: IncidentCategory;
    description: string;
    latitude: number;
    longitude: number;
    severity: IncidentSeverity;
    anonymous: boolean;
    locationName?: string;
    reportedAt?: string;
    photoUri?: string;
  }): Promise<IncidentSubmitResult> {
    const newReport: IncidentReport = {
      id: 'rep_' + Math.random().toString(36).substring(2, 9),
      category: reportData.category,
      categoryLabel: CATEGORY_LABELS[reportData.category] || 'Safety Concern',
      description: reportData.description,
      latitude: reportData.latitude,
      longitude: reportData.longitude,
      locationName: reportData.locationName || 'Coimbatore Reported Location',
      severity: reportData.severity,
      reportedAt: reportData.reportedAt || new Date().toISOString(),
      anonymous: reportData.anonymous,
      status: 'active',
      provenance: 'community_session',
      sourceLabel: 'Community Session Submission (Local)',
      verificationStatus: 'unverified',
      locationAccuracy: 'exact_pin',
    };

    if (Config.FORCE_MOCK_API) {
      localSubmittedReports = [newReport, ...localSubmittedReports];
      return {
        success: true,
        persistedToBackend: false,
        isLocalOnly: true,
        statusMessage: 'Saved in local simulation mode (EXPO_PUBLIC_USE_MOCK_API=true).',
        report: newReport,
      };
    }

    try {
      const response = await apiClient.post('/api/reports', reportData);
      const serverReport: IncidentReport = response.data?.report || {
        ...newReport,
        id: response.data?.id || newReport.id,
        provenance: 'verified_backend',
        sourceLabel: 'SafeRoute Backend Database',
      };
      localSubmittedReports = [serverReport, ...localSubmittedReports];
      return {
        success: true,
        persistedToBackend: true,
        isLocalOnly: false,
        statusMessage: 'Confirmed and persisted to SafeRoute backend.',
        report: serverReport,
      };
    } catch (err: any) {
      const isEndpointMissing = err?.status === 404;
      const isNetworkDown = Boolean(err?.isNetworkError);

      if (isEndpointMissing || isNetworkDown) {
        localSubmittedReports = [newReport, ...localSubmittedReports];
        return {
          success: true,
          persistedToBackend: false,
          isLocalOnly: true,
          statusMessage: isEndpointMissing
            ? 'Backend /api/reports endpoint not yet deployed — saved to local session map preview only.'
            : 'Backend unreachable — saved locally to session map preview only.',
          report: newReport,
        };
      }

      throw err;
    }
  },
};

export default IncidentService;
