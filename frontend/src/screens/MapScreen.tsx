/**
 * MapScreen (Spatial Navigator — Coimbatore GIS Command Workspace)
 * Integrates Abhaya Grid geospatial capabilities into SafeRoute's architecture:
 *  - Guaranteed accessible `← Back` button + Hazard Dispatch pick-location mode
 *  - Coimbatore, Tamil Nadu initial focus with Indian city/neighbourhood/PIN search
 *  - MapLibre GL JS WebGL density heatmap, clustered incident markers, & Coimbatore zones
 *  - Historical time-window (1w..3y), planned travel hour range (0-23h), & category filters
 *  - Viewport-based Police, 24/7 Pharmacy, & Hospital discovery (Overpass API)
 *  - Dynamic Regional Risk Zone panel (5km / 10km / 20km radius) with strict data provenance
 */
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  ScrollView,
  Switch,
  TextInput,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import Config from '../constants/config';
import WorkspaceHeader from '../components/WorkspaceHeader';
import LocationStatusBanner from '../components/LocationStatusBanner';
import CustomButton from '../components/CustomButton';
import MapViewComponent, {
  MapBasemapStyle,
  MapFocusRequest,
  MapLayerVisibility,
  MapViewportEvent,
} from '../maps/MapViewComponent';
import SafetyHeatmapLegend from '../maps/SafetyHeatmap';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';
import IncidentService, {
  ALL_INCIDENT_CATEGORIES,
  CATEGORY_LABELS,
} from '../services/incidentService';
import SafetyService, {
  COIMBATORE_ZONES,
  OFFICIAL_STATE_CONTEXT,
} from '../services/safetyService';
import FacilityService, {
  SafetyFacility,
  formatDistance,
} from '../services/facilityService';
import GeocodingService, { PlaceSuggestion } from '../services/geocodingService';
import RouteService from '../services/routeService';
import { Coordinates, RouteOption, LocationPoint } from '../types/route';
import {
  CoimbatoreZone,
  HeatmapSegment,
  HistoricalTimeWindow,
  IncidentCategory,
  IncidentReport,
} from '../types/incident';

type InspectorTab = 'regional' | 'filters' | 'hazards' | 'layers';

interface MapScreenProps {
  route?: any;
  navigation?: any;
  onBackFromTab?: () => void;
}

const TIME_WINDOWS: { value: HistoricalTimeWindow; label: string }[] = [
  { value: '1w', label: 'Past Week' },
  { value: '1m', label: 'Past Month' },
  { value: '6m', label: '6 Months' },
  { value: '1y', label: '1 Year' },
  { value: '2y', label: '2 Years' },
  { value: '3y', label: '3 Years' },
  { value: 'all', label: 'All Time' },
];

const formatHour = (h: number) => `${h % 12 || 12}:00 ${h >= 12 ? 'PM' : 'AM'}`;

