/**
 * HeatmapScreen (Threat Heatmap & Coimbatore Corridor Intelligence)
 * Integrates Abhaya Grid temporal/historical filtering & density heatmap
 * inside SafeRoute's Coimbatore GIS workspace with strict data provenance separation.
 */
import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Switch,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import Config from '../constants/config';
import AtmosphericBackground from '../components/AtmosphericBackground';
import WorkspaceHeader from '../components/WorkspaceHeader';
import LocationStatusBanner from '../components/LocationStatusBanner';
import SafetyBadge from '../components/SafetyBadge';
import SafetyHeatmapLegend from '../maps/SafetyHeatmap';
import MapViewComponent, { MapFocusRequest } from '../maps/MapViewComponent';
import SafetyService, {
  COIMBATORE_ZONES,
  OFFICIAL_STATE_CONTEXT,
} from '../services/safetyService';
import IncidentService, { ALL_INCIDENT_CATEGORIES, CATEGORY_LABELS } from '../services/incidentService';
import FacilityService, { SafetyFacility } from '../services/facilityService';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';
import {
  HeatmapSegment,
  TimeOfDayFilter,
  HistoricalTimeWindow,
  IncidentReport,
  IncidentCategory,
} from '../types/incident';

const HISTORICAL_WINDOWS: { value: HistoricalTimeWindow; label: string }[] = [
  { value: '1w', label: 'Past Week' },
  { value: '1m', label: 'Past Month' },
  { value: '6m', label: '6 Months' },
  { value: '1y', label: '1 Year' },
  { value: '3y', label: '3 Years' },
  { value: 'all', label: 'All Time' },
];

