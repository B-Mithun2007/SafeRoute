/**
 * Geocoding & Place Search Service (India & Coimbatore Geospatial Scope)
 * Supports searching Indian cities, towns, Coimbatore neighbourhoods,
 * streets, and 6-digit PIN codes via OpenStreetMap Nominatim (`countrycodes=in`),
 * with offline Coimbatore landmark & PIN code fallback.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Config } from '../constants/config';

export interface PlaceSuggestion {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  pinCode?: string;
  type: 'recent' | 'popular' | 'transit' | 'search' | 'pincode';
}

export const COIMBATORE_CURATED_PLACES: PlaceSuggestion[] = [
  {
    id: 'cbe_gandhipuram',
    name: 'Gandhipuram Central Bus Stand',
    address: 'Crosscut Road, Gandhipuram, Coimbatore 641012',
    latitude: 11.0183,
    longitude: 76.9674,
    pinCode: '641012',
    type: 'transit',
  },
  {
    id: 'cbe_rspuram',
    name: 'RS Puram (DB Road)',
    address: 'Diwan Bahadur Road, RS Puram, Coimbatore 641002',
    latitude: 11.0089,
    longitude: 76.9502,
    pinCode: '641002',
    type: 'popular',
  },
  {
    id: 'cbe_junction',
    name: 'Coimbatore Junction Railway Station',
    address: 'State Bank Road, Gopalapuram, Coimbatore 641001',
    latitude: 10.9974,
    longitude: 76.9661,
    pinCode: '641001',
    type: 'transit',
  },
  {
    id: 'cbe_peelamedu',
    name: 'Peelamedu / PSG Tech Corridor',
    address: 'Avinashi Road, Peelamedu, Coimbatore 641004',
    latitude: 11.0247,
    longitude: 77.0028,
    pinCode: '641004',
    type: 'popular',
  },
  {
    id: 'cbe_racecourse',
    name: 'Race Course Road',
    address: 'Thomas Park, Race Course, Coimbatore 641018',
    latitude: 10.9998,
    longitude: 76.9765,
    pinCode: '641018',
    type: 'popular',
  },
  {
    id: 'cbe_saibaba',
    name: 'Saibaba Colony',
    address: 'Mettupalayam Road, Saibaba Colony, Coimbatore 641011',
    latitude: 11.0279,
    longitude: 76.9459,
    pinCode: '641011',
    type: 'popular',
  },
  {
    id: 'cbe_singanallur',
    name: 'Singanallur Bus Terminus',
    address: 'Trichy Road, Singanallur, Coimbatore 641005',
    latitude: 10.9988,
    longitude: 77.0281,
    pinCode: '641005',
    type: 'transit',
  },
  {
    id: 'cbe_saravanampatti',
    name: 'Saravanampatti IT Park',
    address: 'Sathy Road, Saravanampatti, Coimbatore 641035',
    latitude: 11.0797,
    longitude: 77.0041,
    pinCode: '641035',
    type: 'popular',
  },
];

export const GeocodingService = {
  /**
   * Searches Indian cities, neighbourhoods, streets, and 6-digit PIN codes
   * using OpenStreetMap Nominatim (`countrycodes=in`), biased toward Coimbatore.
   */
  async searchPlaces(query: string): Promise<PlaceSuggestion[]> {
    const trimmed = query.trim();
    if (!trimmed) {
      return this.getRecentDestinations();
    }

    const isPinCode = /^\d{6}$/.test(trimmed);
    const { west, north, east, south } = Config.COIMBATORE_BOUNDS;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);

      // Search within India; bias viewbox around Coimbatore without hard-excluding other Indian cities
      const searchQuery = isPinCode ? `${trimmed}, India` : trimmed;
      const url =
        `https://nominatim.openstreetmap.org/search?format=json` +
        `&q=${encodeURIComponent(searchQuery)}` +
        `&countrycodes=in` +
        `&viewbox=${west},${north},${east},${south}` +
        `&limit=8&addressdetails=1`;

      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'Accept-Language': 'en',
        },
      });

      clearTimeout(timeoutId);

      if (response.ok) {
        const rawResults = await response.json();
        if (Array.isArray(rawResults) && rawResults.length > 0) {
          return rawResults.map((item: any, idx: number) => {
            const displayNameParts = (item.display_name || '').split(',');
            const primaryName =
              displayNameParts[0]?.trim() ||
              item.address?.suburb ||
              item.address?.city ||
              item.name ||
              'Location';
            const secondaryAddress = displayNameParts.slice(1).join(',').trim();
            const postcode = item.address?.postcode;

            return {
              id: `osm_${item.place_id || idx}_${Date.now()}`,
              name: isPinCode && postcode ? `${postcode} — ${primaryName}` : primaryName,
              address: secondaryAddress || item.display_name || 'Tamil Nadu, India',
              latitude: parseFloat(item.lat),
              longitude: parseFloat(item.lon),
              pinCode: postcode,
              type: isPinCode ? ('pincode' as const) : ('search' as const),
            };
          });
        }
      }
    } catch (err: any) {
      console.warn('[GeocodingService] Online Nominatim lookup fallback:', err?.message);
    }

    // Fallback: match curated Coimbatore neighbourhoods & PIN codes locally
    const lower = trimmed.toLowerCase();
    return COIMBATORE_CURATED_PLACES.filter(
      (p) =>
        p.name.toLowerCase().includes(lower) ||
        p.address.toLowerCase().includes(lower) ||
        (p.pinCode && p.pinCode.includes(lower))
    );
  },

  async getRecentDestinations(): Promise<PlaceSuggestion[]> {
    try {
      const stored = await AsyncStorage.getItem(Config.STORAGE_KEYS.RECENT_DESTINATIONS);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {
      // Continue to Coimbatore curated defaults
    }
    return COIMBATORE_CURATED_PLACES;
  },

  async saveRecentDestination(place: PlaceSuggestion): Promise<void> {
    try {
      const current = await this.getRecentDestinations();
      const filtered = current.filter(
        (p) =>
          Math.abs(p.latitude - place.latitude) > 0.0001 ||
          Math.abs(p.longitude - place.longitude) > 0.0001
      );
      const updated = [{ ...place, type: 'recent' as const }, ...filtered].slice(0, 10);
      await AsyncStorage.setItem(Config.STORAGE_KEYS.RECENT_DESTINATIONS, JSON.stringify(updated));
    } catch (err) {
      console.warn('[GeocodingService] Failed to save recent place:', err);
    }
  },
};

export default GeocodingService;
