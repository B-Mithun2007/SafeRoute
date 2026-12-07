/**
 * Safety Scoring, Coimbatore Neighbourhood Reference Zones, and Heatmap Service.
 *
 * NOTE: The backend does not currently expose `/api/safety/heatmap` or
 * `/api/v1/safety-score`. Route-level safety evaluation is served exclusively
 * by `POST /api/v1/routes/evaluate` (via `routeService.ts`).
 *
 * Never fabricates LOW_RISK scores or heatmap segments when backend endpoints
 * are unavailable.
 */
import { Config } from '../constants/config';
import { CoimbatoreZone, HeatmapSegment, TimeOfDayFilter } from '../types/incident';
import { Coordinates, RiskLevel } from '../types/route';

export const HEATMAP_API_AVAILABLE = false;
export const SAFETY_SCORE_API_AVAILABLE = false;

export interface CoordinateSafetyResult {
  safetyScore: number | null;
  riskLevel: RiskLevel;
  lighting: number | null;
  incidentsNearby: number | null;
  isDemoData: boolean;
  disclaimer: string;
}

export interface HeatmapFetchResult {
  segments: HeatmapSegment[];
  isDemoData: boolean;
}

/**
 * Coimbatore City Neighbourhood Reference Zones (WGS 84)
 * Derived from public municipal area centers & PIN code boundaries for geographic exploration.
 */
export const COIMBATORE_ZONES: CoimbatoreZone[] = [
  {
    id: 'cbe_zone_gandhipuram',
    name: 'Gandhipuram & Crosscut Corridor',
    pinCode: '641012',
    center: { latitude: 11.0183, longitude: 76.9674 },
    polygon: [
      { latitude: 11.024, longitude: 76.961 },
      { latitude: 11.024, longitude: 76.974 },
      { latitude: 11.012, longitude: 76.974 },
      { latitude: 11.012, longitude: 76.961 },
    ],
    description: 'Central commercial transit hub with high bus terminal pedestrian flow.',
    roadType: 'Primary Arterial & Commercial Streets',
    estimatedLightingLevel: 'High',
  },
  {
    id: 'cbe_zone_rspuram',
    name: 'RS Puram & DB Road',
    pinCode: '641002',
    center: { latitude: 11.0089, longitude: 76.9502 },
    polygon: [
      { latitude: 11.015, longitude: 76.943 },
      { latitude: 11.015, longitude: 76.957 },
      { latitude: 11.002, longitude: 76.957 },
      { latitude: 11.002, longitude: 76.943 },
    ],
    description: 'Grid-planned residential and retail district west of Town Hall.',
    roadType: 'Urban Retail Grid & Tree-lined Avenues',
    estimatedLightingLevel: 'High',
  },
  {
    id: 'cbe_zone_racecourse',
    name: 'Race Course & Gopalapuram',
    pinCode: '641018',
    center: { latitude: 10.9998, longitude: 76.9765 },
    polygon: [
      { latitude: 11.007, longitude: 76.968 },
      { latitude: 11.007, longitude: 76.985 },
      { latitude: 10.993, longitude: 76.985 },
      { latitude: 10.993, longitude: 76.968 },
    ],
    description: 'Institutional, medical college, and pedestrian walkway ring.',
    roadType: 'Institutional Loop & Pedestrian Track',
    estimatedLightingLevel: 'High',
  },
  {
    id: 'cbe_zone_peelamedu',
    name: 'Peelamedu & Avinashi Corridor',
    pinCode: '641004',
    center: { latitude: 11.0247, longitude: 77.0028 },
    polygon: [
      { latitude: 11.034, longitude: 76.992 },
      { latitude: 11.034, longitude: 77.015 },
      { latitude: 11.015, longitude: 77.015 },
      { latitude: 11.015, longitude: 76.992 },
    ],
    description: 'University, hospital, and airport arterial highway zone.',
    roadType: 'National Highway Arterial & Campus Streets',
    estimatedLightingLevel: 'Moderate',
  },
  {
    id: 'cbe_zone_saibaba',
    name: 'Saibaba Colony & MTP Road',
    pinCode: '641011',
    center: { latitude: 11.0279, longitude: 76.9459 },
    polygon: [
      { latitude: 11.036, longitude: 76.938 },
      { latitude: 11.036, longitude: 76.954 },
      { latitude: 11.020, longitude: 76.954 },
      { latitude: 11.020, longitude: 76.938 },
    ],
    description: 'Mixed residential neighbourhoods along Mettupalayam highway.',
    roadType: 'Highway & Residential Cross-Streets',
    estimatedLightingLevel: 'Moderate',
  },
  {
    id: 'cbe_zone_singanallur',
    name: 'Singanallur & Trichy Road',
    pinCode: '641005',
    center: { latitude: 10.9988, longitude: 77.0281 },
    polygon: [
      { latitude: 11.008, longitude: 77.018 },
      { latitude: 11.008, longitude: 77.038 },
      { latitude: 10.989, longitude: 77.038 },
      { latitude: 10.989, longitude: 77.018 },
    ],
    description: 'Eastern transit junction, industrial perimeter, and lakefront stretch.',
    roadType: 'Transit Junction & Lakefront Perimeter',
    estimatedLightingLevel: 'Variable',
  },
];