export const HeatmapScreen = ({ route, navigation }: any) => {
  const { width } = useWindowDimensions();
  const isWideDesktop = width >= 1100;
  const isDesktop = width >= 768;

  const isStackRoute = route?.name === 'SafetyHeatmap';
  const {
    currentLocation,
    currentAddress,
    isConfirmed,
    isLoadingLocation,
    status,
    errorMsg,
    retryLocation,
  } = useLocation();

  const [timeFilter, setTimeFilter] = useState<TimeOfDayFilter>('night');
  const [historicalWindow, setHistoricalWindow] = useState<HistoricalTimeWindow>('1y');
  const [categoryFilter, setCategoryFilter] = useState<IncidentCategory | 'all'>('all');
  const [showSyntheticDemo, setShowSyntheticDemo] = useState<boolean>(true);

  const [segments, setSegments] = useState<HeatmapSegment[]>([]);
  const [segmentsIsDemo, setSegmentsIsDemo] = useState<boolean>(false);
  const [selectedSegment, setSelectedSegment] = useState<HeatmapSegment | null>(null);
  const [realIncidents, setRealIncidents] = useState<IncidentReport[]>([]);
  const [facilities, setFacilities] = useState<SafetyFacility[]>([]);
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null);

  const confirmedLocation = isConfirmed ? currentLocation : null;
  const centerLat = confirmedLocation?.latitude ?? Config.DEFAULT_REGION.latitude;
  const centerLng = confirmedLocation?.longitude ?? Config.DEFAULT_REGION.longitude;

  useEffect(() => {
    let active = true;
    const loadHeatmapData = async () => {
      try {
        const [segRes, incRes, facRes] = await Promise.all([
          SafetyService.getHeatmapSegmentsWithMeta(centerLat, centerLng, timeFilter),
          IncidentService.getNearbyIncidentsWithMeta(centerLat, centerLng, 15000),
          FacilityService.getNearbyFacilities({ latitude: centerLat, longitude: centerLng }, 3500),
        ]);
        if (!active) return;

        setSegments(segRes.segments);
        setSegmentsIsDemo(segRes.isDemoData);
        setRealIncidents(incRes.incidents);
        setFacilities(facRes.facilities);

        if (segRes.segments.length > 0) {
          setSelectedSegment(segRes.segments[0]);
        } else {
          setSelectedSegment(null);
        }
      } catch (err) {
        console.warn('Failed to fetch heatmap data:', err);
      }
    };

    loadHeatmapData();
    return () => {
      active = false;
    };
  }, [timeFilter, centerLat, centerLng]);

  const syntheticDemoList = useMemo(() => IncidentService.getSyntheticDemoIncidents(), []);
  const activeIncidentsSource = useMemo(
    () => (showSyntheticDemo ? [...realIncidents, ...syntheticDemoList] : [...realIncidents]),
    [realIncidents, syntheticDemoList, showSyntheticDemo]
  );

  const filteredIncidents = useMemo(() => {
    const hourRange =
      timeFilter === 'night'
        ? { filterByHour: true, startHour: 20, endHour: 4 }
        : timeFilter === 'evening'
        ? { filterByHour: true, startHour: 17, endHour: 21 }
        : timeFilter === 'morning'
        ? { filterByHour: true, startHour: 6, endHour: 11 }
        : timeFilter === 'afternoon'
        ? { filterByHour: true, startHour: 12, endHour: 16 }
        : { filterByHour: false };

    return IncidentService.filterIncidents(activeIncidentsSource, {
      categories: categoryFilter === 'all' ? ALL_INCIDENT_CATEGORIES : [categoryFilter],
      timeWindow: historicalWindow,
      ...hourRange,
    });
  }, [activeIncidentsSource, categoryFilter, historicalWindow, timeFilter]);

  const timeOptions: { key: TimeOfDayFilter; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { key: 'all', label: 'All Hours', icon: 'time-outline' },
    { key: 'morning', label: 'Morning', icon: 'sunny-outline' },
    { key: 'afternoon', label: 'Afternoon', icon: 'partly-sunny-outline' },
    { key: 'evening', label: 'Evening', icon: 'cloudy-night-outline' },
    { key: 'night', label: 'Night (20:00–04:00)', icon: 'moon-outline' },
  ];

  const handleSelectCorridor = (seg: HeatmapSegment) => {
    setSelectedSegment(seg);
    if (seg.coordinates && seg.coordinates.length > 0) {
      const mid = seg.coordinates[Math.floor(seg.coordinates.length / 2)];
      setFocusRequest({ latitude: mid.latitude, longitude: mid.longitude, zoom: 14.8, seq: Date.now() });
    }
  };

  return (
    <AtmosphericBackground variant="canvas">
      <SafeAreaView style={styles.safeArea}>
        <WorkspaceHeader
          title="Threat Heatmap — Coimbatore Intelligence"
          subtitle={currentAddress || 'Coimbatore City • Temporal risk density & historical hazard filters'}
          showBack={isStackRoute}
          onBackPress={() => {
            if (navigation?.canGoBack()) navigation.goBack();
            else navigation?.navigate('Main', { screen: 'HomeTab' });
          }}
          gnssStatus={
            confirmedLocation
              ? formatCoordinates(confirmedLocation.latitude, confirmedLocation.longitude)
              : status === 'loading'
              ? 'Detecting GPS...'
              : 'No GPS Fix'
          }
          isGnssLocked={Boolean(confirmedLocation)}
          statusBadge={{
            label: showSyntheticDemo || segmentsIsDemo ? 'DEMO VISUALIZATION ACTIVE' : 'LIVE TELEMETRY',
            tone: showSyntheticDemo || segmentsIsDemo ? 'demo' : 'live',
          }}
          actions={[
            {
              label: 'Dispatch Report',
              icon: 'warning-outline',
              onPress: () => navigation?.navigate('ReportsTab'),
            },
            {
              label: 'Open Navigator',
              icon: 'navigate-outline',
              variant: 'teal',
              onPress: () => navigation?.navigate('MapTab'),
            },
          ]}
        >
          {/* Unified Filter Strips: Time-of-Day + Historical Window + Category */}
          <View style={styles.filtersContainer}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
              {timeOptions.map((opt) => {
                const isActive = timeFilter === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    onPress={() => setTimeFilter(opt.key)}
                    style={[styles.filterPill, isActive && styles.activeFilterPill]}
                    activeOpacity={0.8}
                  >
                    <Ionicons
                      name={opt.icon}
                      size={13}
                      color={isActive ? '#FFFFFF' : Theme.colors.textSecondary}
                      style={{ marginRight: 5 }}
                    />
                    <Text style={[styles.filterText, isActive && styles.activeFilterText]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <View style={styles.filterDivider} />

              {HISTORICAL_WINDOWS.map((hw) => {
                const active = historicalWindow === hw.value;
                return (
                  <TouchableOpacity
                    key={hw.value}
                    onPress={() => setHistoricalWindow(hw.value)}
                    style={[styles.catChip, active && styles.activeCatChip]}
                  >
                    <Text style={[styles.catChipText, active && styles.activeCatChipText]}>
                      {hw.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}

              <View style={styles.filterDivider} />

              <TouchableOpacity
                onPress={() => setCategoryFilter('all')}
                style={[styles.catChip, categoryFilter === 'all' && styles.activeCatChip]}
              >
                <Text style={[styles.catChipText, categoryFilter === 'all' && styles.activeCatChipText]}>
                  All Categories
                </Text>
              </TouchableOpacity>

              {ALL_INCIDENT_CATEGORIES.map((cat) => {
                const active = categoryFilter === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setCategoryFilter(cat)}
                    style={[styles.catChip, active && styles.activeCatChip]}
                  >
                    <Text style={[styles.catChipText, active && styles.activeCatChipText]}>
                      {CATEGORY_LABELS[cat]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </WorkspaceHeader>

        <ScrollView contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}>
          {status !== 'confirmed' && (
            <View style={{ marginBottom: 12 }}>
              <LocationStatusBanner compact />
            </View>
          )}
          <View style={[styles.workspaceGrid, isWideDesktop && styles.wideWorkspaceGrid]}>
            {/* LEFT COLUMN: WebGL MapLibre Density Heatmap + Legend */}
            <View style={[styles.leftCol, isWideDesktop && styles.wideLeftCol]}>
              <View style={[styles.mapPanel, Theme.shadows.card]}>
                <View style={styles.mapTopRow}>
                  <View style={styles.coveragePill}>
                    <View style={styles.pulseDot} />
                    <Text style={styles.coverageText}>
                      {filteredIncidents.length} FILTERED POINTS • {segments.length} COIMBATORE CORRIDORS
                    </Text>
                  </View>

                  <View style={styles.synthToggleRow}>
                    <Text style={styles.sourceHint}>Synthetic Demo Layer</Text>
                    <Switch
                      value={showSyntheticDemo}
                      onValueChange={setShowSyntheticDemo}
                      trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.amber }}
                      thumbColor="#FFFFFF"
                    />
                  </View>
                </View>

                <MapViewComponent
                  initialRegion={{ latitude: centerLat, longitude: centerLng }}
                  origin={confirmedLocation}
                  incidents={filteredIncidents}
                  heatmapSegments={segments}
                  zones={COIMBATORE_ZONES}
                  facilities={facilities}
                  selectedSegmentId={selectedSegment?.id}
                  focusCoordinate={focusRequest}
                  onSelectSegment={handleSelectCorridor}
                  style={isWideDesktop ? styles.largeMapDesktop : styles.largeMapMobile}
                  showZoomControls
                  showRecenterControl
                  isLoading={isLoadingLocation}
                  errorMsg={errorMsg}
                  onRetryLocation={retryLocation}
                />
              </View>

              <SafetyHeatmapLegend showDisclaimer showFacilityMarkers />
            </View>

            {/* RIGHT COLUMN: Corridor Analytics + Filtered Incidents + Provenance Notice */}
            <View style={[styles.rightCol, isWideDesktop && styles.wideRightCol]}>
              {selectedSegment && (
                <View style={[styles.panelCard, Theme.shadows.card]}>
                  <View style={styles.panelCardHeader}>
                    <View style={{ flex: 1, marginRight: 10 }}>
                      <Text style={styles.microTag}>SYNTHETIC CORRIDOR PREVIEW</Text>
                      <Text style={styles.corridorTitle}>{selectedSegment.title}</Text>
                    </View>
                    <SafetyBadge
                      score={selectedSegment.safetyScore}
                      riskLevel={selectedSegment.riskLevel}
                      size="large"
                    />
                  </View>

                  <Text style={styles.corridorDesc}>{selectedSegment.description}</Text>

                  <View style={styles.barsStack}>
                    <View style={styles.barItem}>
                      <View style={styles.barHeader}>
                        <Text style={styles.barLabel}>Estimated Illumination Indicator</Text>
                        <Text style={styles.barVal}>
                          {Math.round(selectedSegment.lightingRating * 100)}%
                        </Text>
                      </View>
                      <View style={styles.track}>
                        <View
                          style={[
                            styles.fill,
                            {
                              width: `${Math.round(selectedSegment.lightingRating * 100)}%`,
                              backgroundColor: Theme.colors.amber,
                            },
                          ]}
                        />
                      </View>
                    </View>

                    <View style={styles.barItem}>
                      <View style={styles.barHeader}>
                        <Text style={styles.barLabel}>Estimated Pedestrian Activity</Text>
                        <Text style={styles.barVal}>
                          {Math.round(selectedSegment.crowdDensity * 100)}%
                        </Text>
                      </View>
                      <View style={styles.track}>
                        <View
                          style={[
                            styles.fill,
                            {
                              width: `${Math.round(selectedSegment.crowdDensity * 100)}%`,
                              backgroundColor: Theme.colors.teal,
                            },
                          ]}
                        />
                      </View>
                    </View>
                  </View>
                </View>
              )}

              {/* Coimbatore Monitored Corridors */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <View style={styles.panelCardHeader}>
                  <Text style={styles.sectionTitle}>Coimbatore Corridors ({segments.length})</Text>
                  <Text style={styles.hintLabel}>Tap to focus map</Text>
                </View>

                {segments.map((seg) => {
                  const isActive = selectedSegment?.id === seg.id;
                  return (
                    <TouchableOpacity
                      key={seg.id}
                      onPress={() => handleSelectCorridor(seg)}
                      style={[styles.segmentRow, isActive && styles.activeSegmentRow]}
                      activeOpacity={0.8}
                    >
                      <View
                        style={[
                          styles.segDot,
                          {
                            backgroundColor:
                              seg.riskLevel === 'LOW_RISK'
                                ? Theme.colors.emerald
                                : seg.riskLevel === 'MODERATE_RISK'
                                ? Theme.colors.amber
                                : Theme.colors.crimson,
                          },
                        ]}
                      />
                      <View style={{ flex: 1, marginHorizontal: 10 }}>
                        <Text style={styles.segTitle} numberOfLines={1}>{seg.title}</Text>
                        <Text style={styles.segSub} numberOfLines={1}>{seg.description}</Text>
                      </View>
                      <SafetyBadge score={seg.safetyScore} riskLevel={seg.riskLevel} size="small" />
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Filtered Incident Records with Provenance */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <View style={styles.panelCardHeader}>
                  <Text style={styles.sectionTitle}>
                    Filtered Points ({filteredIncidents.length})
                  </Text>
                  <Text style={styles.hintLabel}>
                    {showSyntheticDemo ? 'Session + Synthetic Demo' : 'Real / Session Only'}
                  </Text>
                </View>

                {filteredIncidents.length === 0 ? (
                  <Text style={styles.emptyNotice}>
                    No records match this time/category filter. Unmapped streets represent missing coverage, not guaranteed safety.
                  </Text>
                ) : (
                  filteredIncidents.map((inc) => (
                    <TouchableOpacity
                      key={inc.id}
                      style={styles.incItem}
                      onPress={() =>
                        setFocusRequest({
                          latitude: inc.latitude,
                          longitude: inc.longitude,
                          zoom: 16,
                          seq: Date.now(),
                        })
                      }
                      activeOpacity={0.78}
                    >
                      <View
                        style={[
                          styles.incSeverityDot,
                          {
                            backgroundColor:
                              inc.severity === 'high'
                                ? Theme.colors.crimson
                                : inc.severity === 'medium'
                                ? Theme.colors.amber
                                : Theme.colors.cyan,
                          },
                        ]}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.incItemTitle}>
                          {inc.categoryLabel || inc.category}{' '}
                          {inc.provenance === 'synthetic_demo' ? '• Synthetic Demo' : ''}
                        </Text>
                        <Text style={styles.incItemDesc} numberOfLines={2}>{inc.description}</Text>
                      </View>
                      <Ionicons name="locate-outline" size={16} color={Theme.colors.teal} />
                    </TouchableOpacity>
                  ))
                )}

                <View style={styles.stateNoteBox}>
                  <Text style={styles.stateNoteText}>{OFFICIAL_STATE_CONTEXT.note}</Text>
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  filtersContainer: { width: '100%' },
  filterRow: { alignItems: 'center', gap: 8 },
  filterPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: Theme.radii.full,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  activeFilterPill: { backgroundColor: Theme.colors.obsidian, borderColor: Theme.colors.obsidian },
  filterText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textSecondary },
  activeFilterText: { color: '#FFFFFF' },
  filterDivider: { width: 1, height: 20, backgroundColor: Theme.colors.borderCard, marginHorizontal: 4 },
  catChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Theme.radii.full,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  activeCatChip: { backgroundColor: Theme.colors.tealLight, borderColor: Theme.colors.teal },
  catChipText: { fontSize: 11, fontWeight: '600', color: Theme.colors.textSecondary },
  activeCatChipText: { color: Theme.colors.tealDark, fontWeight: '700' },
  scrollContent: { padding: 16, paddingBottom: 80 },
  desktopScrollContent: { padding: 24, paddingBottom: 48 },
  workspaceGrid: {
    width: '100%',
    maxWidth: 1440,
    alignSelf: 'center',
    flexDirection: 'column',
    gap: 20,
  },
  wideWorkspaceGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  leftCol: { width: '100%', gap: 14 },
  wideLeftCol: { flex: 1.25 },
  rightCol: { width: '100%', gap: 14 },
  wideRightCol: { flex: 0.85 },
  mapPanel: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 14,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  mapTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
    flexWrap: 'wrap',
    gap: 8,
  },
  coveragePill: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pulseDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Theme.colors.teal },
  coverageText: { fontSize: 10, fontWeight: '800', color: Theme.colors.tealDark, letterSpacing: 0.6 },
  synthToggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sourceHint: { fontSize: 11, fontWeight: '700', color: Theme.colors.amber },
  largeMapDesktop: { height: 500, borderRadius: Theme.radii.md },
  largeMapMobile: { height: 320, borderRadius: Theme.radii.md },
  panelCard: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  panelCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  microTag: { fontSize: 10, fontWeight: '800', color: Theme.colors.amber, letterSpacing: 0.7 },
  corridorTitle: { fontSize: 17, fontWeight: '800', color: Theme.colors.textPrimary, marginTop: 2 },
  corridorDesc: { fontSize: 12, color: Theme.colors.textSecondary, lineHeight: 18, marginBottom: 14 },
  barsStack: { gap: 10 },
  barItem: { gap: 4 },
  barHeader: { flexDirection: 'row', justifyContent: 'space-between' },
  barLabel: { fontSize: 11, fontWeight: '600', color: Theme.colors.textSecondary },
  barVal: { fontSize: 12, fontWeight: '700', color: Theme.colors.textPrimary },
  track: { height: 6, borderRadius: 3, backgroundColor: Theme.colors.canvas, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3 },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: Theme.colors.textPrimary },
  hintLabel: { fontSize: 11, fontWeight: '600', color: Theme.colors.teal },
  segmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: Theme.radii.md,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    marginBottom: 8,
  },
  activeSegmentRow: { backgroundColor: Theme.colors.tealLight, borderColor: Theme.colors.teal },
  segDot: { width: 9, height: 9, borderRadius: 5 },
  segTitle: { fontSize: 12, fontWeight: '700', color: Theme.colors.textPrimary },
  segSub: { fontSize: 11, color: Theme.colors.textMuted, marginTop: 1 },
  emptyNotice: { fontSize: 12, color: Theme.colors.textSecondary, lineHeight: 17 },
  incItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: Theme.radii.sm,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    marginBottom: 8,
    gap: 10,
  },
  incSeverityDot: { width: 8, height: 8, borderRadius: 4 },
  incItemTitle: { fontSize: 12, fontWeight: '700', color: Theme.colors.textPrimary },
  incItemDesc: { fontSize: 11, color: Theme.colors.textSecondary, marginTop: 1 },
  stateNoteBox: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
  },
  stateNoteText: { fontSize: 10, color: Theme.colors.textMuted, lineHeight: 14 },
});

export default HeatmapScreen;
