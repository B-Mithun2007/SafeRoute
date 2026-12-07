/**
 * LocationStatusBanner Component
 * Displays clean, unmistakable GPS status feedback for loading, confirmed,
 * permission denied, unavailable, stale, and timeout error states with retry/settings actions.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';

interface LocationStatusBannerProps {
  compact?: boolean;
}

export const LocationStatusBanner: React.FC<LocationStatusBannerProps> = ({ compact = false }) => {
  const {
    latitude,
    longitude,
    accuracy,
    timestamp,
    status,
    error,
    isConfirmed,
    isStale,
    canOpenSettings,
    retryLocation,
    openLocationSettings,
    currentAddress,
  } = useLocation();

  if (status === 'loading' || status === 'idle') {
    return (
      <View style={[styles.banner, styles.loadingBanner, compact && styles.compactBanner]}>
        <ActivityIndicator size="small" color={Theme.colors.teal} />
        <View style={styles.textGroup}>
          <Text style={styles.loadingTitle}>Detecting your current location...</Text>
          {!compact && (
            <Text style={styles.subText}>
              Acquiring real-time coordinates from device location services
            </Text>
          )}
        </View>
      </View>
    );
  }

  if (isConfirmed && latitude !== null && longitude !== null) {
    const timeStr = timestamp ? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    return (
      <View style={[styles.banner, styles.confirmedBanner, compact && styles.compactBanner]}>
        <View style={styles.iconCircleEmerald}>
          <Ionicons name="checkmark-circle" size={18} color={Theme.colors.emerald} />
        </View>
        <View style={styles.textGroup}>
          <View style={styles.titleRow}>
            <Text style={styles.confirmedTitle}>Current location confirmed</Text>
            {accuracy !== null && (
              <View style={styles.accPill}>
                <Text style={styles.accText}>±{accuracy}m</Text>
              </View>
            )}
          </View>
          <Text style={styles.coordsText} numberOfLines={1}>
            {formatCoordinates(latitude, longitude, 5)} {timeStr ? `• ${timeStr}` : ''}
          </Text>
          {!compact && currentAddress ? (
            <Text style={styles.subText} numberOfLines={1}>
              {currentAddress}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity
          onPress={retryLocation}
          style={styles.refreshBtn}
          activeOpacity={0.75}
          accessibilityLabel="Refresh current GPS location"
        >
          <Ionicons name="refresh" size={15} color={Theme.colors.teal} />
        </TouchableOpacity>
      </View>
    );
  }

  // Denied, Unavailable, or Error State
  const isDenied = status === 'denied';
  return (
    <View
      style={[
        styles.banner,
        isDenied ? styles.errorBanner : styles.warnBanner,
        compact && styles.compactBanner,
      ]}
    >
      <View style={isDenied ? styles.iconCircleCrimson : styles.iconCircleAmber}>
        <Ionicons
          name={isDenied ? 'lock-closed' : 'warning'}
          size={16}
          color={isDenied ? Theme.colors.crimson : Theme.colors.amber}
        />
      </View>

      <View style={styles.textGroup}>
        <Text style={isDenied ? styles.errorTitle : styles.warnTitle}>
          {isDenied ? 'Location Permission Denied' : 'Location Unavailable'}
        </Text>
        <Text style={styles.subText}>
          {error ||
            (isDenied
              ? 'Location permission denied. Please enable location access to continue.'
              : 'Unable to determine your current location. Check your device location services and try again.')}
        </Text>
        {isStale && latitude !== null && longitude !== null && (
          <Text style={styles.staleText}>
            Previous reading (not newly confirmed): {formatCoordinates(latitude, longitude, 4)}
          </Text>
        )}
      </View>

      <View style={styles.actionsCol}>
        <TouchableOpacity
          onPress={retryLocation}
          style={[styles.retryBtn, isDenied && { backgroundColor: Theme.colors.crimson }]}
          activeOpacity={0.8}
        >
          <Ionicons name="refresh" size={13} color="#FFFFFF" />
          <Text style={styles.retryBtnText}>Retry</Text>
        </TouchableOpacity>

        {canOpenSettings && (
          <TouchableOpacity
            onPress={openLocationSettings}
            style={styles.settingsBtn}
            activeOpacity={0.8}
          >
            <Text style={styles.settingsBtnText}>Settings</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Theme.radii.md,
    padding: 12,
    borderWidth: 1,
    gap: 10,
  },
  compactBanner: {
    padding: 9,
  },
  loadingBanner: {
    backgroundColor: Theme.colors.tealLight,
    borderColor: Theme.colors.tealBorder,
  },
  confirmedBanner: {
    backgroundColor: Theme.colors.emeraldBg,
    borderColor: Theme.colors.emeraldBorder,
  },
  warnBanner: {
    backgroundColor: Theme.colors.amberBg,
    borderColor: Theme.colors.amberBorder,
  },
  errorBanner: {
    backgroundColor: Theme.colors.crimsonBg,
    borderColor: Theme.colors.crimsonBorder,
  },
  iconCircleEmerald: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleAmber: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconCircleCrimson: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textGroup: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  loadingTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.tealDark,
  },
  confirmedTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: Theme.colors.emerald,
  },
  warnTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: Theme.colors.amber,
  },
  errorTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: Theme.colors.crimson,
  },
  coordsText: {
    fontSize: 11,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 1,
  },
  subText: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    lineHeight: 15,
    marginTop: 1,
  },
  staleText: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.amber,
    marginTop: 3,
  },
  accPill: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    borderColor: Theme.colors.emeraldBorder,
  },
  accText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.emerald,
  },
  refreshBtn: {
    width: 32,
    height: 32,
    borderRadius: Theme.radii.sm,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.emeraldBorder,
  },
  actionsCol: {
    gap: 5,
  },
  retryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.amber,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Theme.radii.sm,
    gap: 4,
  },
  retryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  settingsBtn: {
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Theme.radii.sm,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  settingsBtnText: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
});

export default LocationStatusBanner;
