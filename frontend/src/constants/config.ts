/**
 * Global application configuration and environment defaults.
 * Configured for Coimbatore, Tamil Nadu, India geospatial operations.
 */
import { Platform } from 'react-native';

const getPlatformApiHost = (): string => {
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8000';
  }
  return 'http://localhost:8000';
};

export const Config = {
  APP_NAME: 'SafeRoute-AI',
  TAGLINE: 'Navigate Smarter. Travel Safer.',
  VERSION: '1.0.0',

  API_BASE_URL: process.env.EXPO_PUBLIC_API_BASE_URL || getPlatformApiHost(),
  API_TIMEOUT_MS: 12000,

  FORCE_MOCK_API: process.env.EXPO_PUBLIC_USE_MOCK_API === 'true',
  AUTO_FALLBACK_TO_MOCK: process.env.EXPO_PUBLIC_AUTO_FALLBACK === 'true',

  // Primary Geospatial Focus: Coimbatore, Tamil Nadu, India
  // Used ONLY as map default when device GPS is unavailable — never treated as confirmed GPS.
  DEFAULT_CITY: 'Coimbatore',
  DEFAULT_STATE: 'Tamil Nadu',
  DEFAULT_COUNTRY_CODE: 'in',
  DEFAULT_REGION: {
    latitude: 11.0168,
    longitude: 76.9558,
    latitudeDelta: 0.08,
    longitudeDelta: 0.08,
  },
  COIMBATORE_BOUNDS: {
    south: 10.89,
    west: 76.86,
    north: 11.14,
    east: 77.09,
  },
  FALLBACK_LOCATION_LABEL: 'Coimbatore, Tamil Nadu (Default Fallback)',
  STORAGE_KEYS: {
    AUTH_TOKEN: '@saferoute_auth_token',
    USER_PROFILE: '@saferoute_user_profile',
    ONBOARDING_COMPLETED: '@saferoute_onboarding_completed',
    TRAVEL_PREFERENCES: '@saferoute_travel_preferences',
    EMERGENCY_CONTACTS: '@saferoute_emergency_contacts',
    RECENT_DESTINATIONS: '@saferoute_recent_destinations',
  },
};

export default Config;
