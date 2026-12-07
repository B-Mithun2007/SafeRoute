/**
 * Emergency & Safe Facilities Service (Abhaya Grid Overpass Integration + Coimbatore Fallback)
 * Queries OpenStreetMap Overpass API for police stations, 24/7 & local pharmacies,
 * and hospitals/clinics either by viewport bounding box or center radius,
 * with spatial caching to avoid redundant requests while panning.
 */
import { Coordinates } from '../types/route';

export type FacilityType = 'police' | 'pharmacy' | 'hospital' | 'transit';

export interface SafetyFacility {
  id: string;
  name: string;
  type: FacilityType;
  address: string;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  open24Hours: boolean;
  isDemoData: boolean;
  sourceLabel: string;
}

export interface MapBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

const toRad = (deg: number) => (deg * Math.PI) / 180;

export const computeDistanceMeters = (a: Coordinates, b: Coordinates): number => {
  const R = 6371000;
  const dLat = toRad(b.latitude - a.latitude);
  const dLon = toRad(b.longitude - a.longitude);
  const lat1 = toRad(a.latitude);
  const lat2 = toRad(b.latitude);

  const h =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)));
};

export const formatDistance = (meters: number): string => {
  if (meters < 1000) return `${meters} m`;
  return `${(meters / 1000).toFixed(1)} km`;
};

// Lightweight in-memory viewport cache (keyed by rounded bounds)
const viewportCache = new Map<string, { facilities: SafetyFacility[]; isDemoData: boolean; ts: number }>();
const CACHE_TTL_MS = 120000;

