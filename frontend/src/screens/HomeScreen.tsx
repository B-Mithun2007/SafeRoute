/**
 * HomeScreen (Command Center Dashboard)
 * Enterprise two-column geospatial safety workspace:
 * - Unified WorkspaceHeader with real backend health check & live GNSS fix
 * - Left Column: Route Command Orchestrator, Verified Pedestrian Hubs,
 *   and Interactive Spatial Overview Map with direct Spatial Navigator launch
 * - Right Column: Coordinate Safety Telemetry (honestly tagged Live vs Demo),
 *   Nearby Emergency Havens (Police & Medical), and Live Community Hazard Radar
 */
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import Config from '../constants/config';
import AtmosphericBackground from '../components/AtmosphericBackground';
import WorkspaceHeader from '../components/WorkspaceHeader';
import LocationStatusBanner from '../components/LocationStatusBanner';
import SafetyBadge from '../components/SafetyBadge';
import CustomButton from '../components/CustomButton';
import IncidentCard from '../components/IncidentCard';
import MapViewComponent from '../maps/MapViewComponent';
import { useAuth } from '../context/AuthContext';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';
import IncidentService from '../services/incidentService';
import SafetyService, { COIMBATORE_ZONES, CoordinateSafetyResult } from '../services/safetyService';
import FacilityService, { SafetyFacility, formatDistance } from '../services/facilityService';
import HealthService from '../services/healthService';
import { IncidentReport } from '../types/incident';
import { LocationPoint } from '../types/route';

