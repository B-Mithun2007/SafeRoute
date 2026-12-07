/**
 * MapViewComponent
 * Universal cross-platform map renderer.
 * - On Web: Renders an interactive Leaflet map directly using the locally bundled
 *   `leaflet` npm package (no external CDN script blocking, no iframe reload delay).
 * - On Native (Android / iOS): Renders the interactive Leaflet map inside
 *   react-native-webview using locally bundled Leaflet assets (no unpkg CDN
 *   dependency) with incremental overlay updates (no WebView reloads) and full
 *   bidirectional JS <-> RN messaging.
 * Uses OpenStreetMap Standard tiles (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`)
 * with proper OpenStreetMap contributor attribution (no paid API key required).
 */
import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  ViewStyle,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import WebView, { WebViewMessageEvent } from 'react-native-webview';
import type * as LeafletNS from 'leaflet';
import leafletWeb from './leafletWeb';
import { LEAFLET_INLINE_CSS, LEAFLET_INLINE_JS } from './leafletInlineAssets';
import {
  buildNativeOverlayPayload,
  dispatchMapPayload,
  getRiskColor,
  getSegmentColor,
  hasValidCoords,
  MapViewportEvent,
} from './mapHelpers';
import Config from '../constants/config';
import Colors from '../constants/colors';
import Theme from '../constants/theme';
import { Coordinates, RouteOption } from '../types/route';
import { CoimbatoreZone, HeatmapSegment, IncidentReport } from '../types/incident';
import { SafetyFacility } from '../services/facilityService';

export type MapBasemapStyle = 'voyager' | 'light' | 'dark';

export interface MapLayerVisibility {
  incidents?: boolean;
  densityHeatmap?: boolean;
  heatmapCorridors?: boolean;
  facilities?: boolean;
  zones?: boolean;
  routes?: boolean;
}

export interface MapFocusRequest extends Coordinates {
  zoom?: number;
  pitch?: number;
  seq: number;
}

export type { MapViewportEvent };

interface MapViewComponentProps {
  initialRegion?: {
    latitude: number;
    longitude: number;
    latitudeDelta?: number;
    longitudeDelta?: number;
  };
  origin?: Coordinates | null;
  destination?: Coordinates | null;
  pickedCoordinate?: Coordinates | null;
  routes?: RouteOption[];
  selectedRouteId?: string;
  incidents?: IncidentReport[];
  selectedIncidentId?: string;
  heatmapSegments?: HeatmapSegment[];
  selectedSegmentId?: string;
  zones?: CoimbatoreZone[];
  selectedZoneId?: string;
  facilities?: SafetyFacility[];
  layers?: MapLayerVisibility;
  basemap?: MapBasemapStyle;
  focusCoordinate?: MapFocusRequest | null;
  allowCoordinatePick?: boolean;
  showCenterCrosshair?: boolean;
  onSelectCoordinate?: (coords: Coordinates) => void;
  onSelectRoute?: (routeId: string) => void;
  onSelectIncident?: (incident: IncidentReport) => void;
  onSelectSegment?: (segment: HeatmapSegment) => void;
  onSelectZone?: (zone: CoimbatoreZone) => void;
  onSelectFacility?: (facility: SafetyFacility) => void;
  onViewportChange?: (viewport: MapViewportEvent) => void;
  style?: ViewStyle;
  showZoomControls?: boolean;
  showRecenterControl?: boolean;
  showAttribution?: boolean;
  isLoading?: boolean;
  errorMsg?: string | null;
  onRetryLocation?: () => void;
}

type MapCommand =
  | { action: 'zoomIn' }
  | { action: 'zoomOut' }
  | { action: 'recenter'; lat: number; lng: number; zoom?: number };

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const TILE_LOAD_TIMEOUT_MS = 8000;

const SAFEROUTE_LEAFLET_CSS = `
  .user-marker-container {
    position: relative;
    width: 24px;
    height: 24px;
  }
  .user-marker-pulse {
    position: absolute;
    width: 32px;
    height: 32px;
    left: -4px;
    top: -4px;
    border-radius: 50%;
    background: rgba(121, 40, 202, 0.3);
    animation: saferoute-pulse 2s infinite ease-out;
  }
  .user-marker-core {
    position: absolute;
    width: 20px;
    height: 20px;
    left: 2px;
    top: 2px;
    border-radius: 50%;
    background: #7928CA;
    border: 3px solid #ffffff;
    box-shadow: 0 2px 6px rgba(0,0,0,0.35);
  }
  @keyframes saferoute-pulse {
    0% { transform: scale(0.6); opacity: 1; }
    100% { transform: scale(1.6); opacity: 0; }
  }
  .incident-pin {
    width: 26px;
    height: 26px;
    border-radius: 13px;
    color: #fff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    font-weight: bold;
    border: 2px solid #ffffff;
    box-shadow: 0 2px 6px rgba(0,0,0,0.3);
  }
  .incident-high { background: #EF4444; }
  .incident-medium { background: #F59E0B; }
  .incident-low { background: #3B82F6; }
  .dest-pin {
    width: 28px;
    height: 28px;
    border-radius: 14px;
    background: #DC2626;
    border: 3px solid #ffffff;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    box-shadow: 0 3px 8px rgba(0,0,0,0.4);
  }
  .facility-pin {
    width: 22px;
    height: 22px;
    border-radius: 11px;
    background: #0D9488;
    border: 2px solid #ffffff;
    color: #ffffff;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    font-weight: 800;
    box-shadow: 0 2px 5px rgba(0,0,0,0.3);
  }
  .leaflet-popup-content-wrapper {
    border-radius: 12px;
    padding: 4px;
    box-shadow: 0 4px 12px rgba(26, 11, 46, 0.15);
    border: 1px solid #E5E7EB;
  }
  .popup-title {
    font-weight: 700;
    color: #111827;
    font-size: 13px;
    margin-bottom: 2px;
  }
  .popup-desc {
    color: #4B5563;
    font-size: 11px;
    line-height: 1.3;
  }
`;