export const FacilityService = {
  /**
   * Query nearby Police stations, Pharmacies (highlighting 24/7), and Hospitals
   * within a map bounding box (adapted from Abhaya Grid's Overpass bounds query).
   */
  async getFacilitiesInBounds(
    bounds: MapBounds,
    referenceCenter: Coordinates
  ): Promise<{ facilities: SafetyFacility[]; isDemoData: boolean }> {
    const cacheKey = `${bounds.south.toFixed(2)},${bounds.west.toFixed(2)},${bounds.north.toFixed(2)},${bounds.east.toFixed(2)}`;
    const cached = viewportCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return {
        facilities: cached.facilities.map((f) => ({
          ...f,
          distanceMeters: computeDistanceMeters(referenceCenter, {
            latitude: f.latitude,
            longitude: f.longitude,
          }),
        })),
        isDemoData: cached.isDemoData,
      };
    }

    try {
      const { south, west, north, east } = bounds;
      const overpassQuery = `
        [out:json][timeout:10];
        (
          node["amenity"="police"](${south},${west},${north},${east});
          way["amenity"="police"](${south},${west},${north},${east});
          node["amenity"="pharmacy"](${south},${west},${north},${east});
          way["amenity"="pharmacy"](${south},${west},${north},${east});
          node["amenity"~"hospital|clinic"](${south},${west},${north},${east});
        );
        out center 35;
      `;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5500);

      const response = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const data = await response.json();
        const elements = Array.isArray(data?.elements) ? data.elements : [];

        const mapped: SafetyFacility[] = elements
          .map((el: any) => {
            const lat = Number(el.lat || el.center?.lat);
            const lon = Number(el.lon || el.center?.lon);
            if (!lat || !lon) return null;

            const amenity = el.tags?.amenity;
            const type: FacilityType =
              amenity === 'police'
                ? 'police'
                : amenity === 'pharmacy'
                ? 'pharmacy'
                : 'hospital';

            const is24h =
              el.tags?.opening_hours === '24/7' ||
              el.tags?.['opening_hours:covid19'] === '24/7' ||
              type === 'police';

            const defaultName =
              type === 'police'
                ? 'Police Station'
                : type === 'pharmacy'
                ? is24h
                  ? '24/7 Pharmacy'
                  : 'Pharmacy'
                : 'Medical Facility';

            const street = [el.tags?.['addr:housenumber'], el.tags?.['addr:street']]
              .filter(Boolean)
              .join(' ');
            const address =
              street ||
              el.tags?.['addr:suburb'] ||
              el.tags?.['addr:city'] ||
              `${lat.toFixed(4)}, ${lon.toFixed(4)}`;

            return {
              id: `osm_${el.type}_${el.id}`,
              name: el.tags?.name || defaultName,
              type,
              address,
              latitude: lat,
              longitude: lon,
              distanceMeters: computeDistanceMeters(referenceCenter, { latitude: lat, longitude: lon }),
              open24Hours: is24h,
              isDemoData: false,
              sourceLabel: 'OpenStreetMap Overpass API',
            } as SafetyFacility;
          })
          .filter(Boolean)
          .sort((a: SafetyFacility, b: SafetyFacility) => a.distanceMeters - b.distanceMeters)
          .slice(0, 24);

        if (mapped.length > 0) {
          viewportCache.set(cacheKey, { facilities: mapped, isDemoData: false, ts: Date.now() });
          return { facilities: mapped, isDemoData: false };
        }
      }
    } catch {
      // Fall through cleanly to clearly labelled Coimbatore demo fallback
    }

    const demo = this._getCoimbatoreDemoFacilities(referenceCenter);
    return { facilities: demo, isDemoData: true };
  },

  /**
   * Radius convenience helper converting center + meters into viewport bounds.
   */
  async getNearbyFacilities(
    center: Coordinates,
    radiusMeters = 3000
  ): Promise<{ facilities: SafetyFacility[]; isDemoData: boolean }> {
    const latDelta = radiusMeters / 111320;
    const lngDelta = radiusMeters / (111320 * Math.cos(toRad(center.latitude)));

    return this.getFacilitiesInBounds(
      {
        south: center.latitude - latDelta,
        west: center.longitude - lngDelta,
        north: center.latitude + latDelta,
        east: center.longitude + lngDelta,
      },
      center
    );
  },

  _getCoimbatoreDemoFacilities(referenceCenter: Coordinates): SafetyFacility[] {
    const items: Omit<SafetyFacility, 'distanceMeters'>[] = [
      {
        id: 'demo_cbe_police_1',
        name: 'Gandhipuram B-4 Police Station (Demo Ref)',
        type: 'police',
        address: 'Crosscut Rd, Gandhipuram, Coimbatore',
        latitude: 11.0195,
        longitude: 76.9688,
        open24Hours: true,
        isDemoData: true,
        sourceLabel: 'Demo Fallback Reference (Offline)',
      },
      {
        id: 'demo_cbe_police_2',
        name: 'RS Puram B-2 Law & Order Station (Demo Ref)',
        type: 'police',
        address: 'Thadagam Main Rd, RS Puram, Coimbatore',
        latitude: 11.0074,
        longitude: 76.9498,
        open24Hours: true,
        isDemoData: true,
        sourceLabel: 'Demo Fallback Reference (Offline)',
      },
      {
        id: 'demo_cbe_pharm_1',
        name: 'Apollo 24/7 Pharmacy — DB Road (Demo Ref)',
        type: 'pharmacy',
        address: 'DB Road, RS Puram, Coimbatore 641002',
        latitude: 11.0096,
        longitude: 76.9519,
        open24Hours: true,
        isDemoData: true,
        sourceLabel: 'Demo Fallback Reference (Offline)',
      },
      {
        id: 'demo_cbe_pharm_2',
        name: 'MedPlus 24hr Pharmacy — Avinashi Rd (Demo Ref)',
        type: 'pharmacy',
        address: 'Avinashi Rd, Peelamedu, Coimbatore 641004',
        latitude: 11.0241,
        longitude: 77.0014,
        open24Hours: true,
        isDemoData: true,
        sourceLabel: 'Demo Fallback Reference (Offline)',
      },
      {
        id: 'demo_cbe_hosp_1',
        name: 'Coimbatore Medical College Hospital (Demo Ref)',
        type: 'hospital',
        address: 'Trichy Rd, Gopalapuram, Coimbatore 641018',
        latitude: 10.9968,
        longitude: 76.9708,
        open24Hours: true,
        isDemoData: true,
        sourceLabel: 'Demo Fallback Reference (Offline)',
      },
      {
        id: 'demo_cbe_hosp_2',
        name: 'PSG Hospitals Emergency Wing (Demo Ref)',
        type: 'hospital',
        address: 'Avinashi Rd, Peelamedu, Coimbatore 641004',
        latitude: 11.0196,
        longitude: 77.0067,
        open24Hours: true,
        isDemoData: true,
        sourceLabel: 'Demo Fallback Reference (Offline)',
      },
    ];

    return items
      .map((item) => ({
        ...item,
        distanceMeters: computeDistanceMeters(referenceCenter, {
          latitude: item.latitude,
          longitude: item.longitude,
        }),
      }))
      .sort((a, b) => a.distanceMeters - b.distanceMeters);
  },
};

export default FacilityService;