export const OFFICIAL_STATE_CONTEXT = {
  region: 'Tamil Nadu (State-Level NCRB Aggregate Reference)',
  note:
    'Abhaya Grid references state-level NCRB aggregates (2001–2012). State totals are NOT street-level Coimbatore crime coordinates and are shown strictly as macro context.',
};

export const SafetyService = {
  /**
   * Identify nearest Coimbatore reference zone for a coordinate.
   */
  findNearestCoimbatoreZone(coords: Coordinates): CoimbatoreZone {
    let best = COIMBATORE_ZONES[0];
    let bestDist = Number.MAX_VALUE;
    for (const z of COIMBATORE_ZONES) {
      const d = Math.hypot(coords.latitude - z.center.latitude, coords.longitude - z.center.longitude);
      if (d < bestDist) {
        bestDist = d;
        best = z;
      }
    }
    return best;
  },

  /**
   * Get safety rating for a specific geographic coordinate.
   * Returns UNKNOWN rather than fabricating a verified rating when backend scoring is unavailable.
   */
  async getCoordinateSafety(_lat: number, _lng: number): Promise<CoordinateSafetyResult> {
    return {
      safetyScore: null,
      riskLevel: 'UNKNOWN',
      lighting: null,
      incidentsNearby: null,
      isDemoData: false,
      disclaimer:
        'Standalone coordinate safety endpoint is unavailable. Use route evaluation or view unverified status.',
    };
  },

  async getHeatmapSegments(
    centerLat: number,
    centerLng: number,
    timeFilter: TimeOfDayFilter = 'all'
  ): Promise<HeatmapSegment[]> {
    const res = await this.getHeatmapSegmentsWithMeta(centerLat, centerLng, timeFilter);
    return res.segments;
  },

  async getHeatmapSegmentsWithMeta(
    _centerLat: number,
    _centerLng: number,
    timeFilter: TimeOfDayFilter = 'all'
  ): Promise<HeatmapFetchResult> {
    if (Config.FORCE_MOCK_API) {
      return {
        segments: this._generateCoimbatoreDemoSegments(timeFilter),
        isDemoData: true,
      };
    }
    return {
      segments: [],
      isDemoData: false,
    };
  },

  _generateCoimbatoreDemoSegments(filter: TimeOfDayFilter): HeatmapSegment[] {
    const isNight = filter === 'night' || filter === 'evening';

    return [
      {
        id: 'cbe_seg_db_road',
        title: 'RS Puram — DB Road Corridor (Demo)',
        riskLevel: 'UNKNOWN',
        safetyScore: 0,
        lightingRating: 0,
        crowdDensity: 0,
        recentIncidentsCount: 0,
        timeOfDay: 'all',
        provenance: 'synthetic_demo',
        description:
          'Demo corridor preview shown only when EXPO_PUBLIC_USE_MOCK_API=true.',
        coordinates: [
          { latitude: 11.0135, longitude: 76.9499 },
          { latitude: 11.0089, longitude: 76.9502 },
          { latitude: 11.0038, longitude: 76.9506 },
        ],
      },
      {
        id: 'cbe_seg_avinashi',
        title: 'Avinashi Road — Peelamedu Stretch (Demo)',
        riskLevel: 'MODERATE_RISK',
        safetyScore: isNight ? 58 : 70,
        lightingRating: 0.65,
        crowdDensity: 0.55,
        recentIncidentsCount: 1,
        timeOfDay: isNight ? 'night' : 'evening',
        provenance: 'synthetic_demo',
        description:
          'Synthetic corridor preview: high-speed arterial road with intermittent pedestrian crossings.',
        coordinates: [
          { latitude: 11.0185, longitude: 76.9825 },
          { latitude: 11.0221, longitude: 76.9935 },
          { latitude: 11.0254, longitude: 77.0042 },
        ],
      },
      {
        id: 'cbe_seg_ukkadam_bypass',
        title: 'Ukkadam — Industrial Lake Perimeter (Demo)',
        riskLevel: 'HIGH_RISK',
        safetyScore: isNight ? 34 : 48,
        lightingRating: 0.28,
        crowdDensity: 0.2,
        recentIncidentsCount: 2,
        timeOfDay: 'night',
        provenance: 'synthetic_demo',
        description:
          'Synthetic corridor preview: lower foot traffic and sparse lighting after late evening hours.',
        coordinates: [
          { latitude: 10.9912, longitude: 76.9565 },
          { latitude: 10.9885, longitude: 76.9612 },
          { latitude: 10.9862, longitude: 76.9668 },
        ],
      },
    ];
  },
};

export default SafetyService;