const ensureWebStylesInjected = () => {
  if (typeof document === 'undefined') return;
  const styleId = 'saferoute-leaflet-styles';
  if (!document.getElementById(styleId)) {
    const styleEl = document.createElement('style');
    styleEl.id = styleId;
    styleEl.textContent = SAFEROUTE_LEAFLET_CSS;
    document.head.appendChild(styleEl);
  }
};

export const MapViewComponent: React.FC<MapViewComponentProps> = ({
  initialRegion = Config.DEFAULT_REGION,
  origin,
  destination,
  pickedCoordinate,
  routes = [],
  selectedRouteId,
  incidents = [],
  selectedIncidentId: _selectedIncidentId,
  heatmapSegments = [],
  selectedSegmentId,
  zones = [],
  selectedZoneId,
  facilities = [],
  layers,
  basemap: _basemap,
  focusCoordinate,
  allowCoordinatePick = false,
  showCenterCrosshair = false,
  onSelectCoordinate,
  onSelectRoute,
  onSelectIncident,
  onSelectSegment,
  onSelectZone,
  onSelectFacility,
  onViewportChange,
  style,
  showZoomControls = true,
  showRecenterControl = true,
  showAttribution = true,
  isLoading = false,
  errorMsg,
  onRetryLocation,
}) => {
  const initialZoomRef = useRef<number>(13);
  const initialCenterRef = useRef<{ lat: number; lng: number }>({
    lat: hasValidCoords(origin) ? origin.latitude : initialRegion.latitude,
    lng: hasValidCoords(origin) ? origin.longitude : initialRegion.longitude,
  });

  const webMapContainerRef = useRef<HTMLDivElement | null>(null);
  const webMapRef = useRef<LeafletNS.Map | null>(null);
  const webOverlayLayerRef = useRef<LeafletNS.LayerGroup | null>(null);
  const hasCenteredOnOriginRef = useRef<boolean>(false);

  const webViewRef = useRef<WebView>(null);
  const isNativeMapReadyRef = useRef<boolean>(false);
  const [isMapInitializing, setIsMapInitializing] = useState<boolean>(true);
  const [tileErrorMsg, setTileErrorMsg] = useState<string | null>(null);
  const [webViewError, setWebViewError] = useState<string | null>(null);

  const incidentsRef = useRef(incidents);
  incidentsRef.current = incidents;
  const heatmapSegmentsRef = useRef(heatmapSegments);
  heatmapSegmentsRef.current = heatmapSegments;
  const zonesRef = useRef(zones);
  zonesRef.current = zones;
  const facilitiesRef = useRef(facilities);
  facilitiesRef.current = facilities;

  const onSelectIncidentRef = useRef(onSelectIncident);
  onSelectIncidentRef.current = onSelectIncident;
  const onSelectSegmentRef = useRef(onSelectSegment);
  onSelectSegmentRef.current = onSelectSegment;
  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;
  const onSelectZoneRef = useRef(onSelectZone);
  onSelectZoneRef.current = onSelectZone;
  const onSelectFacilityRef = useRef(onSelectFacility);
  onSelectFacilityRef.current = onSelectFacility;
  const onSelectCoordinateRef = useRef(onSelectCoordinate);
  onSelectCoordinateRef.current = onSelectCoordinate;
  const allowPickRef = useRef(allowCoordinatePick);
  allowPickRef.current = allowCoordinatePick;
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;

  const nativeOverlayPayload = useMemo(
    () =>
      buildNativeOverlayPayload({
        origin,
        destination,
        pickedCoordinate,
        incidents,
        heatmapSegments,
        selectedSegmentId,
        zones,
        selectedZoneId,
        facilities,
        routes,
        selectedRouteId,
        layers,
        allowCoordinatePick,
      }),
    [
      origin,
      destination,
      pickedCoordinate,
      incidents,
      heatmapSegments,
      selectedSegmentId,
      zones,
      selectedZoneId,
      facilities,
      routes,
      selectedRouteId,
      layers,
      allowCoordinatePick,
    ]
  );

  const nativeOverlayPayloadRef = useRef(nativeOverlayPayload);
  nativeOverlayPayloadRef.current = nativeOverlayPayload;

  const pushNativeOverlays = useCallback(() => {
    if (Platform.OS === 'web' || !webViewRef.current || !isNativeMapReadyRef.current) return;
    const serialized = JSON.stringify(nativeOverlayPayloadRef.current);
    webViewRef.current.injectJavaScript(
      `window.updateSafeRouteOverlays && window.updateSafeRouteOverlays(${serialized}); true;`
    );
  }, []);

  const handleMapPayload = useCallback(
    (data: unknown) => {
      dispatchMapPayload(data, {
        incidents: incidentsRef.current,
        heatmapSegments: heatmapSegmentsRef.current,
        zones: zonesRef.current,
        facilities: facilitiesRef.current,
        onMapReady: () => {
          isNativeMapReadyRef.current = true;
          setIsMapInitializing(false);
          pushNativeOverlays();
        },
        onTileLoad: () => setTileErrorMsg(null),
        onTileError: (message) => setTileErrorMsg(message),
        onMapError: (message) => {
          setIsMapInitializing(false);
          setWebViewError(message);
        },
        onSelectRoute: (id) => onSelectRouteRef.current?.(id),
        onSelectIncident: (inc) => onSelectIncidentRef.current?.(inc),
        onSelectSegment: (seg) => onSelectSegmentRef.current?.(seg),
        onSelectZone: (zone) => onSelectZoneRef.current?.(zone),
        onSelectFacility: (fac) => onSelectFacilityRef.current?.(fac),
        onSelectCoordinate: (coords) => onSelectCoordinateRef.current?.(coords),
        onViewportChange: (vp) => onViewportChangeRef.current?.(vp),
      });
    },
    [pushNativeOverlays]
  );

  const handleWebViewMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const parsed = JSON.parse(event.nativeEvent.data);
        handleMapPayload(parsed);
      } catch {
        // Ignore malformed non-JSON messages safely
      }
    },
    [handleMapPayload]
  );

  // =========================================================================
  // WEB: Initialize locally bundled Leaflet immediately (no CDN / iframe wait)
  // =========================================================================
  useEffect(() => {
    if (Platform.OS !== 'web' || !leafletWeb || !webMapContainerRef.current) return;

    const L = leafletWeb;
    ensureWebStylesInjected();

    const container = webMapContainerRef.current;
    const map = L.map(container, {
      zoomControl: false,
      attributionControl: false,
    }).setView(
      [initialCenterRef.current.lat, initialCenterRef.current.lng],
      initialZoomRef.current
    );

    webMapRef.current = map;
    setIsMapInitializing(false);

    let anyTileLoaded = false;
    let tileErrorCount = 0;

    const osmLayer = L.tileLayer(OSM_TILE_URL, {
      maxZoom: 19,
      attribution: OSM_ATTRIBUTION,
    });

    const tileTimeoutId = window.setTimeout(() => {
      if (!anyTileLoaded) {
        setTileErrorMsg(
          'OpenStreetMap tiles are taking longer than expected. Controls and route overlays remain active.'
        );
      }
    }, TILE_LOAD_TIMEOUT_MS);

    osmLayer.on('tileload', () => {
      anyTileLoaded = true;
      tileErrorCount = 0;
      window.clearTimeout(tileTimeoutId);
      setTileErrorMsg(null);
    });

    osmLayer.on('tileerror', () => {
      tileErrorCount += 1;
      if (!anyTileLoaded && tileErrorCount >= 3) {
        window.clearTimeout(tileTimeoutId);
        setTileErrorMsg(
          'Unable to load OpenStreetMap tiles. Route overlays and controls remain active.'
        );
      }
    });

    osmLayer.addTo(map);

    const overlayGroup = L.layerGroup().addTo(map);
    webOverlayLayerRef.current = overlayGroup;

    map.on('click', (e: LeafletNS.LeafletMouseEvent) => {
      if (allowPickRef.current && onSelectCoordinateRef.current) {
        onSelectCoordinateRef.current({
          latitude: Number(e.latlng.lat.toFixed(6)),
          longitude: Number(e.latlng.lng.toFixed(6)),
        });
      }
    });

    map.on('moveend', () => {
      if (!onViewportChangeRef.current) return;
      const b = map.getBounds();
      const c = map.getCenter();
      onViewportChangeRef.current({
        bounds: {
          south: b.getSouth(),
          west: b.getWest(),
          north: b.getNorth(),
          east: b.getEast(),
        },
        center: { latitude: c.lat, longitude: c.lng },
        zoom: map.getZoom(),
      });
    });

    const rafId = window.requestAnimationFrame(() => map.invalidateSize());
    const sizeTimerId = window.setTimeout(() => map.invalidateSize(), 120);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        map.invalidateSize();
      });
      resizeObserver.observe(container);
    }

    return () => {
      window.clearTimeout(tileTimeoutId);
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(sizeTimerId);
      if (resizeObserver) resizeObserver.disconnect();
      map.remove();
      webMapRef.current = null;
      webOverlayLayerRef.current = null;
    };
  }, []);

  // WEB + NATIVE: Handle programmatic focus requests
  useEffect(() => {
    if (!focusCoordinate || !hasValidCoords(focusCoordinate)) return;
    if (Platform.OS === 'web') {
      if (!webMapRef.current) return;
      webMapRef.current.flyTo(
        [focusCoordinate.latitude, focusCoordinate.longitude],
        focusCoordinate.zoom ?? 15,
        { animate: true, duration: 0.7 }
      );
      return;
    }

    if (webViewRef.current && isNativeMapReadyRef.current) {
      const cmd = JSON.stringify({
        action: 'recenter',
        lat: focusCoordinate.latitude,
        lng: focusCoordinate.longitude,
        zoom: focusCoordinate.zoom ?? 15,
      });
      webViewRef.current.injectJavaScript(
        `window.handleSafeRouteCommand && window.handleSafeRouteCommand(${cmd}); true;`
      );
    }
  }, [focusCoordinate]);

  // WEB: Update markers, zones, facilities, heatmap segments, and route polylines
  useEffect(() => {
    if (Platform.OS !== 'web' || !leafletWeb || !webMapRef.current || !webOverlayLayerRef.current) {
      return;
    }

    const L = leafletWeb;
    const map = webMapRef.current;
    const overlayGroup = webOverlayLayerRef.current;
    overlayGroup.clearLayers();

    if (layers?.zones !== false) {
      zones.forEach((z) => {
        if (!z.polygon || z.polygon.length < 3) return;
        const ring: [number, number][] = z.polygon.map((p) => [p.latitude, p.longitude]);
        const isSelected = z.id === selectedZoneId;
        const poly = L.polygon(ring, {
          color: isSelected ? '#0D9488' : '#64748B',
          weight: isSelected ? 2.5 : 1.2,
          fillColor: isSelected ? '#0D9488' : '#94A3B8',
          fillOpacity: isSelected ? 0.18 : 0.08,
        }).addTo(overlayGroup);
        poly.bindPopup(`<div class="popup-title">${z.name}</div><div class="popup-desc">${z.description}</div>`);
        poly.on('click', () => onSelectZoneRef.current?.(z));
      });
    }

    if (hasValidCoords(origin)) {
      if (!hasCenteredOnOriginRef.current) {
        hasCenteredOnOriginRef.current = true;
        map.setView([origin.latitude, origin.longitude], map.getZoom());
      }
      const userIcon = L.divIcon({
        className: 'custom-user-icon',
        html: '<div class="user-marker-container"><div class="user-marker-pulse"></div><div class="user-marker-core"></div></div>',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });
      L.marker([origin.latitude, origin.longitude], { icon: userIcon })
        .addTo(overlayGroup)
        .bindPopup(
          '<div class="popup-title">Current Location</div><div class="popup-desc">GPS position tracked securely</div>'
        );
    }

    if (hasValidCoords(pickedCoordinate)) {
      L.circleMarker([pickedCoordinate.latitude, pickedCoordinate.longitude], {
        radius: 8,
        color: '#0D9488',
        fillColor: '#14B8A6',
        fillOpacity: 0.9,
        weight: 2,
      })
        .addTo(overlayGroup)
        .bindPopup('<div class="popup-title">Selected Point</div>');
    }

    if (hasValidCoords(destination)) {
      const destIcon = L.divIcon({
        className: 'custom-dest-icon',
        html: '<div class="dest-pin">&#9873;</div>',
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([destination.latitude, destination.longitude], { icon: destIcon })
        .addTo(overlayGroup)
        .bindPopup('<div class="popup-title">Destination</div><div class="popup-desc">Selected Target Point</div>');
    }

    if (layers?.heatmapCorridors !== false) {
      heatmapSegments.forEach((seg) => {
        if (!seg.coordinates || seg.coordinates.length < 2) return;
        const latlngs: [number, number][] = seg.coordinates.map((c) => [c.latitude, c.longitude]);
        const color = getSegmentColor(seg.riskLevel);
        const isSelected = seg.id === selectedSegmentId;
        const weight = isSelected ? 8 : 5;
        const opacity = isSelected ? 0.95 : 0.75;

        const line = L.polyline(latlngs, {
          color,
          weight,
          opacity,
          lineCap: 'round',
          lineJoin: 'round',
          dashArray: seg.riskLevel === 'HIGH_RISK' ? '8, 8' : undefined,
        }).addTo(overlayGroup);

        const halo = L.polyline(latlngs, {
          color,
          weight: weight + 10,
          opacity: 0.22,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(overlayGroup);

        const lightingText =
          typeof seg.lightingRating === 'number'
            ? `${Math.round(seg.lightingRating * 100)}%`
            : 'Unavailable';
        const scoreText =
          typeof seg.safetyScore === 'number' ? `${seg.safetyScore}/100` : 'Unavailable';
        const popupContent =
          `<div class="popup-title" style="color:${color};">${seg.title}</div>` +
          `<div style="font-size:12px; font-weight:700; margin:2px 0;">Safety Score: ${scoreText} (${seg.riskLevel.replace('_', ' ')})</div>` +
          `<div class="popup-desc">${seg.description}</div>` +
          `<div style="font-size:10px; color:#6B7280; margin-top:4px;">Lighting: ${lightingText} &bull; Incidents: ${seg.recentIncidentsCount}</div>`;

        line.bindPopup(popupContent);
        line.on('click', () => onSelectSegmentRef.current?.(seg));
        halo.on('click', () => onSelectSegmentRef.current?.(seg));
      });
    }

    if (layers?.facilities !== false) {
      facilities.forEach((fac) => {
        if (typeof fac.latitude !== 'number' || typeof fac.longitude !== 'number') return;
        const icon = L.divIcon({
          className: 'custom-facility-icon',
          html: '<div class="facility-pin">+</div>',
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });
        const m = L.marker([fac.latitude, fac.longitude], { icon }).addTo(overlayGroup);
        m.bindPopup(`<div class="popup-title">${fac.name}</div><div class="popup-desc">${fac.type}</div>`);
        m.on('click', () => onSelectFacilityRef.current?.(fac));
      });
    }

    if (layers?.incidents !== false) {
      incidents.forEach((inc) => {
        if (typeof inc.latitude !== 'number' || typeof inc.longitude !== 'number') return;
        const severityClass =
          inc.severity === 'high'
            ? 'incident-high'
            : inc.severity === 'medium'
            ? 'incident-medium'
            : 'incident-low';
        const pinIcon = L.divIcon({
          className: 'custom-incident-icon',
          html: `<div class="incident-pin ${severityClass}">!</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        });
        const marker = L.marker([inc.latitude, inc.longitude], { icon: pinIcon }).addTo(overlayGroup);
        const timeString = inc.reportedAt
          ? new Date(inc.reportedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          : 'Recent';
        const popupHtml =
          '<div class="popup-title" style="display:flex; justify-content:space-between; align-items:center;">' +
          `<span>${inc.categoryLabel || inc.category || 'Hazard Alert'}</span>` +
          `<span style="font-size:9px; font-weight:normal; background:#F3F4F6; padding:2px 5px; border-radius:4px; text-transform:uppercase;">${inc.severity || 'alert'}</span>` +
          '</div>' +
          `<div class="popup-desc" style="margin: 4px 0 6px 0;">${inc.description}</div>` +
          (inc.locationName
            ? `<div style="font-size:10px; color:#4B5563;"><strong>Loc:</strong> ${inc.locationName}</div>`
            : '') +
          `<div style="font-size:9px; color:#9CA3AF; margin-top:3px;">Reported: ${timeString}</div>`;

        marker.bindPopup(popupHtml);
        marker.on('click', () => onSelectIncidentRef.current?.(inc));
      });
    }

    const activeRouteId = selectedRouteId || routes[0]?.id;
    const boundsPoints: [number, number][] = [];
    if (hasValidCoords(origin)) boundsPoints.push([origin.latitude, origin.longitude]);
    if (hasValidCoords(destination)) boundsPoints.push([destination.latitude, destination.longitude]);

    if (layers?.routes !== false) {
      const orderedRoutes = [...routes].sort((a, b) =>
        a.id === activeRouteId ? 1 : b.id === activeRouteId ? -1 : 0
      );

      orderedRoutes.forEach((r) => {
        if (!r.coordinates || r.coordinates.length < 2) return;
        const latlngs: [number, number][] = r.coordinates.map((c) => [c.latitude, c.longitude]);
        latlngs.forEach((pt) => boundsPoints.push(pt));
        const isSelected = r.id === activeRouteId;
        const poly = L.polyline(latlngs, {
          color: getRiskColor(r.riskLevel),
          weight: isSelected ? 6 : 4,
          opacity: isSelected ? 0.95 : 0.55,
          dashArray: isSelected ? undefined : '6, 6',
          lineJoin: 'round',
        }).addTo(overlayGroup);

        poly.on('click', () => onSelectRouteRef.current?.(r.id));
      });
    }

    if (routes.length > 0 && boundsPoints.length >= 2) {
      map.fitBounds(L.latLngBounds(boundsPoints), { padding: [48, 48], maxZoom: 16 });
    } else if (hasValidCoords(destination) && !hasValidCoords(origin)) {
      map.setView([destination.latitude, destination.longitude], Math.max(map.getZoom(), 14));
    }

    map.invalidateSize();
  }, [
    origin,
    destination,
    pickedCoordinate,
    incidents,
    heatmapSegments,
    selectedSegmentId,
    zones,
    selectedZoneId,
    facilities,
    routes,
    selectedRouteId,
    layers,
  ]);

  // =========================================================================
  // NATIVE (Android / iOS): Static offline Leaflet HTML + incremental JS sync
  // =========================================================================
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const timer = setTimeout(() => {
      setIsMapInitializing(false);
    }, TILE_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  // Push overlay updates incrementally to Native WebView without reloading HTML
  useEffect(() => {
    if (Platform.OS === 'web') return;
    pushNativeOverlays();
  }, [nativeOverlayPayload, pushNativeOverlays]);

  const leafletHtml = useMemo(() => {
    if (Platform.OS === 'web') return '';

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    ${LEAFLET_INLINE_CSS}
    html, body, #map {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      background: #f0f3f8;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    ${SAFEROUTE_LEAFLET_CSS}
  </style>
</head>
<body>
  <div id="map"></div>
  <script>${LEAFLET_INLINE_JS}</script>
  <script>
    function notifySafeRoute(message) {
      try {
        if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
          window.ReactNativeWebView.postMessage(JSON.stringify(message));
        } else if (window.parent && window.parent !== window) {
          window.parent.postMessage(message, '*');
        }
      } catch (e) {}
    }

    if (typeof L === 'undefined') {
      notifySafeRoute({
        type: 'SAFEROUTE_MAP_ERROR',
        message: 'Bundled Leaflet library failed to initialize.'
      });
    } else {
      var map = L.map('map', {
        zoomControl: false,
        attributionControl: false
      }).setView([${initialCenterRef.current.lat}, ${initialCenterRef.current.lng}], ${initialZoomRef.current});

      var overlayGroup = L.layerGroup().addTo(map);
      var hasCenteredOnOrigin = false;
      var allowPick = false;

      setTimeout(function() { map.invalidateSize(); }, 100);
      window.addEventListener('resize', function() { map.invalidateSize(); });

      var osmLayer = L.tileLayer('${OSM_TILE_URL}', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors'
      }).addTo(map);

      var anyTileLoaded = false;
      var tileErrorCount = 0;
      var tileTimeout = setTimeout(function() {
        if (!anyTileLoaded) {
          notifySafeRoute({
            type: 'SAFEROUTE_TILE_ERROR',
            message: 'OpenStreetMap tiles are taking longer than expected. Controls and route overlays remain active.'
          });
        }
      }, ${TILE_LOAD_TIMEOUT_MS});

      osmLayer.on('tileload', function() {
        anyTileLoaded = true;
        tileErrorCount = 0;
        clearTimeout(tileTimeout);
        notifySafeRoute({ type: 'SAFEROUTE_TILE_LOAD' });
      });

      osmLayer.on('tileerror', function() {
        tileErrorCount += 1;
        if (!anyTileLoaded && tileErrorCount >= 3) {
          clearTimeout(tileTimeout);
          notifySafeRoute({
            type: 'SAFEROUTE_TILE_ERROR',
            message: 'Unable to load OpenStreetMap tiles. Route overlays and controls remain active.'
          });
        }
      });

      map.on('click', function(e) {
        if (!allowPick || !e || !e.latlng) return;
        notifySafeRoute({
          type: 'SAFEROUTE_MAP_CLICK',
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6))
        });
      });

      map.on('moveend', function() {
        var b = map.getBounds();
        var c = map.getCenter();
        notifySafeRoute({
          type: 'SAFEROUTE_VIEWPORT_CHANGE',
          bounds: {
            south: b.getSouth(),
            west: b.getWest(),
            north: b.getNorth(),
            east: b.getEast()
          },
          center: { latitude: c.lat, longitude: c.lng },
          zoom: map.getZoom()
        });
      });

      window.updateSafeRouteOverlays = function(payload) {
        if (!payload || typeof payload !== 'object') return;
        allowPick = Boolean(payload.allowCoordinatePick);
        var layersCfg = payload.layers || {};
        overlayGroup.clearLayers();

        // 1. Zone overlays
        if (layersCfg.zones !== false && Array.isArray(payload.zones)) {
          payload.zones.forEach(function(z) {
            if (!z.polygon || z.polygon.length < 3) return;
            var ring = z.polygon.map(function(p) { return [p.latitude, p.longitude]; });
            var poly = L.polygon(ring, {
              color: z.isSelected ? '#0D9488' : '#64748B',
              weight: z.isSelected ? 2.5 : 1.2,
              fillColor: z.isSelected ? '#0D9488' : '#94A3B8',
              fillOpacity: z.isSelected ? 0.18 : 0.08
            }).addTo(overlayGroup);
            poly.bindPopup('<div class="popup-title">' + z.name + '</div><div class="popup-desc">' + (z.description || '') + '</div>');
            poly.on('click', function() {
              notifySafeRoute({ type: 'SAFEROUTE_ZONE_CLICK', id: z.id });
            });
          });
        }

        // 2. Origin GPS marker
        var originData = payload.origin;
        if (originData && typeof originData.latitude === 'number' && typeof originData.longitude === 'number') {
          if (!hasCenteredOnOrigin) {
            hasCenteredOnOrigin = true;
            map.setView([originData.latitude, originData.longitude], map.getZoom());
          }
          var userIcon = L.divIcon({
            className: 'custom-user-icon',
            html: '<div class="user-marker-container"><div class="user-marker-pulse"></div><div class="user-marker-core"></div></div>',
            iconSize: [24, 24],
            iconAnchor: [12, 12]
          });
          L.marker([originData.latitude, originData.longitude], { icon: userIcon })
            .addTo(overlayGroup)
            .bindPopup('<div class="popup-title">Current Location</div><div class="popup-desc">GPS position tracked securely</div>');
        }

        // 3. Picked coordinate marker
        var pickedData = payload.pickedCoordinate;
        if (pickedData && typeof pickedData.latitude === 'number' && typeof pickedData.longitude === 'number') {
          L.circleMarker([pickedData.latitude, pickedData.longitude], {
            radius: 8,
            color: '#0D9488',
            fillColor: '#14B8A6',
            fillOpacity: 0.9,
            weight: 2
          }).addTo(overlayGroup).bindPopup('<div class="popup-title">Selected Point</div>');
        }

        // 4. Destination marker
        var destData = payload.destination;
        if (destData && typeof destData.latitude === 'number' && typeof destData.longitude === 'number') {
          var destIcon = L.divIcon({
            className: 'custom-dest-icon',
            html: '<div class="dest-pin">&#9873;</div>',
            iconSize: [28, 28],
            iconAnchor: [14, 14]
          });
          L.marker([destData.latitude, destData.longitude], { icon: destIcon })
            .addTo(overlayGroup)
            .bindPopup('<div class="popup-title">Destination</div><div class="popup-desc">Selected Target Point</div>');
        }

        // 5. Heatmap corridors
        if (layersCfg.heatmapCorridors !== false && Array.isArray(payload.heatmapSegments)) {
          payload.heatmapSegments.forEach(function(seg) {
            if (!seg.coordinates || seg.coordinates.length < 2) return;
            var latlngs = seg.coordinates.map(function(c) { return [c.latitude, c.longitude]; });
            var color = seg.riskLevel === 'LOW_RISK' ? '#10B981' : seg.riskLevel === 'MODERATE_RISK' ? '#F59E0B' : seg.riskLevel === 'UNKNOWN' ? '#64748B' : '#EF4444';
            var weight = seg.isSelected ? 8 : 5;
            var opacity = seg.isSelected ? 0.95 : 0.75;

            var line = L.polyline(latlngs, {
              color: color,
              weight: weight,
              opacity: opacity,
              lineCap: 'round',
              lineJoin: 'round',
              dashArray: seg.riskLevel === 'HIGH_RISK' ? '8, 8' : undefined
            }).addTo(overlayGroup);

            var halo = L.polyline(latlngs, {
              color: color,
              weight: weight + 10,
              opacity: 0.22,
              lineCap: 'round',
              lineJoin: 'round'
            }).addTo(overlayGroup);

            var lightingText = (typeof seg.lightingRating === 'number') ? (Math.round(seg.lightingRating * 100) + '%') : 'Unavailable';
            var scoreText = (typeof seg.safetyScore === 'number') ? (seg.safetyScore + '/100') : 'Unavailable';
            var popupContent = '<div class="popup-title" style="color:' + color + ';">' + seg.title + '</div>' +
              '<div style="font-size:12px; font-weight:700; margin:2px 0;">Safety Score: ' + scoreText + ' (' + seg.riskLevel.replace('_', ' ') + ')</div>' +
              '<div class="popup-desc">' + seg.description + '</div>' +
              '<div style="font-size:10px; color:#6B7280; margin-top:4px;">Lighting: ' + lightingText + ' &bull; Incidents: ' + seg.recentIncidentsCount + '</div>';

            line.bindPopup(popupContent);
            line.on('click', function() { notifySafeRoute({ type: 'SAFEROUTE_SEGMENT_CLICK', id: seg.id }); });
            halo.on('click', function() { notifySafeRoute({ type: 'SAFEROUTE_SEGMENT_CLICK', id: seg.id }); });
          });
        }

        // 6. Facility markers
        if (layersCfg.facilities !== false && Array.isArray(payload.facilities)) {
          payload.facilities.forEach(function(fac) {
            if (typeof fac.latitude !== 'number' || typeof fac.longitude !== 'number') return;
            var facIcon = L.divIcon({
              className: 'custom-facility-icon',
              html: '<div class="facility-pin">+</div>',
              iconSize: [22, 22],
              iconAnchor: [11, 11]
            });
            var fm = L.marker([fac.latitude, fac.longitude], { icon: facIcon }).addTo(overlayGroup);
            fm.bindPopup('<div class="popup-title">' + fac.name + '</div><div class="popup-desc">' + (fac.type || '') + '</div>');
            fm.on('click', function() {
              notifySafeRoute({ type: 'SAFEROUTE_FACILITY_CLICK', id: fac.id });
            });
          });
        }

        // 7. Incident markers
        if (layersCfg.incidents !== false && Array.isArray(payload.incidents)) {
          payload.incidents.forEach(function(inc) {
            if (typeof inc.latitude !== 'number' || typeof inc.longitude !== 'number') return;
            var severityClass = inc.severity === 'high' ? 'incident-high' : inc.severity === 'medium' ? 'incident-medium' : 'incident-low';
            var pinIcon = L.divIcon({
              className: 'custom-incident-icon',
              html: '<div class="incident-pin ' + severityClass + '">!</div>',
              iconSize: [26, 26],
              iconAnchor: [13, 13]
            });
            var marker = L.marker([inc.latitude, inc.longitude], { icon: pinIcon }).addTo(overlayGroup);
            var timeString = inc.reportedAt ? new Date(inc.reportedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Recent';
            var popupHtml = '<div class="popup-title" style="display:flex; justify-content:space-between; align-items:center;">' +
              '<span>' + (inc.categoryLabel || inc.category || 'Hazard Alert') + '</span>' +
              '<span style="font-size:9px; font-weight:normal; background:#F3F4F6; padding:2px 5px; border-radius:4px; text-transform:uppercase;">' + (inc.severity || 'alert') + '</span>' +
              '</div>' +
              '<div class="popup-desc" style="margin: 4px 0 6px 0;">' + inc.description + '</div>' +
              (inc.locationName ? '<div style="font-size:10px; color:#4B5563;"><strong>Loc:</strong> ' + inc.locationName + '</div>' : '') +
              '<div style="font-size:9px; color:#9CA3AF; margin-top:3px;">Reported: ' + timeString + '</div>';
            marker.bindPopup(popupHtml);
            marker.on('click', function() { notifySafeRoute({ type: 'SAFEROUTE_INCIDENT_CLICK', id: inc.id }); });
          });
        }

        // 8. Route polylines & fitBounds
        var boundsPoints = [];
        if (originData && typeof originData.latitude === 'number' && typeof originData.longitude === 'number') {
          boundsPoints.push([originData.latitude, originData.longitude]);
        }
        if (destData && typeof destData.latitude === 'number' && typeof destData.longitude === 'number') {
          boundsPoints.push([destData.latitude, destData.longitude]);
        }

        var routesData = Array.isArray(payload.routes) ? payload.routes : [];
        if (layersCfg.routes !== false && routesData.length > 0) {
          var orderedRoutes = routesData.slice().sort(function(a, b) {
            return a.isSelected ? 1 : b.isSelected ? -1 : 0;
          });
          orderedRoutes.forEach(function(r) {
            if (!r.coordinates || r.coordinates.length < 2) return;
            var latlngs = r.coordinates.map(function(c) { return [c.latitude, c.longitude]; });
            latlngs.forEach(function(pt) { boundsPoints.push(pt); });
            var color = r.riskLevel === 'LOW_RISK'
              ? '#10B981'
              : r.riskLevel === 'MODERATE_RISK'
              ? '#F59E0B'
              : r.riskLevel === 'UNKNOWN'
              ? '#6366F1'
              : '#EF4444';
            var poly = L.polyline(latlngs, {
              color: color,
              weight: r.isSelected ? 6 : 4,
              opacity: r.isSelected ? 0.95 : 0.55,
              dashArray: r.isSelected ? undefined : '6, 6',
              lineJoin: 'round'
            }).addTo(overlayGroup);
            poly.on('click', function() {
              notifySafeRoute({ type: 'SAFEROUTE_ROUTE_CLICK', id: r.id });
            });
          });
        }

        if (routesData.length > 0 && boundsPoints.length >= 2) {
          map.fitBounds(L.latLngBounds(boundsPoints), { padding: [48, 48], maxZoom: 16 });
        } else if (destData && !originData) {
          map.setView([destData.latitude, destData.longitude], Math.max(map.getZoom(), 14));
        }

        map.invalidateSize();
      };

      window.handleSafeRouteCommand = function(data) {
        if (!data || typeof data !== 'object') return;
        if (data.action === 'zoomIn') {
          map.zoomIn();
        } else if (data.action === 'zoomOut') {
          map.zoomOut();
        } else if (data.action === 'recenter' && typeof data.lat === 'number' && typeof data.lng === 'number') {
          map.flyTo([data.lat, data.lng], data.zoom || 15, { animate: true, duration: 0.9 });
        }
      };

      notifySafeRoute({ type: 'SAFEROUTE_MAP_READY' });
    }
  </script>
</body>
</html>`;
  }, []);

  const sendMapCommand = useCallback((command: MapCommand) => {
    if (Platform.OS === 'web') {
      const map = webMapRef.current;
      if (!map) return;
      if (command.action === 'zoomIn') {
        map.zoomIn();
      } else if (command.action === 'zoomOut') {
        map.zoomOut();
      } else if (command.action === 'recenter') {
        map.flyTo([command.lat, command.lng], command.zoom || 15, { animate: true, duration: 0.9 });
      }
      return;
    }

    if (webViewRef.current) {
      const serialized = JSON.stringify(command);
      webViewRef.current.injectJavaScript(
        `window.handleSafeRouteCommand && window.handleSafeRouteCommand(${serialized}); true;`
      );
    }
  }, []);

  const handleZoomIn = () => sendMapCommand({ action: 'zoomIn' });
  const handleZoomOut = () => sendMapCommand({ action: 'zoomOut' });

  const handleRecenter = () => {
    if (hasValidCoords(origin)) {
      sendMapCommand({ action: 'recenter', lat: origin.latitude, lng: origin.longitude });
    } else if (onRetryLocation) {
      onRetryLocation();
    }
  };

  const activeErrorMsg = errorMsg || webViewError || tileErrorMsg;
  const showLoadingPill = isLoading || isMapInitializing;

  return (
    <View style={[styles.container, style]}>
      {Platform.OS === 'web' ? (
        <div
          ref={webMapContainerRef}
          aria-label="SafeRoute Interactive Map"
          style={{
            width: '100%',
            height: '100%',
            minHeight: 240,
            backgroundColor: '#f0f3f8',
          }}
        />
      ) : (
        <WebView
          ref={webViewRef}
          source={{ html: leafletHtml }}
          style={styles.webView}
          javaScriptEnabled
          domStorageEnabled
          originWhitelist={['https://*', 'http://*', 'about:blank']}
          onMessage={handleWebViewMessage}
          onLoadEnd={pushNativeOverlays}
          onShouldStartLoadWithRequest={(request) =>
            request.url === 'about:blank' || request.url.startsWith('data:')
          }
          onError={() => {
            setIsMapInitializing(false);
            setWebViewError('Unable to load interactive map view.');
          }}
          onHttpError={() => {
            setIsMapInitializing(false);
            setWebViewError('Map resource request failed.');
          }}
        />
      )}

      {showCenterCrosshair && (
        <View style={styles.crosshairOverlay} pointerEvents="none">
          <Ionicons name="add" size={24} color={Theme.colors.teal} />
        </View>
      )}

      {showLoadingPill && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="small" color={Colors.primary} />
          <Text style={styles.loadingText}>
            {isLoading ? 'Acquiring GPS position...' : 'Initializing map...'}
          </Text>
        </View>
      )}

      {activeErrorMsg && (
        <View style={styles.errorBanner}>
          <Ionicons name="warning" size={16} color={Theme.colors.crimson} style={{ marginRight: 6 }} />
          <Text style={styles.errorBannerText} numberOfLines={2}>
            {activeErrorMsg}
          </Text>
          {errorMsg && onRetryLocation && (
            <TouchableOpacity onPress={onRetryLocation} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {showZoomControls && (
        <View style={styles.zoomControls}>
          <TouchableOpacity
            style={styles.zoomButton}
            onPress={handleZoomIn}
            activeOpacity={0.7}
            accessibilityLabel="Zoom In"
          >
            <Ionicons name="add" size={20} color={Colors.gray800} />
          </TouchableOpacity>
          <View style={styles.zoomDivider} />
          <TouchableOpacity
            style={styles.zoomButton}
            onPress={handleZoomOut}
            activeOpacity={0.7}
            accessibilityLabel="Zoom Out"
          >
            <Ionicons name="remove" size={20} color={Colors.gray800} />
          </TouchableOpacity>
        </View>
      )}

      {showRecenterControl && (
        <TouchableOpacity
          style={[
            styles.recenterButton,
            !hasValidCoords(origin) && {
              borderColor: Colors.safetyRedBorder,
              backgroundColor: Colors.safetyRedBg,
            },
          ]}
          onPress={handleRecenter}
          activeOpacity={0.7}
          accessibilityLabel="Recenter on current location"
        >
          <Ionicons
            name="locate"
            size={20}
            color={hasValidCoords(origin) ? Colors.primary : Colors.safetyRed}
          />
        </TouchableOpacity>
      )}

      {showAttribution && (
        <View style={styles.mapAttribution}>
          <Ionicons name="shield-checkmark" size={12} color={Colors.primary} style={{ marginRight: 4 }} />
          <Text style={styles.attributionText}>© OpenStreetMap contributors • SafeRoute</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 360,
    width: '100%',
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#E8ECF2',
    position: 'relative',
    borderWidth: 1.5,
    borderColor: Colors.gray200,
  },
  webView: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: 'transparent',
  },
  crosshairOverlay: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -12,
    marginTop: -12,
    zIndex: 12,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    ...Theme.shadows.soft,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    zIndex: 10,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.primary,
    marginLeft: 8,
  },
  errorBanner: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.safetyRedBg,
    borderColor: Colors.safetyRedBorder,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    ...Theme.shadows.soft,
    zIndex: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: Colors.safetyRed,
    fontWeight: '600',
  },
  retryBtn: {
    marginLeft: 8,
    backgroundColor: Colors.safetyRed,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  retryBtnText: {
    color: Colors.white,
    fontSize: 11,
    fontWeight: '700',
  },
  zoomControls: {
    position: 'absolute',
    right: 14,
    bottom: 40,
    backgroundColor: Colors.white,
    borderRadius: 14,
    ...Theme.shadows.card,
    borderWidth: 1,
    borderColor: Colors.gray200,
    zIndex: 10,
  },
  zoomButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    height: 1,
    backgroundColor: Theme.colors.borderLight,
  },
  recenterButton: {
    position: 'absolute',
    right: 14,
    top: 14,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...Theme.shadows.card,
    borderWidth: 1.5,
    borderColor: Colors.gray200,
    zIndex: 10,
  },
  mapAttribution: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Theme.radii.sm,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    zIndex: 5,
  },
  attributionText: {
    fontSize: 9,
    color: Colors.gray600,
    fontWeight: '600',
  },
});

export default MapViewComponent;
