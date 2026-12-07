/**
 * LocationContext
 * Real-time device & browser GPS detection, cross-platform permission handling,
 * and shared confirmed coordinate state for SafeRoute UI and backend route evaluation.
 *
 * IMPORTANT:
 * - Coordinates remain `null` until valid GPS coordinates are obtained.
 * - Never substitutes hardcoded fallback coordinates as confirmed GPS data.
 */
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  ReactNode,
} from 'react';
import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import { Coordinates, LocationPoint } from '../types/route';
import {
  _syncLocationSnapshot,
  ConfirmedOriginCoordinates,
  formatCoordinates,
  LocationPermissionStatus,
  LocationStatus,
} from '../services/locationBridge';

export type LocationPermissionState = 'undetermined' | 'granted' | 'denied' | 'disabled';

export interface LocationContextType {
  // Primary structured geolocation interface
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  timestamp: number | null;
  status: LocationStatus;
  permissionStatus: LocationPermissionStatus;
  isLoading: boolean;
  isConfirmed: boolean;
  isStale: boolean;
  error: string | null;
  canOpenSettings: boolean;
  retryLocation: () => Promise<void>;
  openLocationSettings: () => Promise<void>;
  getConfirmedOrigin: () => ConfirmedOriginCoordinates | null;

  // Address & existing consumer compatibility fields
  currentLocation: Coordinates | null;
  currentAddress: string;
  hasPermission: boolean | null;
  permissionState: LocationPermissionState;
  isLoadingLocation: boolean;
  errorMsg: string | null;
  refreshLocation: () => Promise<void>;
  asLocationPoint: LocationPoint | null;
}

const LocationContext = createContext<LocationContextType | undefined>(undefined);

const GPS_TIMEOUT_MS = 12000;

const isValidCoordinatePair = (lat: unknown, lng: unknown): lat is number => {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
};