export const MapScreen: React.FC<MapScreenProps> = ({ route, navigation, onBackFromTab }) => {
  const { width } = useWindowDimensions();
  const isWideLayout = width >= 980;

  const {
    currentLocation,
    currentAddress,
    refreshLocation,
    retryLocation,
    isLoadingLocation,
    isConfirmed,
    status,
    errorMsg,
  } = useLocation();

  const passedRoute: RouteOption | undefined = route?.params?.selectedRoute;
  const passedRoutes: RouteOption[] | undefined = route?.params?.routes;
  const passedOrigin: LocationPoint | undefined = route?.params?.origin;
  const passedDest: LocationPoint | undefined = route?.params?.destination;
  const mode: 'navigate' | 'pick_report_location' = route?.params?.mode || 'navigate';
  const isStackDetail = route?.name === 'MapDetail';

  // Core Navigation & Route State
  const [destinationPoint, setDestinationPoint] = useState<LocationPoint | undefined>(passedDest);
  const [routesList, setRoutesList] = useState<RouteOption[]>(
    passedRoutes && passedRoutes.length > 0 ? passedRoutes : passedRoute ? [passedRoute] : []
  );
  const [activeRouteId, setActiveRouteId] = useState<string>(passedRoute?.id || '');
  const [pickedCoords, setPickedCoords] = useState<Coordinates | null>(null);

  // Quick Indian City / Neighbourhood / PIN Search State
  const [quickQuery, setQuickQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PlaceSuggestion[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const searchTimeoutRef = useRef<any>(null);

  // Panel & Map Controls
  const [isInspectorOpen, setIsInspectorOpen] = useState<boolean>(isWideLayout);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('regional');
  const [showFloatingLegend, setShowFloatingLegend] = useState<boolean>(false);
  const [basemap, setBasemap] = useState<MapBasemapStyle>('voyager');
  const [layers, setLayers] = useState<MapLayerVisibility>({
    incidents: true,
    densityHeatmap: true,
    heatmapCorridors: true,
    facilities: true,
    zones: true,
    routes: true,
  });

  // Temporal, Historical, Category, & Synthetic Isolation Filters (Abhaya Grid features)
  const [timeWindow, setTimeWindow] = useState<HistoricalTimeWindow>('1y');
  const [filterByHour, setFilterByHour] = useState<boolean>(false);
  const [startHour, setStartHour] = useState<number>(20);
  const [endHour, setEndHour] = useState<number>(4);
  const [selectedCategories, setSelectedCategories] = useState<IncidentCategory[]>(ALL_INCIDENT_CATEGORIES);
  const [showSyntheticDemo, setShowSyntheticDemo] = useState<boolean>(true);
  const [radiusKm, setRadiusKm] = useState<number>(10);

  // Geospatial Datasets
  const [realIncidents, setRealIncidents] = useState<IncidentReport[]>([]);
  const [incidentsStatusMsg, setIncidentsStatusMsg] = useState<string>('');
  const [selectedIncident, setSelectedIncident] = useState<IncidentReport | null>(null);
  const [heatmapSegments, setHeatmapSegments] = useState<HeatmapSegment[]>([]);
  const [selectedZone, setSelectedZone] = useState<CoimbatoreZone>(COIMBATORE_ZONES[0]);
  const [facilities, setFacilities] = useState<SafetyFacility[]>([]);
  const [facilitiesIsDemo, setFacilitiesIsDemo] = useState<boolean>(true);
  const [facilityFilter, setFacilityFilter] = useState<'all' | 'police' | 'pharmacy' | 'hospital'>('all');

  // Confirmed GPS / Explicit Origin (STRICTLY null when unconfirmed; never treat Coimbatore default as current GPS)
  const defaultCoimbatore = Config.DEFAULT_REGION;
  const confirmedUserOrigin: Coordinates | null =
    passedOrigin?.coordinates || (isConfirmed && currentLocation ? currentLocation : null);
  const initialMapCenter = confirmedUserOrigin || defaultCoimbatore;
  const [viewportCenter, setViewportCenter] = useState<Coordinates>(initialMapCenter);
  const [focusRequest, setFocusRequest] = useState<MapFocusRequest | null>(null);
  const hasAutoFocusedGps = useRef(false);

  // Automatically fly to the user's confirmed GPS coordinates on first fix when no explicit origin/dest was passed
  useEffect(() => {
    if (isConfirmed && currentLocation && !passedOrigin && !passedDest && !hasAutoFocusedGps.current) {
      hasAutoFocusedGps.current = true;
      setViewportCenter(currentLocation);
      setFocusRequest({
        latitude: currentLocation.latitude,
        longitude: currentLocation.longitude,
        zoom: 15,
        seq: Date.now(),
      });
    }
  }, [isConfirmed, currentLocation, passedOrigin, passedDest]);

  useEffect(() => {
    if (passedDest) setDestinationPoint(passedDest);
    if (passedRoutes && passedRoutes.length > 0) {
      setRoutesList(passedRoutes);
      setActiveRouteId(passedRoute?.id || passedRoutes[0].id);
    } else if (passedRoute) {
      setRoutesList([passedRoute]);
      setActiveRouteId(passedRoute.id);
    }
  }, [passedDest, passedRoute, passedRoutes]);

  // Load route alternatives ONLY when both confirmed origin & destination are present
  useEffect(() => {
    if (!confirmedUserOrigin || !destinationPoint?.coordinates) return;
    if (passedRoutes && passedRoutes.length > 0) return;

    let cancelled = false;
    RouteService.evaluateRoutes({
      origin: confirmedUserOrigin,
      destination: destinationPoint.coordinates,
      travelMode: 'driving',
    })
      .then((res) => {
        if (!cancelled && res.routes.length > 0) {
          setRoutesList(res.routes);
          setActiveRouteId(res.routes[0].id);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [confirmedUserOrigin?.latitude, confirmedUserOrigin?.longitude, destinationPoint?.coordinates, passedRoutes]);

  // Initial Geospatial Fetch centered on confirmed origin or Coimbatore regional preview
  useEffect(() => {
    let active = true;
    const lat = initialMapCenter.latitude;
    const lng = initialMapCenter.longitude;

    const loadInitial = async () => {
      const [incRes, segRes, facRes] = await Promise.all([
        IncidentService.getNearbyIncidentsWithMeta(lat, lng, 15000),
        SafetyService.getHeatmapSegmentsWithMeta(lat, lng, 'all'),
        FacilityService.getNearbyFacilities({ latitude: lat, longitude: lng }, 3500),
      ]);
      if (!active) return;
      setRealIncidents(incRes.incidents);
      setIncidentsStatusMsg(incRes.sourceMessage);
      setHeatmapSegments(segRes.segments);
      setFacilities(facRes.facilities);
      setFacilitiesIsDemo(facRes.isDemoData);
      setSelectedZone(SafetyService.findNearestCoimbatoreZone({ latitude: lat, longitude: lng }));
    };

    loadInitial();
    return () => {
      active = false;
    };
  }, [initialMapCenter.latitude, initialMapCenter.longitude]);

  // Combine strictly separated datasets according to user toggle & apply Abhaya Grid filters
  const syntheticDemoList = useMemo(() => IncidentService.getSyntheticDemoIncidents(), []);

  const combinedIncidents = useMemo(() => {
    return showSyntheticDemo ? [...realIncidents, ...syntheticDemoList] : [...realIncidents];
  }, [realIncidents, syntheticDemoList, showSyntheticDemo]);

  const filteredIncidents = useMemo(() => {
    return IncidentService.filterIncidents(combinedIncidents, {
      categories: selectedCategories,
      timeWindow,
      startHour,
      endHour,
      filterByHour,
    });
  }, [combinedIncidents, selectedCategories, timeWindow, startHour, endHour, filterByHour]);

  // Regional Risk Zone summary dynamically updated on pan/zoom or filter change
  const regionalSummary = useMemo(() => {
    return IncidentService.computeRegionalSummary(filteredIncidents, viewportCenter, radiusKm);
  }, [filteredIncidents, viewportCenter, radiusKm]);

  const filteredFacilities = useMemo(() => {
    if (facilityFilter === 'all') return facilities;
    return facilities.filter((f) => f.type === facilityFilter);
  }, [facilities, facilityFilter]);

  // Viewport pan/zoom handler (Abhaya Grid dynamic Overpass & regional zone update)
  const handleViewportChange = useCallback(async (vp: MapViewportEvent) => {
    setViewportCenter(vp.center);
    setSelectedZone(SafetyService.findNearestCoimbatoreZone(vp.center));

    if (vp.zoom >= 11) {
      const facRes = await FacilityService.getFacilitiesInBounds(vp.bounds, vp.center);
      setFacilities(facRes.facilities);
      setFacilitiesIsDemo(facRes.isDemoData);
    }
  }, []);

  // Debounced Indian city / neighbourhood / PIN search right in Spatial Navigator
  const handleQuickQueryChange = (text: string) => {
    setQuickQuery(text);
    if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);

    if (!text.trim()) {
      setShowSearchDropdown(false);
      setSearchResults([]);
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    setShowSearchDropdown(true);
    searchTimeoutRef.current = setTimeout(async () => {
      const places = await GeocodingService.searchPlaces(text);
      setSearchResults(places);
      setIsSearching(false);
    }, 350);
  };

  const handleSelectPlace = async (place: PlaceSuggestion) => {
    setShowSearchDropdown(false);
    setQuickQuery(place.name);
    await GeocodingService.saveRecentDestination(place);

    const coords = { latitude: place.latitude, longitude: place.longitude };
    setDestinationPoint({
      name: place.name,
      address: place.address,
      coordinates: coords,
    });
    setViewportCenter(coords);
    setSelectedZone(SafetyService.findNearestCoimbatoreZone(coords));
    setFocusRequest({ ...coords, zoom: 14.5, pitch: 25, seq: Date.now() });
  };

  const handleBackNavigation = () => {
    if (isStackDetail) {
      if (navigation?.canGoBack()) navigation.goBack();
      else navigation?.navigate('Main', { screen: 'HomeTab' });
      return;
    }
    if (onBackFromTab) {
      onBackFromTab();
      return;
    }
    if (navigation?.canGoBack()) navigation.goBack();
    else navigation?.navigate('HomeTab');
  };

  const handleConfirmPickedLocation = () => {
    if (!pickedCoords) return;
    const pickedPoint: LocationPoint = {
      name: `Pinned Point (${pickedCoords.latitude.toFixed(4)}, ${pickedCoords.longitude.toFixed(4)})`,
      address: `${selectedZone.name}, Coimbatore`,
      coordinates: pickedCoords,
    };

    if (isStackDetail) {
      navigation.navigate('IncidentReport', { pickedLocation: pickedPoint });
    } else {
      navigation.navigate('ReportsTab', { pickedLocation: pickedPoint });
    }
  };

  const toggleLayer = (key: keyof MapLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: prev[key] === false }));
  };

  const toggleCategory = (cat: IncidentCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const jumpToCoimbatore = () => {
    const cbe = Config.DEFAULT_REGION;
    setViewportCenter(cbe);
    setSelectedZone(COIMBATORE_ZONES[0]);
    setFocusRequest({ latitude: cbe.latitude, longitude: cbe.longitude, zoom: 13.2, pitch: 0, seq: Date.now() });
  };

  const activeRoute = routesList.find((r) => r.id === activeRouteId) || routesList[0];

  return (
    <SafeAreaView style={styles.safeArea}>
      <WorkspaceHeader
        title="Spatial Navigator — Coimbatore GIS"
        subtitle={
          mode === 'pick_report_location'
            ? 'Click any street on the map to pin an incident location'
            : activeRoute
            ? `Active Corridor: ${activeRoute.name}`
            : `${selectedZone.name} • PIN ${selectedZone.pinCode}`
        }
        showBack
        backLabel="Back"
        onBackPress={handleBackNavigation}
        gnssStatus={
          confirmedUserOrigin
            ? formatCoordinates(confirmedUserOrigin.latitude, confirmedUserOrigin.longitude)
            : status === 'loading'
            ? 'Detecting GPS...'
            : 'No GPS Fix'
        }
        isGnssLocked={Boolean(confirmedUserOrigin)}
        statusBadge={{
          label: showSyntheticDemo ? 'SYNTHETIC DEMO LAYER ON' : 'VERIFIED / SESSION ONLY',
          tone: showSyntheticDemo ? 'demo' : 'live',
        }}
        actions={[
          {
            label: 'Coimbatore',
            icon: 'compass-outline',
            onPress: jumpToCoimbatore,
          },
          {
            label: 'Report Here',
            icon: 'warning-outline',
            onPress: () =>
              navigation?.navigate('IncidentReport', {
                prefillLocation: {
                  name: selectedZone.name,
                  address: `${selectedZone.name}, Coimbatore ${selectedZone.pinCode}`,
                  coordinates: viewportCenter,
                },
              }),
          },
          {
            label: isInspectorOpen ? 'Hide Panel' : 'GIS Panel',
            icon: isInspectorOpen ? 'chevron-forward-circle-outline' : 'reader-outline',
            variant: 'obsidian',
            onPress: () => setIsInspectorOpen((v) => !v),
          },
        ]}
      >
        {/* Integrated Indian City / Neighbourhood / PIN Code Search & Destination Controls */}
        <View style={styles.searchBarRow}>
          <View style={styles.inlineSearchBox}>
            <Ionicons name="search" size={15} color={Theme.colors.teal} style={{ marginRight: 8 }} />
            <TextInput
              value={quickQuery}
              onChangeText={handleQuickQueryChange}
              placeholder="Search Coimbatore neighbourhood, street, city, or 6-digit PIN (e.g. 641002, RS Puram)..."
              placeholderTextColor={Theme.colors.textMuted}
              style={styles.inlineSearchInput}
              returnKeyType="search"
            />
            {isSearching && <ActivityIndicator size="small" color={Theme.colors.teal} />}
            {quickQuery.length > 0 && !isSearching && (
              <TouchableOpacity
                onPress={() => {
                  setQuickQuery('');
                  setShowSearchDropdown(false);
                }}
              >
                <Ionicons name="close-circle" size={16} color={Theme.colors.textMuted} />
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={styles.destSearchBtn}
            onPress={() =>
              navigation?.navigate('LocationSearch', {
                target: confirmedUserOrigin ? 'destination' : 'origin',
                currentOrigin:
                  passedOrigin ||
                  (confirmedUserOrigin
                    ? {
                        name: currentAddress || 'Current GPS Position',
                        address: currentAddress,
                        coordinates: confirmedUserOrigin,
                      }
                    : undefined),
                currentDestination: destinationPoint,
                returnScreen: isStackDetail ? 'MapDetail' : 'MapTab',
              })
            }
            activeOpacity={0.8}
          >
            <Ionicons name="navigate-circle-outline" size={16} color={Theme.colors.teal} />
            <Text style={styles.destSearchBtnText}>Route Planner</Text>
          </TouchableOpacity>

          {destinationPoint && confirmedUserOrigin && (
            <TouchableOpacity
              style={styles.compareRoutesBtn}
              onPress={() =>
                navigation?.navigate('RouteComparison', {
                  origin: passedOrigin || {
                    name: currentAddress || 'Current GPS Position',
                    address: currentAddress,
                    coordinates: confirmedUserOrigin,
                  },
                  destination: destinationPoint,
                })
              }
              activeOpacity={0.85}
            >
              <Ionicons name="git-compare-outline" size={15} color="#FFFFFF" />
              <Text style={styles.compareRoutesBtnText}>Compare Routes</Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Inline Autocomplete Dropdown */}
        {showSearchDropdown && (
          <View style={styles.searchDropdown}>
            {searchResults.length === 0 && !isSearching ? (
              <Text style={styles.dropdownEmpty}>No matching Indian locations or PIN codes found.</Text>
            ) : (
              searchResults.slice(0, 5).map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.dropdownRow}
                  onPress={() => handleSelectPlace(item)}
                >
                  <Ionicons
                    name={item.type === 'pincode' ? 'mail-open-outline' : 'location-outline'}
                    size={15}
                    color={Theme.colors.teal}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.dropdownTitle} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.dropdownSub} numberOfLines={1}>{item.address}</Text>
                  </View>
                  <Text style={styles.dropdownAction}>Fly To →</Text>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
      </WorkspaceHeader>

      {/* Pick Location Confirmation Strip when opened from Hazard Dispatch */}
      {mode === 'pick_report_location' && (
        <View style={styles.pickBanner}>
          <Ionicons name="pin" size={16} color={Theme.colors.amber} />
          <Text style={styles.pickBannerText}>
            {pickedCoords
              ? `Pinned: ${pickedCoords.latitude.toFixed(5)}, ${pickedCoords.longitude.toFixed(5)} (${selectedZone.name})`
              : 'Tap anywhere on the Coimbatore map to select the exact hazard location'}
          </Text>
          {pickedCoords && (
            <TouchableOpacity style={styles.confirmPickBtn} onPress={handleConfirmPickedLocation}>
              <Text style={styles.confirmPickText}>Confirm & Return</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Real-time GPS Status Strip when unconfirmed/detecting/denied */}
      {status !== 'confirmed' && (
        <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4 }}>
          <LocationStatusBanner compact />
        </View>
      )}

      {/* Main GIS Map + Collapsible 4-Tab Inspector */}
      <View style={[styles.workspaceSplit, isWideLayout && styles.wideWorkspaceSplit]}>
        {/* Interactive MapLibre Canvas */}
        <View style={styles.mapStage}>
          <MapViewComponent
            initialRegion={initialMapCenter}
            origin={confirmedUserOrigin}
            destination={destinationPoint?.coordinates || null}
            pickedCoordinate={pickedCoords}
            routes={routesList}
            selectedRouteId={activeRouteId}
            incidents={filteredIncidents}
            selectedIncidentId={selectedIncident?.id}
            heatmapSegments={heatmapSegments}
            zones={COIMBATORE_ZONES}
            selectedZoneId={selectedZone.id}
            facilities={filteredFacilities}
            layers={layers}
            basemap={basemap}
            focusCoordinate={focusRequest}
            allowCoordinatePick={mode === 'pick_report_location'}
            showCenterCrosshair={inspectorTab === 'regional'}
            onSelectCoordinate={(coords) => setPickedCoords(coords)}
            onSelectRoute={(id) => setActiveRouteId(id)}
            onSelectIncident={(inc) => {
              setSelectedIncident(inc);
              setInspectorTab('hazards');
              setIsInspectorOpen(true);
            }}
            onSelectZone={(z) => {
              setSelectedZone(z);
              setFocusRequest({ latitude: z.center.latitude, longitude: z.center.longitude, zoom: 14.5, seq: Date.now() });
            }}
            onSelectFacility={(fac) => {
              setFocusRequest({ latitude: fac.latitude, longitude: fac.longitude, zoom: 16.5, seq: Date.now() });
              setInspectorTab('hazards');
              setIsInspectorOpen(true);
            }}
            onViewportChange={handleViewportChange}
            style={styles.fullMap}
            showZoomControls
            showRecenterControl
            showAttribution
            isLoading={isLoadingLocation}
            errorMsg={errorMsg}
            onRetryLocation={retryLocation}
          />

          {/* Compact Non-Overlapping Top-Left Layer Toggle Pills */}
          <View style={styles.layerBar}>
            <TouchableOpacity
              style={[styles.layerChip, layers.densityHeatmap && styles.layerChipActive]}
              onPress={() => toggleLayer('densityHeatmap')}
            >
              <Ionicons name="flame" size={12} color={layers.densityHeatmap ? '#FFFFFF' : Theme.colors.textSecondary} />
              <Text style={[styles.layerChipText, layers.densityHeatmap && styles.layerChipTextActive]}>
                Heatmap
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.layerChip, layers.incidents && styles.layerChipActive]}
              onPress={() => toggleLayer('incidents')}
            >
              <Ionicons name="warning" size={12} color={layers.incidents ? '#FFFFFF' : Theme.colors.textSecondary} />
              <Text style={[styles.layerChipText, layers.incidents && styles.layerChipTextActive]}>
                Points ({filteredIncidents.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.layerChip, layers.facilities && styles.layerChipActive]}
              onPress={() => toggleLayer('facilities')}
            >
              <Ionicons name="medkit" size={12} color={layers.facilities ? '#FFFFFF' : Theme.colors.textSecondary} />
              <Text style={[styles.layerChipText, layers.facilities && styles.layerChipTextActive]}>
                Safe Havens ({filteredFacilities.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.layerChip, layers.zones && styles.layerChipActive]}
              onPress={() => toggleLayer('zones')}
            >
              <Ionicons name="grid-outline" size={12} color={layers.zones ? '#FFFFFF' : Theme.colors.textSecondary} />
              <Text style={[styles.layerChipText, layers.zones && styles.layerChipTextActive]}>
                Coimbatore Zones
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.layerChip, showFloatingLegend && styles.layerChipTeal]}
              onPress={() => setShowFloatingLegend((v) => !v)}
            >
              <Ionicons
                name="information-circle-outline"
                size={13}
                color={showFloatingLegend ? '#FFFFFF' : Theme.colors.teal}
              />
              <Text
                style={[
                  styles.layerChipText,
                  showFloatingLegend ? styles.layerChipTextActive : { color: Theme.colors.tealDark },
                ]}
              >
                Legend
              </Text>
            </TouchableOpacity>
          </View>

          {showFloatingLegend && (
            <View style={styles.floatingLegendBox}>
              <SafetyHeatmapLegend compact showDisclaimer showFacilityMarkers />
            </View>
          )}
        </View>

        {/* Collapsible Right GIS Inspector Panel */}
        {isInspectorOpen && (
          <View style={[styles.inspectorPanel, isWideLayout ? styles.desktopInspector : styles.mobileInspector]}>
            <View style={styles.inspectorTabs}>
              {(
                [
                  { key: 'regional', label: 'Regional', icon: 'analytics-outline' },
                  { key: 'filters', label: 'Filters', icon: 'funnel-outline' },
                  { key: 'hazards', label: 'Details', icon: 'shield-outline' },
                  { key: 'layers', label: 'Layers', icon: 'layers-outline' },
                ] as { key: InspectorTab; label: string; icon: keyof typeof Ionicons.glyphMap }[]
              ).map((tab) => {
                const active = inspectorTab === tab.key;
                return (
                  <TouchableOpacity
                    key={tab.key}
                    onPress={() => setInspectorTab(tab.key)}
                    style={[styles.inspectorTabBtn, active && styles.inspectorTabBtnActive]}
                  >
                    <Ionicons
                      name={tab.icon}
                      size={13}
                      color={active ? Theme.colors.teal : Theme.colors.textMuted}
                    />
                    <Text style={[styles.inspectorTabText, active && styles.inspectorTabTextActive]}>
                      {tab.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView style={styles.inspectorScroll} contentContainerStyle={styles.inspectorContent}>
              {/* TAB 1: REGIONAL INTELLIGENCE (Abhaya Grid 20km zone adapted + Coimbatore zones) */}
              {inspectorTab === 'regional' && (
                <>
                  {/* Active Coimbatore Zone Card */}
                  <View style={styles.panelCard}>
                    <View style={styles.panelCardTop}>
                      <Text style={styles.panelTag}>COIMBATORE NEIGHBOURHOOD ZONE</Text>
                      <Text style={styles.pinBadge}>PIN {selectedZone.pinCode}</Text>
                    </View>
                    <Text style={styles.panelTitle}>{selectedZone.name}</Text>
                    <Text style={styles.panelDesc}>{selectedZone.description}</Text>
                    <View style={styles.infraBox}>
                      <Text style={styles.infraLine}>
                        <Text style={{ fontWeight: '700' }}>Road Context: </Text>
                        {selectedZone.roadType}
                      </Text>
                      <Text style={styles.infraLine}>
                        <Text style={{ fontWeight: '700' }}>Estimated Lighting: </Text>
                        {selectedZone.estimatedLightingLevel} (Geo-indicator only)
                      </Text>
                    </View>

                    {/* Quick Jump Across Coimbatore Zones */}
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        {COIMBATORE_ZONES.map((z) => {
                          const sel = z.id === selectedZone.id;
                          return (
                            <TouchableOpacity
                              key={z.id}
                              style={[styles.zoneJumpChip, sel && styles.zoneJumpChipActive]}
                              onPress={() => {
                                setSelectedZone(z);
                                setFocusRequest({
                                  latitude: z.center.latitude,
                                  longitude: z.center.longitude,
                                  zoom: 14.5,
                                  seq: Date.now(),
                                });
                              }}
                            >
                              <Text style={[styles.zoneJumpText, sel && { color: '#FFFFFF' }]}>
                                {z.name.split('&')[0].trim()}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </ScrollView>
                  </View>

                  {/* Dynamic Radius Regional Risk Assessment */}
                  <View style={styles.panelCard}>
                    <View style={styles.panelCardTop}>
                      <Text style={styles.panelTag}>REGIONAL RADIUS SUMMARY</Text>
                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        {[5, 10, 20].map((km) => (
                          <TouchableOpacity
                            key={km}
                            onPress={() => setRadiusKm(km)}
                            style={[styles.radChip, radiusKm === km && styles.radChipActive]}
                          >
                            <Text style={[styles.radText, radiusKm === km && { color: '#FFFFFF' }]}>
                              {km}km
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    <View style={styles.statsGrid}>
                      <View style={styles.statBox}>
                        <Text style={styles.statVal}>{regionalSummary.total}</Text>
                        <Text style={styles.statLbl}>Matching Records</Text>
                      </View>
                      <View style={styles.statBox}>
                        <Text style={styles.statVal}>{filteredFacilities.length}</Text>
                        <Text style={styles.statLbl}>Safe Havens</Text>
                      </View>
                    </View>

                    {/* Category Distribution */}
                    {Object.keys(regionalSummary.breakdown).length > 0 ? (
                      <View style={styles.breakdownList}>
                        <Text style={styles.subSectionLabel}>Category Distribution in Radius:</Text>
                        {Object.entries(regionalSummary.breakdown)
                          .sort((a, b) => b[1] - a[1])
                          .map(([catLabel, count]) => (
                            <View key={catLabel} style={styles.breakdownRow}>
                              <Text style={styles.breakdownName}>{catLabel}</Text>
                              <Text style={styles.breakdownCount}>{count}</Text>
                            </View>
                          ))}
                      </View>
                    ) : (
                      <Text style={styles.emptyNotice}>
                        No matching records in {radiusKm} km radius. Unmapped areas mean missing data, not guaranteed safety.
                      </Text>
                    )}

                    {/* Explicit Data Provenance Breakdown */}
                    <View style={styles.provenanceBox}>
                      <Text style={styles.subSectionLabel}>Data Provenance Separation:</Text>
                      <Text style={styles.provLine}>• Verified Backend Records: {regionalSummary.verifiedCount}</Text>
                      <Text style={styles.provLine}>• Community Session Reports: {regionalSummary.sessionCount}</Text>
                      <Text style={[styles.provLine, { color: Theme.colors.amber }]}>
                        • Synthetic Demo Records: {regionalSummary.syntheticCount} (Visual preview only)
                      </Text>
                      <Text style={styles.provFootnote}>{OFFICIAL_STATE_CONTEXT.note}</Text>
                    </View>
                  </View>
                </>
              )}

              {/* TAB 2: TEMPORAL, HISTORICAL & CATEGORY FILTERS (Abhaya Grid adapted) */}
              {inspectorTab === 'filters' && (
                <>
                  {/* Explicit Synthetic Demo Layer Switch */}
                  <View style={[styles.panelCard, { borderColor: showSyntheticDemo ? Theme.colors.amberBorder : Theme.colors.borderCard }]}>
                    <View style={styles.switchRow}>
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.panelTitle}>Synthetic Coimbatore Demo Layer</Text>
                        <Text style={styles.panelDesc}>
                          Toggle synthetic test markers for visual heatmap & filter preview. Never mixed with verified records.
                        </Text>
                      </View>
                      <Switch
                        value={showSyntheticDemo}
                        onValueChange={setShowSyntheticDemo}
                        trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.amber }}
                        thumbColor="#FFFFFF"
                      />
                    </View>
                  </View>

                  {/* Historical Window */}
                  <View style={styles.panelCard}>
                    <Text style={styles.panelTag}>HISTORICAL DATE WINDOW</Text>
                    <View style={styles.chipWrap}>
                      {TIME_WINDOWS.map((tw) => {
                        const active = timeWindow === tw.value;
                        return (
                          <TouchableOpacity
                            key={tw.value}
                            onPress={() => setTimeWindow(tw.value)}
                            style={[styles.filterChip, active && styles.filterChipActive]}
                          >
                            <Text style={[styles.filterChipText, active && { color: '#FFFFFF' }]}>
                              {tw.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Planned Travel Hour Range */}
                  <View style={styles.panelCard}>
                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.panelTag}>PLANNED TRAVEL TIME FILTER</Text>
                        <Text style={styles.panelDesc}>Filter incidents by hour of day (supports overnight)</Text>
                      </View>
                      <Switch
                        value={filterByHour}
                        onValueChange={setFilterByHour}
                        trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.teal }}
                        thumbColor="#FFFFFF"
                      />
                    </View>

                    {filterByHour && (
                      <View style={styles.hourControlsBox}>
                        <View style={styles.hourRow}>
                          <Text style={styles.hourLbl}>Start: {formatHour(startHour)}</Text>
                          <View style={styles.stepperBtns}>
                            <TouchableOpacity
                              style={styles.stepBtn}
                              onPress={() => setStartHour((h) => (h + 23) % 24)}
                            >
                              <Ionicons name="remove" size={14} color={Theme.colors.textPrimary} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.stepBtn}
                              onPress={() => setStartHour((h) => (h + 1) % 24)}
                            >
                              <Ionicons name="add" size={14} color={Theme.colors.textPrimary} />
                            </TouchableOpacity>
                          </View>
                        </View>

                        <View style={styles.hourRow}>
                          <Text style={styles.hourLbl}>End: {formatHour(endHour)}</Text>
                          <View style={styles.stepperBtns}>
                            <TouchableOpacity
                              style={styles.stepBtn}
                              onPress={() => setEndHour((h) => (h + 23) % 24)}
                            >
                              <Ionicons name="remove" size={14} color={Theme.colors.textPrimary} />
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.stepBtn}
                              onPress={() => setEndHour((h) => (h + 1) % 24)}
                            >
                              <Ionicons name="add" size={14} color={Theme.colors.textPrimary} />
                            </TouchableOpacity>
                          </View>
                        </View>

                        <View style={styles.chipWrap}>
                          <TouchableOpacity
                            style={styles.presetBtn}
                            onPress={() => { setStartHour(22); setEndHour(4); }}
                          >
                            <Text style={styles.presetText}>Late Night (10PM–4AM)</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.presetBtn}
                            onPress={() => { setStartHour(18); setEndHour(22); }}
                          >
                            <Text style={styles.presetText}>Evening (6PM–10PM)</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>

                  {/* Crime & Incident Typology Toggles */}
                  <View style={styles.panelCard}>
                    <View style={styles.panelCardTop}>
                      <Text style={styles.panelTag}>INCIDENT TYPOLOGY FILTERS</Text>
                      <TouchableOpacity
                        onPress={() =>
                          setSelectedCategories(
                            selectedCategories.length === ALL_INCIDENT_CATEGORIES.length
                              ? []
                              : ALL_INCIDENT_CATEGORIES
                          )
                        }
                      >
                        <Text style={styles.linkText}>
                          {selectedCategories.length === ALL_INCIDENT_CATEGORIES.length ? 'Clear' : 'Select All'}
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {ALL_INCIDENT_CATEGORIES.map((cat) => {
                      const checked = selectedCategories.includes(cat);
                      return (
                        <TouchableOpacity
                          key={cat}
                          style={styles.checkboxRow}
                          onPress={() => toggleCategory(cat)}
                        >
                          <Ionicons
                            name={checked ? 'checkbox' : 'square-outline'}
                            size={18}
                            color={checked ? Theme.colors.teal : Theme.colors.textMuted}
                          />
                          <Text style={styles.checkboxText}>{CATEGORY_LABELS[cat]}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </>
              )}

              {/* TAB 3: SELECTED INCIDENT DETAILS & NEARBY POLICE / PHARMACIES / HOSPITALS */}
              {inspectorTab === 'hazards' && (
                <>
                  {selectedIncident && (
                    <View style={[styles.panelCard, { borderColor: Theme.colors.teal }]}>
                      <View style={styles.panelCardTop}>
                        <Text
                          style={[
                            styles.panelTag,
                            {
                              color:
                                selectedIncident.provenance === 'synthetic_demo'
                                  ? Theme.colors.amber
                                  : Theme.colors.teal,
                            },
                          ]}
                        >
                          {selectedIncident.provenance === 'synthetic_demo'
                            ? 'SYNTHETIC DEMO MARKER'
                            : 'INCIDENT DETAILS'}
                        </Text>
                        <TouchableOpacity onPress={() => setSelectedIncident(null)}>
                          <Ionicons name="close" size={16} color={Theme.colors.textMuted} />
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.panelTitle}>{selectedIncident.categoryLabel}</Text>
                      <Text style={styles.panelDesc}>{selectedIncident.description}</Text>
                      <View style={styles.infraBox}>
                        <Text style={styles.infraLine}>Location: {selectedIncident.locationName || 'Coimbatore'}</Text>
                        <Text style={styles.infraLine}>
                          Date/Time: {new Date(selectedIncident.reportedAt).toLocaleString()}
                        </Text>
                        <Text style={styles.infraLine}>
                          Source: {selectedIncident.sourceLabel || 'SafeRoute'}
                        </Text>
                        <Text style={styles.infraLine}>
                          Verification: {(selectedIncident.verificationStatus || 'unverified').toUpperCase()}
                        </Text>
                        <Text style={styles.infraLine}>
                          Accuracy: {(selectedIncident.locationAccuracy || 'approximate').replace('_', ' ')}
                        </Text>
                      </View>
                    </View>
                  )}

                  {/* Nearby Police, Pharmacies & Hospitals (Overpass Viewport Discovery) */}
                  <View style={styles.panelCard}>
                    <View style={styles.panelCardTop}>
                      <Text style={styles.panelTag}>
                        NEARBY SAFE FACILITIES {facilitiesIsDemo ? '(DEMO FALLBACK)' : '(OSM LIVE)'}
                      </Text>
                    </View>

                    <View style={styles.facFilterRow}>
                      {(['all', 'police', 'pharmacy', 'hospital'] as const).map((ft) => (
                        <TouchableOpacity
                          key={ft}
                          onPress={() => setFacilityFilter(ft)}
                          style={[styles.radChip, facilityFilter === ft && styles.radChipActive]}
                        >
                          <Text style={[styles.radText, facilityFilter === ft && { color: '#FFFFFF' }]}>
                            {ft === 'all' ? 'All' : ft.charAt(0).toUpperCase() + ft.slice(1)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    {filteredFacilities.map((fac) => (
                      <TouchableOpacity
                        key={fac.id}
                        style={styles.facilityRow}
                        onPress={() =>
                          setFocusRequest({
                            latitude: fac.latitude,
                            longitude: fac.longitude,
                            zoom: 16.5,
                            seq: Date.now(),
                          })
                        }
                      >
                        <View
                          style={[
                            styles.facBadge,
                            {
                              backgroundColor:
                                fac.type === 'police'
                                  ? Theme.colors.cyanLight
                                  : fac.type === 'pharmacy'
                                  ? Theme.colors.tealLight
                                  : Theme.colors.emeraldBg,
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 10,
                              fontWeight: '800',
                              color:
                                fac.type === 'police'
                                  ? Theme.colors.cyanDark
                                  : fac.type === 'pharmacy'
                                  ? Theme.colors.tealDark
                                  : Theme.colors.emerald,
                            }}
                          >
                            {fac.type === 'police' ? 'P' : fac.type === 'pharmacy' ? 'Rx' : '+'}
                          </Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.facName} numberOfLines={1}>{fac.name}</Text>
                          <Text style={styles.facAddr} numberOfLines={1}>
                            {fac.address} {fac.open24Hours ? '• 24/7' : ''}
                          </Text>
                        </View>
                        <Text style={styles.facDist}>{formatDistance(fac.distanceMeters)}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <CustomButton
                    title="Report Incident at Map Center"
                    iconName="add-circle-outline"
                    variant="teal"
                    size="medium"
                    onPress={() =>
                      navigation?.navigate('IncidentReport', {
                        prefillLocation: {
                          name: selectedZone.name,
                          address: `${selectedZone.name}, Coimbatore`,
                          coordinates: viewportCenter,
                        },
                      })
                    }
                  />
                </>
              )}

              {/* TAB 4: BASEMAP, LAYERS & FULL LEGEND */}
              {inspectorTab === 'layers' && (
                <>
                  <View style={styles.panelCard}>
                    <Text style={styles.panelTag}>BASEMAP RENDERING</Text>
                    <View style={styles.basemapRow}>
                      {(
                        [
                          { key: 'voyager', label: 'Voyager Streets' },
                          { key: 'light', label: 'Clean Light' },
                          { key: 'dark', label: 'Midnight GIS' },
                        ] as { key: MapBasemapStyle; label: string }[]
                      ).map((bm) => (
                        <TouchableOpacity
                          key={bm.key}
                          onPress={() => setBasemap(bm.key)}
                          style={[styles.basemapChip, basemap === bm.key && styles.basemapChipActive]}
                        >
                          <Text style={[styles.basemapText, basemap === bm.key && { color: '#FFFFFF' }]}>
                            {bm.label}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <View style={styles.panelCard}>
                    <Text style={styles.panelTag}>GEOSPATIAL OVERLAYS</Text>
                    {[
                      { key: 'densityHeatmap' as const, label: 'WebGL Density Heatmap' },
                      { key: 'incidents' as const, label: 'Clustered Incident Markers' },
                      { key: 'facilities' as const, label: 'Police, 24/7 Pharmacies & Hospitals' },
                      { key: 'zones' as const, label: 'Coimbatore Reference Boundaries' },
                      { key: 'heatmapCorridors' as const, label: 'Corridor Sample Overlays' },
                      { key: 'routes' as const, label: 'Navigation Route Polylines' },
                    ].map((ov) => (
                      <View key={ov.key} style={styles.layerSwitchRow}>
                        <Text style={styles.layerSwitchLabel}>{ov.label}</Text>
                        <Switch
                          value={layers[ov.key] !== false}
                          onValueChange={() => toggleLayer(ov.key)}
                          trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.teal }}
                          thumbColor="#FFFFFF"
                        />
                      </View>
                    ))}
                    <Text style={[styles.provFootnote, { marginTop: 8 }]}>{incidentsStatusMsg}</Text>
                  </View>

                  <SafetyHeatmapLegend showDisclaimer showFacilityMarkers />
                </>
              )}
            </ScrollView>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Theme.colors.canvas },
  searchBarRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  inlineSearchBox: {
    flex: 1,
    minWidth: 240,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 12,
    height: 38,
  },
  inlineSearchInput: { flex: 1, fontSize: 12, color: Theme.colors.textPrimary },
  destSearchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 12,
    height: 38,
    gap: 6,
  },
  destSearchBtnText: { fontSize: 12, fontWeight: '700', color: Theme.colors.tealDark },
  compareRoutesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.teal,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 12,
    height: 38,
    gap: 6,
  },
  compareRoutesBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  searchDropdown: {
    marginTop: 8,
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    ...Theme.shadows.card,
    overflow: 'hidden',
  },
  dropdownEmpty: { padding: 12, fontSize: 12, color: Theme.colors.textMuted },
  dropdownRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderLight,
    gap: 10,
  },
  dropdownTitle: { fontSize: 12, fontWeight: '700', color: Theme.colors.textPrimary },
  dropdownSub: { fontSize: 11, color: Theme.colors.textMuted },
  dropdownAction: { fontSize: 11, fontWeight: '700', color: Theme.colors.teal },
  pickBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.amberBg,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.amberBorder,
    paddingHorizontal: 18,
    paddingVertical: 10,
    gap: 10,
  },
  pickBannerText: { flex: 1, fontSize: 12, fontWeight: '600', color: Theme.colors.textPrimary },
  confirmPickBtn: {
    backgroundColor: Theme.colors.teal,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Theme.radii.sm,
  },
  confirmPickText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  workspaceSplit: { flex: 1, flexDirection: 'column' },
  wideWorkspaceSplit: { flexDirection: 'row' },
  mapStage: { flex: 1, position: 'relative', backgroundColor: '#E2E8F0' },
  fullMap: { flex: 1, width: '100%', height: '100%', borderRadius: 0, borderWidth: 0 },
  layerBar: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    zIndex: 10,
    pointerEvents: 'box-none',
  },
  layerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Theme.radii.full,
    gap: 5,
    ...Theme.shadows.soft,
  },
  layerChipActive: { backgroundColor: Theme.colors.obsidian, borderColor: Theme.colors.obsidian },
  layerChipTeal: { backgroundColor: Theme.colors.teal, borderColor: Theme.colors.tealDark },
  layerChipText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textPrimary },
  layerChipTextActive: { color: '#FFFFFF' },
  floatingLegendBox: {
    position: 'absolute',
    bottom: 42,
    left: 12,
    maxWidth: 360,
    zIndex: 15,
    ...Theme.shadows.floating,
  },
  inspectorPanel: { backgroundColor: Theme.colors.canvas, borderColor: Theme.colors.borderCard },
  desktopInspector: { width: 380, height: '100%', borderLeftWidth: 1 },
  mobileInspector: { maxHeight: 330, width: '100%', borderTopWidth: 1 },
  inspectorTabs: {
    flexDirection: 'row',
    backgroundColor: Theme.colors.surfaceLight,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderCard,
    paddingHorizontal: 8,
    paddingTop: 6,
  },
  inspectorTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 9,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
    gap: 4,
  },
  inspectorTabBtnActive: { borderBottomColor: Theme.colors.teal },
  inspectorTabText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textMuted },
  inspectorTabTextActive: { color: Theme.colors.tealDark },
  inspectorScroll: { flex: 1 },
  inspectorContent: { padding: 14, gap: 12, paddingBottom: 70 },
  panelCard: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  panelCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  panelTag: { fontSize: 10, fontWeight: '800', color: Theme.colors.textMuted, letterSpacing: 0.7 },
  pinBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.cyanDark,
    backgroundColor: Theme.colors.cyanLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
  },
  panelTitle: { fontSize: 14, fontWeight: '800', color: Theme.colors.textPrimary, marginBottom: 3 },
  panelDesc: { fontSize: 12, color: Theme.colors.textSecondary, lineHeight: 17 },
  infraBox: {
    marginTop: 8,
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.sm,
    padding: 10,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    gap: 4,
  },
  infraLine: { fontSize: 11, color: Theme.colors.textSecondary },
  zoneJumpChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: Theme.radii.full,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  zoneJumpChipActive: { backgroundColor: Theme.colors.teal, borderColor: Theme.colors.tealDark },
  zoneJumpText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textPrimary },
  radChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Theme.radii.sm,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  radChipActive: { backgroundColor: Theme.colors.obsidian, borderColor: Theme.colors.obsidian },
  radText: { fontSize: 10, fontWeight: '700', color: Theme.colors.textSecondary },
  statsGrid: { flexDirection: 'row', gap: 10, marginTop: 6, marginBottom: 10 },
  statBox: {
    flex: 1,
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.sm,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  statVal: { fontSize: 18, fontWeight: '800', color: Theme.colors.textPrimary },
  statLbl: { fontSize: 10, fontWeight: '600', color: Theme.colors.textMuted },
  breakdownList: { gap: 5, marginBottom: 10 },
  subSectionLabel: { fontSize: 11, fontWeight: '800', color: Theme.colors.textPrimary, marginBottom: 3 },
  breakdownRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  breakdownName: { fontSize: 11, color: Theme.colors.textSecondary },
  breakdownCount: { fontSize: 11, fontWeight: '700', color: Theme.colors.textPrimary },
  emptyNotice: { fontSize: 11, color: Theme.colors.textMuted, lineHeight: 16, marginBottom: 10 },
  provenanceBox: {
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    gap: 3,
  },
  provLine: { fontSize: 11, color: Theme.colors.textSecondary, fontWeight: '600' },
  provFootnote: { fontSize: 10, color: Theme.colors.textMuted, lineHeight: 14, marginTop: 4 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Theme.radii.full,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  filterChipActive: { backgroundColor: Theme.colors.obsidian, borderColor: Theme.colors.obsidian },
  filterChipText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textSecondary },
  hourControlsBox: { marginTop: 10, gap: 8 },
  hourRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Theme.colors.canvas,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: Theme.radii.sm,
  },
  hourLbl: { fontSize: 12, fontWeight: '700', color: Theme.colors.textPrimary },
  stepperBtns: { flexDirection: 'row', gap: 6 },
  stepBtn: {
    width: 26,
    height: 26,
    borderRadius: 6,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetBtn: {
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Theme.radii.sm,
  },
  presetText: { fontSize: 10, fontWeight: '700', color: Theme.colors.tealDark },
  linkText: { fontSize: 11, fontWeight: '700', color: Theme.colors.teal },
  checkboxRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 8,
  },
  checkboxText: { fontSize: 12, fontWeight: '600', color: Theme.colors.textPrimary },
  facFilterRow: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  facilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    gap: 10,
  },
  facBadge: { width: 28, height: 28, borderRadius: Theme.radii.sm, alignItems: 'center', justifyContent: 'center' },
  facName: { fontSize: 12, fontWeight: '700', color: Theme.colors.textPrimary },
  facAddr: { fontSize: 11, color: Theme.colors.textMuted },
  facDist: { fontSize: 11, fontWeight: '700', color: Theme.colors.teal },
  basemapRow: { flexDirection: 'row', gap: 6, marginTop: 8 },
  basemapChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: Theme.radii.sm,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    alignItems: 'center',
  },
  basemapChipActive: { backgroundColor: Theme.colors.obsidian, borderColor: Theme.colors.obsidian },
  basemapText: { fontSize: 11, fontWeight: '700', color: Theme.colors.textSecondary },
  layerSwitchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderLight,
  },
  layerSwitchLabel: { fontSize: 12, fontWeight: '600', color: Theme.colors.textPrimary },
});

export default MapScreen;