export const HomeScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isWideDesktop = width >= 1100;
  const isDesktop = width >= 768;

  const { user } = useAuth();
  const {
    currentLocation,
    currentAddress,
    refreshLocation,
    retryLocation,
    isLoadingLocation,
    isConfirmed,
    status,
    error,
    getConfirmedOrigin,
  } = useLocation();

  const [origin, setOrigin] = useState<LocationPoint | null>(() =>
    isConfirmed && currentLocation
      ? {
          name: 'Current Position',
          address: currentAddress || formatCoordinates(currentLocation.latitude, currentLocation.longitude),
          coordinates: currentLocation,
        }
      : null
  );

  const [destination, setDestination] = useState<LocationPoint | null>(null);
  const [nearbyIncidents, setNearbyIncidents] = useState<IncidentReport[]>([]);
  const [incidentsIsDemo, setIncidentsIsDemo] = useState<boolean>(true);
  const [areaSafety, setAreaSafety] = useState<CoordinateSafetyResult | null>(null);
  const [facilities, setFacilities] = useState<SafetyFacility[]>([]);
  const [facilitiesIsDemo, setFacilitiesIsDemo] = useState<boolean>(true);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadDashboardTelemetry = async (lat: number, lng: number) => {
    try {
      const [incRes, safetyRes, facRes, healthRes] = await Promise.all([
        IncidentService.getNearbyIncidentsWithMeta(lat, lng, 3000),
        SafetyService.getCoordinateSafety(lat, lng),
        FacilityService.getNearbyFacilities({ latitude: lat, longitude: lng }, 2500),
        HealthService.check(),
      ]);

      setNearbyIncidents(incRes.incidents.slice(0, 4));
      setIncidentsIsDemo(incRes.isDemoData);
      setAreaSafety(safetyRes);
      setFacilities(facRes.facilities.slice(0, 4));
      setFacilitiesIsDemo(facRes.isDemoData);
      setBackendOnline(healthRes.isHealthy);
    } catch (err) {
      console.warn('Failed to load dashboard telemetry:', err);
    }
  };

  useEffect(() => {
    if (isConfirmed && currentLocation) {
      setOrigin({
        name: 'Current Position',
        address:
          currentAddress ||
          formatCoordinates(currentLocation.latitude, currentLocation.longitude),
        coordinates: currentLocation,
      });
      loadDashboardTelemetry(currentLocation.latitude, currentLocation.longitude);
    } else {
      setOrigin((prev) => (prev?.name === 'Current Position' ? null : prev));
      loadDashboardTelemetry(
        Config.DEFAULT_REGION.latitude,
        Config.DEFAULT_REGION.longitude
      );
    }
  }, [isConfirmed, currentLocation, currentAddress]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await refreshLocation();
    const confirmed = getConfirmedOrigin();
    const coords = confirmed
      ? { latitude: confirmed.originLatitude, longitude: confirmed.originLongitude }
      : Config.DEFAULT_REGION;
    await loadDashboardTelemetry(coords.latitude, coords.longitude);
    setIsRefreshing(false);
  };

  const handleLaunchSafeJourney = () => {
    if (!origin) {
      navigation.navigate('LocationSearch', {
        target: 'origin',
        currentDestination: destination || undefined,
      });
      return;
    }

    if (!destination) {
      navigation.navigate('LocationSearch', {
        target: 'destination',
        currentOrigin: origin,
      });
      return;
    }

    navigation.navigate('RouteComparison', {
      origin,
      destination,
    });
  };

  const selectQuickDestination = (name: string, address: string, lat: number, lng: number) => {
    const destPoint: LocationPoint = {
      name,
      address,
      coordinates: { latitude: lat, longitude: lng },
    };
    setDestination(destPoint);
    if (!origin) {
      navigation.navigate('LocationSearch', {
        target: 'origin',
        currentDestination: destPoint,
      });
      return;
    }
    navigation.navigate('RouteComparison', {
      origin,
      destination: destPoint,
    });
  };

  const confirmedGpsCoords = isConfirmed ? currentLocation : null;

  return (
    <AtmosphericBackground variant="canvas">
      <SafeAreaView style={styles.safeArea}>
        <WorkspaceHeader
          title={`Command Center — Welcome, ${user?.name?.split(' ')[0] || 'Traveler'}`}
          subtitle={
            isLoadingLocation
              ? 'Detecting your current location...'
              : isConfirmed
              ? currentAddress || 'Current location confirmed'
              : error || 'Enable GPS or choose an origin manually to begin routing'
          }
          gnssStatus={
            confirmedGpsCoords
              ? formatCoordinates(confirmedGpsCoords.latitude, confirmedGpsCoords.longitude)
              : status === 'loading'
              ? 'Detecting GPS...'
              : 'No GPS Fix'
          }
          isGnssLocked={Boolean(confirmedGpsCoords)}
          statusBadge={{
            label:
              backendOnline === true
                ? 'API ONLINE'
                : backendOnline === false
                ? 'API OFFLINE / DEMO'
                : 'CHECKING API...',
            tone: backendOnline === true ? 'live' : backendOnline === false ? 'caution' : 'neutral',
          }}
          actions={[
            {
              label: 'Report Hazard',
              icon: 'warning-outline',
              onPress: () => navigation.navigate('ReportsTab'),
            },
            {
              label: 'CRITICAL SOS',
              icon: 'alert-circle',
              variant: 'danger',
              onPress: () => navigation.navigate('SOS'),
            },
          ]}
        />

        <ScrollView
          contentContainerStyle={[
            styles.scrollContent,
            isDesktop && styles.desktopScrollContent,
          ]}
          refreshControl={
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={handleRefresh}
              tintColor={Theme.colors.teal}
            />
          }
        >
          <View style={{ marginBottom: 14 }}>
            <LocationStatusBanner />
          </View>
          <View style={[styles.workspaceGrid, isWideDesktop && styles.wideWorkspaceGrid]}>
            {/* LEFT / PRIMARY COLUMN: Journey Orchestrator + Spatial Map Overview */}
            <View style={[styles.primaryColumn, isWideDesktop && styles.widePrimaryColumn]}>
              {/* Route Command Orchestrator Card */}
              <View style={[styles.panelCard, Theme.shadows.card]}>
                <View style={styles.panelHeader}>
                  <View style={styles.panelIconBox}>
                    <Ionicons name="compass-outline" size={20} color={Theme.colors.teal} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.panelTitle}>Route Command Orchestrator</Text>
                    <Text style={styles.panelSub}>
                      Compare safer illuminated pedestrian corridors before departing
                    </Text>
                  </View>
                </View>

                <View style={styles.routeInputsStack}>
                  {/* Origin Pill */}
                  <TouchableOpacity
                    style={styles.locationRow}
                    activeOpacity={0.8}
                      onPress={() =>
                        navigation.navigate('LocationSearch', {
                          target: 'origin',
                          currentOrigin: origin || undefined,
                          currentDestination: destination || undefined,
                        })
                      }
                    >
                      <View style={styles.originBeacon}>
                        <View style={styles.originBeaconCore} />
                      </View>
                      <View style={styles.locationTexts}>
                        <Text style={styles.locationTag}>ORIGIN DEPARTURE</Text>
                        <Text
                          style={[
                            styles.locationValue,
                            !origin && { color: Theme.colors.textMuted },
                          ]}
                          numberOfLines={1}
                        >
                          {origin
                            ? origin.address || origin.name
                            : status === 'loading'
                            ? 'Detecting your current location...'
                            : 'Select manual origin or retry GPS...'}
                        </Text>
                      </View>
                      <Ionicons name="create-outline" size={16} color={Theme.colors.teal} />
                    </TouchableOpacity>

                    {/* Destination Pill */}
                    <TouchableOpacity
                      style={[styles.locationRow, styles.destRow]}
                      activeOpacity={0.8}
                      onPress={() =>
                        navigation.navigate('LocationSearch', {
                          target: 'destination',
                          currentOrigin: origin || undefined,
                          currentDestination: destination || undefined,
                        })
                      }
                    >
                    <View style={styles.destBeacon}>
                      <Ionicons name="location" size={12} color="#FFFFFF" />
                    </View>
                    <View style={styles.locationTexts}>
                      <Text style={styles.locationTag}>TARGET DESTINATION</Text>
                      <Text
                        style={[
                          styles.locationValue,
                          !destination && { color: Theme.colors.textMuted },
                        ]}
                        numberOfLines={1}
                      >
                        {destination ? destination.name : 'Search destination address or transit hub...'}
                      </Text>
                    </View>
                    <Ionicons name="search" size={16} color={Theme.colors.textMuted} />
                  </TouchableOpacity>
                </View>

                <CustomButton
                  title="Evaluate Safe Corridors"
                  onPress={handleLaunchSafeJourney}
                  iconName="shield-checkmark"
                  size="large"
                  variant="teal"
                  style={styles.launchBtn}
                />

                {/* Quick Sample Destinations */}
                <View style={styles.quickHubsSection}>
                  <View style={styles.quickHubHeader}>
                    <Text style={styles.quickHubTitle}>Quick Destination Shortcuts (Sample)</Text>
                    <TouchableOpacity onPress={() => navigation.navigate('SafetyTab')}>
                      <Text style={styles.linkText}>Open Heatmap →</Text>
                    </TouchableOpacity>
                  </View>

                  <View style={styles.quickHubGrid}>
                    <TouchableOpacity
                      style={styles.hubCard}
                      onPress={() =>
                        selectQuickDestination(
                          'Gandhipuram Bus Stand',
                          'Crosscut Road, Gandhipuram, Coimbatore 641012',
                          11.0183,
                          76.9674
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <Ionicons name="bus-outline" size={16} color={Theme.colors.teal} />
                      <Text style={styles.hubName} numberOfLines={1}>Gandhipuram</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.hubCard}
                      onPress={() =>
                        selectQuickDestination(
                          'RS Puram (DB Road)',
                          'DB Road, RS Puram, Coimbatore 641002',
                          11.0089,
                          76.9502
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <Ionicons name="storefront-outline" size={16} color={Theme.colors.cyan} />
                      <Text style={styles.hubName} numberOfLines={1}>RS Puram</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={styles.hubCard}
                      onPress={() =>
                        selectQuickDestination(
                          'Peelamedu / PSG Tech',
                          'Avinashi Road, Peelamedu, Coimbatore 641004',
                          11.0247,
                          77.0028
                        )
                      }
                      activeOpacity={0.8}
                    >
                      <Ionicons name="school-outline" size={16} color={Theme.colors.obsidian} />
                      <Text style={styles.hubName} numberOfLines={1}>Peelamedu</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>

              {/* Live Spatial Overview Map Card */}
              <View style={[styles.panelCard, Theme.shadows.card]}>
                <View style={styles.mapCardTop}>
                  <View>
                    <Text style={styles.microTag}>COIMBATORE PERIMETER OVERVIEW</Text>
                    <Text style={styles.panelTitle}>Active Spatial Surroundings</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.expandMapBtn}
                    onPress={() => navigation.navigate('MapTab')}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.expandMapText}>Spatial Navigator</Text>
                    <Ionicons name="arrow-forward" size={14} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <MapViewComponent
                  initialRegion={confirmedGpsCoords || Config.DEFAULT_REGION}
                  origin={confirmedGpsCoords}
                  incidents={nearbyIncidents}
                  zones={COIMBATORE_ZONES}
                  facilities={facilities}
                  style={styles.overviewMap}
                  showZoomControls
                  showRecenterControl
                  showAttribution
                  isLoading={isLoadingLocation}
                  errorMsg={error}
                  onRetryLocation={retryLocation}
                />
              </View>
            </View>

            {/* RIGHT / SECONDARY COLUMN: Telemetry, Safe Havens, Hazard Radar */}
            <View style={[styles.secondaryColumn, isWideDesktop && styles.wideSecondaryColumn]}>
              {/* Zone Safety Telemetry */}
              <View style={[styles.panelCard, Theme.shadows.card]}>
                <View style={styles.radarTopRow}>
                  <View style={styles.sourcePill}>
                    <Text style={styles.sourcePillText}>
                      {areaSafety?.isDemoData === false ? 'LIVE ZONE TELEMETRY' : 'DEMO ZONE ESTIMATE'}
                    </Text>
                  </View>
                  <SafetyBadge
                    score={areaSafety?.safetyScore ?? 0}
                    riskLevel={areaSafety?.riskLevel || 'UNKNOWN'}
                    size="medium"
                  />
                </View>

                <Text style={styles.radarHeading}>
                  {areaSafety?.riskLevel === 'LOW_RISK'
                    ? 'Favorable Pedestrian Indicators'
                    : areaSafety?.riskLevel === 'MODERATE_RISK'
                    ? 'Moderate Caution Advised'
                    : areaSafety?.riskLevel === 'HIGH_RISK'
                    ? 'Elevated Caution Area'
                    : 'Unverified Area Telemetry'}
                </Text>
                <Text style={styles.radarDesc}>
                  {areaSafety?.disclaimer ||
                    'Safety estimates are informational only and do not guarantee real-world safety.'}
                </Text>

                <View style={styles.metricsWrap}>
                  <View style={styles.metricRow}>
                    <View style={styles.metricHead}>
                      <Text style={styles.metricLabel}>Estimated Illumination</Text>
                      <Text style={styles.metricVal}>
                        {areaSafety?.lighting !== null && areaSafety?.lighting !== undefined
                          ? `${Math.round(areaSafety.lighting * 100)}%`
                          : 'Unavailable'}
                      </Text>
                    </View>
                    <View style={styles.track}>
                      <View
                        style={[
                          styles.fill,
                          {
                            width: `${areaSafety?.lighting ? Math.round(areaSafety.lighting * 100) : 0}%`,
                            backgroundColor: Theme.colors.amber,
                          },
                        ]}
                      />
                    </View>
                  </View>

                  <View style={styles.metricRow}>
                    <View style={styles.metricHead}>
                      <Text style={styles.metricLabel}>Nearby Logged Incidents</Text>
                      <Text style={styles.metricVal}>{nearbyIncidents.length} active</Text>
                    </View>
                  </View>
                </View>
              </View>

              {/* Nearby Emergency Facilities */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <View style={styles.radarTopRow}>
                  <View>
                    <Text style={styles.microTag}>
                      NEARBY SAFE HAVENS {facilitiesIsDemo ? '(DEMO FALLBACK)' : '(OSM LIVE)'}
                    </Text>
                    <Text style={styles.panelTitle}>Police, Medical & Transit</Text>
                  </View>
                  <TouchableOpacity onPress={() => navigation.navigate('MapTab')}>
                    <Text style={styles.linkText}>Map View</Text>
                  </TouchableOpacity>
                </View>

                {facilities.map((fac) => (
                  <View key={fac.id} style={styles.facRow}>
                    <View
                      style={[
                        styles.facIcon,
                        {
                          backgroundColor:
                            fac.type === 'police'
                              ? Theme.colors.cyanLight
                              : fac.type === 'hospital'
                              ? Theme.colors.emeraldBg
                              : Theme.colors.canvasSubtle,
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          fac.type === 'police'
                            ? 'shield'
                            : fac.type === 'hospital'
                            ? 'medkit'
                            : 'train'
                        }
                        size={14}
                        color={
                          fac.type === 'police'
                            ? Theme.colors.cyanDark
                            : fac.type === 'hospital'
                            ? Theme.colors.emerald
                            : Theme.colors.textPrimary
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.facName} numberOfLines={1}>{fac.name}</Text>
                      <Text style={styles.facAddr} numberOfLines={1}>{fac.address}</Text>
                    </View>
                    <Text style={styles.facDist}>{formatDistance(fac.distanceMeters)}</Text>
                  </View>
                ))}
              </View>

              {/* Community Hazard Radar */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <View style={styles.radarTopRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Text style={styles.panelTitle}>Community Hazard Radar</Text>
                    <View style={styles.liveChip}>
                      <Text style={styles.liveChipText}>
                        {incidentsIsDemo ? 'DEMO + SESSION' : 'LIVE'}
                      </Text>
                    </View>
                  </View>
                  <TouchableOpacity onPress={() => navigation.navigate('ReportsTab')}>
                    <Text style={styles.linkText}>+ Report</Text>
                  </TouchableOpacity>
                </View>

                {nearbyIncidents.length > 0 ? (
                  nearbyIncidents.map((inc) => (
                    <IncidentCard
                      key={inc.id}
                      incident={inc}
                      onPress={() => navigation.navigate('SafetyTab')}
                    />
                  ))
                ) : (
                  <View style={styles.emptyBox}>
                    <Ionicons name="information-circle-outline" size={24} color={Theme.colors.textMuted} />
                    <Text style={styles.emptyTitle}>No Reports Within 3 km</Text>
                    <Text style={styles.emptySub}>
                      Absence of reports reflects unverified data, not guaranteed safety. Dispatch a report if you spot a hazard.
                    </Text>
                  </View>
                )}
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 80,
  },
  desktopScrollContent: {
    padding: 24,
    paddingBottom: 48,
  },
  workspaceGrid: {
    width: '100%',
    maxWidth: 1440,
    alignSelf: 'center',
    flexDirection: 'column',
    gap: 20,
  },
  wideWorkspaceGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  primaryColumn: {
    width: '100%',
    gap: 20,
  },
  widePrimaryColumn: {
    flex: 1.25,
  },
  secondaryColumn: {
    width: '100%',
    gap: 16,
  },
  wideSecondaryColumn: {
    flex: 0.95,
  },
  panelCard: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 20,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  panelHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  panelIconBox: {
    width: 38,
    height: 38,
    borderRadius: Theme.radii.md,
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  panelTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.3,
  },
  panelSub: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    marginTop: 1,
  },
  routeInputsStack: {
    gap: 10,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  destRow: {
    backgroundColor: '#FFFFFF',
  },
  originBeacon: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    borderColor: Theme.colors.teal,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  originBeaconCore: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Theme.colors.teal,
  },
  destBeacon: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Theme.colors.crimson,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  locationTexts: {
    flex: 1,
  },
  locationTag: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 0.7,
  },
  locationValue: {
    fontSize: 13,
    fontWeight: '600',
    color: Theme.colors.textPrimary,
    marginTop: 2,
  },
  launchBtn: {
    marginTop: 16,
  },
  quickHubsSection: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
  },
  quickHubHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  quickHubTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textSecondary,
  },
  linkText: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
  quickHubGrid: {
    flexDirection: 'row',
    gap: 8,
  },
  hubCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    padding: 10,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    gap: 6,
  },
  hubName: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    flex: 1,
  },
  mapCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  microTag: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 0.8,
    marginBottom: 2,
  },
  expandMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.obsidian,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Theme.radii.md,
    gap: 6,
  },
  expandMapText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  overviewMap: {
    height: 300,
    borderRadius: Theme.radii.md,
  },
  radarTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sourcePill: {
    backgroundColor: Theme.colors.cyanLight,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    borderColor: '#BAE6FD',
  },
  sourcePillText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.cyanDark,
    letterSpacing: 0.6,
  },
  radarHeading: {
    fontSize: 16,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    marginBottom: 4,
  },
  radarDesc: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    lineHeight: 17,
    marginBottom: 14,
  },
  metricsWrap: {
    gap: 10,
  },
  metricRow: {
    gap: 4,
  },
  metricHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  metricLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textSecondary,
  },
  metricVal: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  track: {
    height: 6,
    borderRadius: 3,
    backgroundColor: Theme.colors.canvas,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 3,
  },
  facRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    gap: 10,
  },
  facIcon: {
    width: 28,
    height: 28,
    borderRadius: Theme.radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  facName: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  facAddr: {
    fontSize: 11,
    color: Theme.colors.textMuted,
  },
  facDist: {
    fontSize: 11,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
  liveChip: {
    backgroundColor: Theme.colors.canvasSubtle,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
  },
  liveChipText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.textSecondary,
  },
  emptyBox: {
    alignItems: 'center',
    padding: 18,
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    marginTop: 8,
  },
  emptyTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 6,
  },
  emptySub: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 16,
  },
});

export default HomeScreen;