async function reverseGeocodePosition(lat: number, lng: number): Promise<string> {
  if (Platform.OS === 'web') {
    try {
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 4500);
      const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=16&addressdetails=1`;
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'Accept-Language': 'en' },
      });
      clearTimeout(id);
      if (res.ok) {
        const data = await res.json();
        const addr = data?.address;
        if (addr) {
          const parts = [
            addr.road || addr.neighbourhood || addr.suburb,
            addr.city || addr.town || addr.village || addr.state_district,
            addr.state,
          ].filter(Boolean);
          if (parts.length > 0) return parts.join(', ');
        }
        if (data?.display_name) {
          return String(data.display_name).split(',').slice(0, 3).join(',').trim();
        }
      }
    } catch {
      // Fall back cleanly to coordinate string
    }
    return formatCoordinates(lat, lng, 4);
  }

  try {
    const geocode = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
    if (geocode && geocode.length > 0) {
      const item = geocode[0];
      const parts = [item.name, item.street, item.city, item.region].filter(Boolean);
      if (parts.length > 0) return parts.join(', ');
    }
  } catch {
    // Non-blocking fallback
  }
  return formatCoordinates(lat, lng, 4);
}

export const LocationProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [latitude, setLatitude] = useState<number | null>(null);
  const [longitude, setLongitude] = useState<number | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);
  const [timestamp, setTimestamp] = useState<number | null>(null);
  const [status, setStatus] = useState<LocationStatus>('idle');
  const [permissionStatus, setPermissionStatus] = useState<LocationPermissionStatus>('unknown');
  const [error, setError] = useState<string | null>(null);
  const [isStale, setIsStale] = useState<boolean>(false);
  const [canOpenSettings, setCanOpenSettings] = useState<boolean>(false);
  const [currentAddress, setCurrentAddress] = useState<string>('Detecting your current location...');

  const inFlightRef = useRef<boolean>(false);
  const hasPreviousReadingRef = useRef<boolean>(false);

  const commitConfirmedLocation = useCallback(
    async (lat: number, lng: number, acc: number | null, ts: number) => {
      hasPreviousReadingRef.current = true;
      setLatitude(lat);
      setLongitude(lng);
      setAccuracy(acc);
      setTimestamp(ts);
      setStatus('confirmed');
      setPermissionStatus('granted');
      setError(null);
      setIsStale(false);
      setCanOpenSettings(false);
      setCurrentAddress(formatCoordinates(lat, lng, 4));

      const address = await reverseGeocodePosition(lat, lng);
      setCurrentAddress(address);
    },
    []
  );

  const handleDetectionFailure = useCallback(
    (
      failureStatus: 'denied' | 'unavailable' | 'error',
      permStatus: LocationPermissionStatus,
      message: string,
      allowSettings = false
    ) => {
      setStatus(failureStatus);
      setPermissionStatus(permStatus);
      setError(message);
      setCanOpenSettings(allowSettings);

      if (hasPreviousReadingRef.current) {
        // Keep older reading ONLY marked explicitly as stale and unconfirmed
        setIsStale(true);
      } else {
        setLatitude(null);
        setLongitude(null);
        setAccuracy(null);
        setTimestamp(null);
        setIsStale(false);
        setCurrentAddress(
          failureStatus === 'denied'
            ? 'Location permission denied'
            : 'Location unavailable'
        );
      }
    },
    []
  );

  const detectWebLocation = useCallback(async () => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      handleDetectionFailure(
        'unavailable',
        'unknown',
        'Unable to determine your current location. Check your device location services and try again.'
      );
      return;
    }

    if (
      typeof window !== 'undefined' &&
      window.isSecureContext === false &&
      window.location.hostname !== 'localhost' &&
      window.location.hostname !== '127.0.0.1'
    ) {
      handleDetectionFailure(
        'unavailable',
        'denied',
        'Browser geolocation is blocked on insecure connections. Please access SafeRoute over HTTPS or localhost.'
      );
      return;
    }

    // Inspect browser permission state without re-prompting aggressively if blocked
    try {
      if (navigator.permissions && navigator.permissions.query) {
        const perm = await navigator.permissions.query({ name: 'geolocation' as PermissionName });
        if (perm.state === 'granted') {
          setPermissionStatus('granted');
        } else if (perm.state === 'denied') {
          handleDetectionFailure(
            'denied',
            'denied',
            'Location permission denied. Please enable location access in your browser site settings and click Retry.',
            false
          );
          return;
        }
      }
    } catch {
      // Permissions API unsupported in some browsers; proceed to getCurrentPosition
    }

    await new Promise<void>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          const { latitude: lat, longitude: lng, accuracy: acc } = pos.coords;
          if (!isValidCoordinatePair(lat, lng)) {
            handleDetectionFailure(
              'error',
              'granted',
              'Received invalid GPS coordinates from browser. Please try again.'
            );
            resolve();
            return;
          }
          await commitConfirmedLocation(
            lat,
            lng,
            typeof acc === 'number' && Number.isFinite(acc) ? Math.round(acc) : null,
            pos.timestamp || Date.now()
          );
          resolve();
        },
        (geoErr) => {
          if (geoErr.code === 1) {
            handleDetectionFailure(
              'denied',
              'denied',
              'Location permission denied. Please enable location access to continue.'
            );
          } else if (geoErr.code === 2) {
            handleDetectionFailure(
              'unavailable',
              permissionStatus,
              'Unable to determine your current location. Check your device location services and try again.'
            );
          } else {
            handleDetectionFailure(
              'error',
              permissionStatus,
              'Location detection timed out. Please ensure GPS/location services are active and try again.'
            );
          }
          resolve();
        },
        {
          enableHighAccuracy: true,
          timeout: GPS_TIMEOUT_MS,
          maximumAge: 0,
        }
      );
    });
  }, [commitConfirmedLocation, handleDetectionFailure, permissionStatus]);

  const detectNativeLocation = useCallback(async () => {
    try {
      const servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!servicesEnabled) {
        handleDetectionFailure(
          'unavailable',
          permissionStatus,
          'Unable to determine your current location. Check your device location services and try again.',
          true
        );
        return;
      }

      const existingPerm = await Location.getForegroundPermissionsAsync();
      let finalStatus = existingPerm.status;
      let canAskAgain = existingPerm.canAskAgain;

      if (finalStatus !== Location.PermissionStatus.GRANTED) {
        if (canAskAgain) {
          const req = await Location.requestForegroundPermissionsAsync();
          finalStatus = req.status;
          canAskAgain = req.canAskAgain;
        }
      }

      if (finalStatus !== Location.PermissionStatus.GRANTED) {
        handleDetectionFailure(
          'denied',
          'denied',
          'Location permission denied. Please enable location access to continue.',
          !canAskAgain
        );
        return;
      }

      setPermissionStatus('granted');

      // Race native high-accuracy position lookup with a strict timeout
      const position = await Promise.race([
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        }),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('GPS_TIMEOUT')), GPS_TIMEOUT_MS)
        ),
      ]);

      const coords = position?.coords;
      if (!coords || !isValidCoordinatePair(coords.latitude, coords.longitude)) {
        handleDetectionFailure(
          'error',
          'granted',
          'Unable to determine your current location. Check your device location services and try again.'
        );
        return;
      }

      await commitConfirmedLocation(
        coords.latitude,
        coords.longitude,
        typeof coords.accuracy === 'number' && Number.isFinite(coords.accuracy)
          ? Math.round(coords.accuracy)
          : null,
        position.timestamp || Date.now()
      );
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg === 'GPS_TIMEOUT' || msg.toLowerCase().includes('timeout')) {
        handleDetectionFailure(
          'error',
          permissionStatus,
          'GPS location detection timed out. Move near an open sky view and tap Retry.'
        );
      } else {
        handleDetectionFailure(
          'unavailable',
          permissionStatus,
          'Unable to determine your current location. Check your device location services and try again.'
        );
      }
    }
  }, [commitConfirmedLocation, handleDetectionFailure, permissionStatus]);

  const retryLocation = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setStatus('loading');
    setError(null);
    if (!hasPreviousReadingRef.current) {
      setCurrentAddress('Detecting your current location...');
    }

    try {
      if (Platform.OS === 'web') {
        await detectWebLocation();
      } else {
        await detectNativeLocation();
      }
    } finally {
      inFlightRef.current = false;
    }
  }, [detectWebLocation, detectNativeLocation]);

  const openLocationSettings = useCallback(async () => {
    if (Platform.OS !== 'web') {
      await Linking.openSettings().catch(() => {});
    }
  }, []);

  // Trigger initial location detection once on mount
  useEffect(() => {
    retryLocation();
  }, [retryLocation]);

  // Keep shared non-React bridge synchronized
  useEffect(() => {
    _syncLocationSnapshot({
      latitude,
      longitude,
      accuracy,
      timestamp,
      status,
      permissionStatus,
      error,
      isStale,
    });
  }, [latitude, longitude, accuracy, timestamp, status, permissionStatus, error, isStale]);

  const isConfirmed =
    status === 'confirmed' && !isStale && latitude !== null && longitude !== null;

  const currentLocation: Coordinates | null =
    isConfirmed && latitude !== null && longitude !== null
      ? { latitude, longitude }
      : null;

  const getConfirmedOrigin = useCallback((): ConfirmedOriginCoordinates | null => {
    if (
      status !== 'confirmed' ||
      isStale ||
      latitude === null ||
      longitude === null ||
      timestamp === null
    ) {
      return null;
    }
    return {
      originLatitude: latitude,
      originLongitude: longitude,
      accuracy,
      timestamp,
    };
  }, [status, isStale, latitude, longitude, accuracy, timestamp]);

  const permissionState: LocationPermissionState =
    status === 'unavailable' && permissionStatus !== 'denied'
      ? 'disabled'
      : permissionStatus === 'granted'
      ? 'granted'
      : permissionStatus === 'denied'
      ? 'denied'
      : 'undetermined';

  const asLocationPoint: LocationPoint | null = currentLocation
    ? {
        name: currentAddress || 'Confirmed GPS Position',
        address: currentAddress,
        coordinates: currentLocation,
      }
    : null;

  return (
    <LocationContext.Provider
      value={{
        latitude,
        longitude,
        accuracy,
        timestamp,
        status,
        permissionStatus,
        isLoading: status === 'loading',
        isConfirmed,
        isStale,
        error,
        canOpenSettings,
        retryLocation,
        openLocationSettings,
        getConfirmedOrigin,

        currentLocation,
        currentAddress,
        hasPermission:
          permissionStatus === 'granted' ? true : permissionStatus === 'denied' ? false : null,
        permissionState,
        isLoadingLocation: status === 'loading',
        errorMsg: error,
        refreshLocation: retryLocation,
        asLocationPoint,
      }}
    >
      {children}
    </LocationContext.Provider>
  );
};

export const useLocation = (): LocationContextType => {
  const context = useContext(LocationContext);
  if (!context) {
    throw new Error('useLocation must be used within a LocationProvider');
  }
  return context;
};

export default LocationContext;
