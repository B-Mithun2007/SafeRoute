/**
 * Location Bridge — Shared Confirmed Origin Accessor for Route Evaluation
 *
 * Allows non-React modules (such as routeService.ts or backend route-evaluation
 * integrations) to synchronously retrieve the latest confirmed GPS origin
 * coordinates without subscribing to React Context directly.
 *
 * Coordinates are returned ONLY when status === 'confirmed' and valid.
 */

export type LocationStatus =
  | 'idle'
  | 'loading'
  | 'confirmed'
  | 'denied'
  | 'unavailable'
  | 'error';

export type LocationPermissionStatus = 'unknown' | 'granted' | 'denied';

export interface ConfirmedOriginCoordinates {
  originLatitude: number;
  originLongitude: number;
  accuracy: number | null;
  timestamp: number;
}

export interface LocationSnapshot {
  latitude: number | null;
  longitude: number | null;
  accuracy: number | null;
  timestamp: number | null;
  status: LocationStatus;
  permissionStatus: LocationPermissionStatus;
  error: string | null;
  isStale: boolean;
}

let currentSnapshot: LocationSnapshot = {
  latitude: null,
  longitude: null,
  accuracy: null,
  timestamp: null,
  status: 'idle',
  permissionStatus: 'unknown',
  error: null,
  isStale: false,
};

/**
 * Internal updater called exclusively by LocationProvider.
 */
export function _syncLocationSnapshot(next: LocationSnapshot): void {
  currentSnapshot = next;
}

/**
 * Returns a read-only copy of the current location snapshot.
 */
export function getLocationSnapshot(): LocationSnapshot {
  return { ...currentSnapshot };
}

/**
 * Returns confirmed origin coordinates (`originLatitude`, `originLongitude`)
 * strictly when location status is `'confirmed'` and coordinates are valid.
 * Returns `null` when location is loading, idle, denied, unavailable, error, or stale.
 */
export function getConfirmedRouteOrigin(): ConfirmedOriginCoordinates | null {
  if (
    currentSnapshot.status !== 'confirmed' ||
    currentSnapshot.isStale ||
    currentSnapshot.latitude === null ||
    currentSnapshot.longitude === null ||
    currentSnapshot.timestamp === null
  ) {
    return null;
  }

  return {
    originLatitude: currentSnapshot.latitude,
    originLongitude: currentSnapshot.longitude,
    accuracy: currentSnapshot.accuracy,
    timestamp: currentSnapshot.timestamp,
  };
}

/**
 * Formats latitude/longitude cleanly with true N/S and E/W hemispheres.
 */
export function formatCoordinates(lat: number, lng: number, decimals = 4): string {
  const latHem = lat >= 0 ? 'N' : 'S';
  const lngHem = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(decimals)}° ${latHem}, ${Math.abs(lng).toFixed(decimals)}° ${lngHem}`;
}
