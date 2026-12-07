/**
 * DesktopSidebar Component
 * Enterprise executive navigation sidebar for desktop and tablet screens (width >= 768px).
 * Features SafeRoute Obsidian brand mark, live telemetry status pill,
 * active indicator glow, status pulse, and persistent instant-SOS trigger.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import { useAuth } from '../context/AuthContext';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';

interface DesktopSidebarProps {
  currentTab: string;
  onNavigate: (tabName: string) => void;
  onOpenSOS: () => void;
}

export const DesktopSidebar: React.FC<DesktopSidebarProps> = ({
  currentTab,
  onNavigate,
  onOpenSOS,
}) => {
  const { user } = useAuth();
  const {
    latitude,
    longitude,
    status,
    isConfirmed,
    isStale,
    currentAddress,
    retryLocation,
  } = useLocation();

  const navItems = [
    { key: 'HomeTab', label: 'Command Center', icon: 'grid-outline', activeIcon: 'grid', badge: 'LIVE' },
    { key: 'MapTab', label: 'Spatial Navigator', icon: 'navigate-outline', activeIcon: 'navigate', badge: null },
    { key: 'ReportsTab', label: 'Hazard Dispatch', icon: 'warning-outline', activeIcon: 'warning', badge: null },
    { key: 'SafetyTab', label: 'Threat Heatmap', icon: 'shield-checkmark-outline', activeIcon: 'shield-checkmark', badge: null },
    { key: 'ProfileTab', label: 'Security & Profile', icon: 'person-outline', activeIcon: 'person', badge: null },
  ];

  const coordStr =
    isConfirmed && latitude !== null && longitude !== null
      ? formatCoordinates(latitude, longitude, 3)
      : status === 'loading'
      ? 'Detecting...'
      : status === 'denied'
      ? 'Denied'
      : 'Unconfirmed';

  const statusHeading = isConfirmed
    ? 'GPS LOCATION CONFIRMED'
    : status === 'loading'
    ? 'DETECTING LOCATION...'
    : status === 'denied'
    ? 'PERMISSION DENIED'
    : isStale
    ? 'STALE READING'
    : 'GPS UNAVAILABLE';

  return (
    <View style={styles.sidebarContainer}>
      {/* Top Section */}
      <View>
        {/* Brand Header */}
        <View style={styles.brandHeader}>
          <View style={styles.logoBadge}>
            <Ionicons name="shield-half" size={22} color={Theme.colors.teal} />
          </View>
          <View style={styles.brandTexts}>
            <View style={styles.brandTitleRow}>
              <Text style={styles.brandTitle}>SafeRoute</Text>
              <View style={styles.editionPill}>
                <Text style={styles.editionText}>PRO</Text>
              </View>
            </View>
            <Text style={styles.brandSubtitle}>GEOSPATIAL SAFETY PLATFORM</Text>
          </View>
        </View>

        {/* Live GNSS Telemetry Card */}
        <TouchableOpacity
          style={styles.telemetryCard}
          onPress={retryLocation}
          activeOpacity={0.85}
          accessibilityLabel="Refresh GPS location"
        >
          <View style={styles.telemetryTop}>
            <View style={styles.livePulseContainer}>
              <View
                style={[
                  styles.livePulsePing,
                  {
                    backgroundColor: isConfirmed
                      ? 'rgba(13, 148, 136, 0.4)'
                      : status === 'denied'
                      ? 'rgba(220, 38, 38, 0.35)'
                      : 'rgba(217, 119, 6, 0.35)',
                  },
                ]}
              />
              <View
                style={[
                  styles.livePulseCore,
                  {
                    backgroundColor: isConfirmed
                      ? Theme.colors.teal
                      : status === 'denied'
                      ? Theme.colors.crimson
                      : Theme.colors.amber,
                  },
                ]}
              />
            </View>
            <Text style={styles.telemetryLabel}>{statusHeading}</Text>
            <Text style={styles.coordText}>{coordStr}</Text>
          </View>
          <Text style={styles.telemetrySub} numberOfLines={1}>
            {isConfirmed
              ? currentAddress
              : status === 'loading'
              ? 'Detecting your current location...'
              : 'Tap to retry GPS detection'}
          </Text>
        </TouchableOpacity>

        {/* Navigation Section */}
        <View style={styles.navGroup}>
          <Text style={styles.groupHeader}>PRIMARY SYSTEMS</Text>
          {navItems.map((item) => {
            const isActive = currentTab === item.key;
            return (
              <TouchableOpacity
                key={item.key}
                onPress={() => onNavigate(item.key)}
                style={[styles.navItem, isActive && styles.activeNavItem]}
                activeOpacity={0.8}
              >
                <View style={[styles.navIconBox, isActive && styles.activeNavIconBox]}>
                  <Ionicons
                    name={(isActive ? item.activeIcon : item.icon) as any}
                    size={18}
                    color={isActive ? Theme.colors.teal : Theme.colors.textInverseMuted}
                  />
                </View>
                <Text style={[styles.navLabel, isActive && styles.activeNavLabel]}>
                  {item.label}
                </Text>
                {item.badge && (
                  <View style={[styles.itemBadge, isActive && styles.activeItemBadge]}>
                    <Text style={[styles.itemBadgeText, isActive && styles.activeItemBadgeText]}>
                      {item.badge}
                    </Text>
                  </View>
                )}
                {isActive && <View style={styles.activeIndicatorBar} />}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Bottom Section */}
      <View>
        {/* Instant SOS Action */}
        <View style={styles.sosSection}>
          <TouchableOpacity
            style={[styles.sosButton, Theme.shadows.glowSOS]}
            onPress={onOpenSOS}
            activeOpacity={0.85}
          >
            <Ionicons name="alert-circle" size={18} color="#FFFFFF" style={{ marginRight: 8 }} />
            <Text style={styles.sosButtonText}>CRITICAL SOS</Text>
          </TouchableOpacity>
        </View>

        {/* Authenticated User Footer Pill */}
        <View style={styles.userFooter}>
          <View style={styles.userAvatar}>
            <Text style={styles.avatarLetter}>
              {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
            </Text>
          </View>
          <View style={styles.userTexts}>
            <Text style={styles.userName} numberOfLines={1}>{user?.name || 'Verified Member'}</Text>
            <Text style={styles.userEmail} numberOfLines={1}>{user?.email || 'Protected Session'}</Text>
          </View>
          <View style={styles.userStatusDot} />
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  sidebarContainer: {
    width: 268,
    height: '100%',
    backgroundColor: Theme.colors.obsidian,
    borderRightWidth: 1,
    borderRightColor: Theme.colors.obsidianBorder,
    paddingVertical: 22,
    paddingHorizontal: 16,
    flexDirection: 'column',
    justifyContent: 'space-between',
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    paddingHorizontal: 4,
  },
  logoBadge: {
    width: 40,
    height: 40,
    borderRadius: Theme.radii.md,
    backgroundColor: 'rgba(13, 148, 136, 0.12)',
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  brandTexts: {
    flex: 1,
  },
  brandTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  editionPill: {
    marginLeft: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Theme.radii.xs,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(13, 148, 136, 0.4)',
  },
  editionText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 0.8,
  },
  brandSubtitle: {
    fontSize: 9,
    fontWeight: '700',
    color: Theme.colors.textInverseMuted,
    letterSpacing: 0.9,
    marginTop: 2,
  },
  telemetryCard: {
    backgroundColor: Theme.colors.obsidianElevated,
    borderRadius: Theme.radii.md,
    padding: 12,
    marginBottom: 22,
    borderWidth: 1,
    borderColor: Theme.colors.obsidianBorder,
  },
  telemetryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  livePulseContainer: {
    width: 8,
    height: 8,
    position: 'relative',
    marginRight: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  livePulsePing: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(13, 148, 136, 0.4)',
  },
  livePulseCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Theme.colors.teal,
  },
  telemetryLabel: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.8,
    color: Theme.colors.textInverseMuted,
    flex: 1,
  },
  coordText: {
    fontSize: 9,
    fontWeight: '600',
    color: Theme.colors.cyan,
  },
  telemetrySub: {
    fontSize: 12,
    color: Theme.colors.textInverseSecondary,
    fontWeight: '500',
  },
  navGroup: {
    marginBottom: 16,
  },
  groupHeader: {
    fontSize: 10,
    fontWeight: '700',
    color: '#64748B',
    letterSpacing: 1.1,
    marginBottom: 10,
    paddingHorizontal: 8,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: Theme.radii.md,
    marginBottom: 4,
    position: 'relative',
  },
  activeNavItem: {
    backgroundColor: 'rgba(13, 148, 136, 0.1)',
  },
  navIconBox: {
    width: 28,
    height: 28,
    borderRadius: Theme.radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    backgroundColor: 'transparent',
  },
  activeNavIconBox: {
    backgroundColor: 'rgba(13, 148, 136, 0.16)',
  },
  navLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Theme.colors.textInverseMuted,
    flex: 1,
  },
  activeNavLabel: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  itemBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginRight: 6,
  },
  activeItemBadge: {
    backgroundColor: 'rgba(13, 148, 136, 0.25)',
  },
  itemBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: Theme.colors.textInverseMuted,
    letterSpacing: 0.5,
  },
  activeItemBadgeText: {
    color: Theme.colors.teal,
  },
  activeIndicatorBar: {
    position: 'absolute',
    right: 0,
    top: 8,
    bottom: 8,
    width: 3,
    borderRadius: 2,
    backgroundColor: Theme.colors.teal,
  },
  sosSection: {
    marginBottom: 14,
  },
  sosButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.colors.crimson,
    paddingVertical: 11,
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
  },
  sosButtonText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 1,
  },
  userFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.obsidianElevated,
    padding: 10,
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: Theme.colors.obsidianBorder,
  },
  userAvatar: {
    width: 32,
    height: 32,
    borderRadius: Theme.radii.full,
    backgroundColor: Theme.colors.tealDark,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  avatarLetter: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  userTexts: {
    flex: 1,
  },
  userName: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  userEmail: {
    fontSize: 11,
    color: Theme.colors.textInverseMuted,
  },
  userStatusDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Theme.colors.emerald,
    marginLeft: 6,
  },
});

export default DesktopSidebar;
