/**
 * MapViewComponent
 * Unified MapLibre GL JS (Web) & Native Cross-Platform Geospatial Engine.
 * Integrates Abhaya Grid's WebGL capabilities natively into SafeRoute:
 *  - Smooth WebGL Heatmap Density layer reflecting filtered active records
 *  - Clustered GeoJSON Incident Markers (`cluster: true`) with expansion-zoom & popups
 *  - Coimbatore Neighbourhood Reference Zone polygons (`fill` + `line` layers)
 *  - Interactive Police, 24/7 Pharmacy, & Hospital Safe-Haven Markers
 *  - Evaluated Route Corridors & Corridor Safety Overlays
 *  - Debounced `moveend` viewport bounds reporting & `ResizeObserver` dimension sync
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
import Theme from '../constants/theme';
import Config from '../constants/config';
import { Coordinates, RouteOption } from '../types/route';
import { CoimbatoreZone, HeatmapSegment, IncidentReport } from '../types/incident';
import { MapBounds, SafetyFacility } from '../services/facilityService';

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

export interface MapViewportEvent {
  bounds: MapBounds;
  center: Coordinates;
  zoom: number;
}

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

export const MapViewComponent: React.FC<MapViewComponentProps> = ({
  initialRegion = Config.DEFAULT_REGION,
  origin,
  destination,
  pickedCoordinate = null,
  routes = [],
  selectedRouteId,
  incidents = [],
  selectedIncidentId,
  heatmapSegments = [],
  selectedSegmentId,
  zones = [],
  selectedZoneId,
  facilities = [],
  layers = {
    incidents: true,
    densityHeatmap: true,
    heatmapCorridors: true,
    facilities: true,
    zones: true,
    routes: true,
  },
  basemap = 'voyager',
  focusCoordinate = null,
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
  const iframeRef = useRef<any>(null);
  const [isMapReady, setIsMapReady] = useState(false);
  const [is3DTilted, setIs3DTilted] = useState(false);

  const initialCenterRef = useRef({
    lat: origin?.latitude || initialRegion.latitude || Config.DEFAULT_REGION.latitude,
    lng: origin?.longitude || initialRegion.longitude || Config.DEFAULT_REGION.longitude,
  });

  const centerLat = origin?.latitude || initialRegion.latitude || Config.DEFAULT_REGION.latitude;
  const centerLng = origin?.longitude || initialRegion.longitude || Config.DEFAULT_REGION.longitude;

  const buildPayload = useCallback(() => {
    return {
      origin: origin || null,
      destination: destination || null,
      pickedCoordinate: pickedCoordinate || null,
      basemap,
      allowCoordinatePick,
      layers: {
        incidents: layers.incidents !== false,
        densityHeatmap: layers.densityHeatmap !== false,
        heatmapCorridors: layers.heatmapCorridors !== false,
        facilities: layers.facilities !== false,
        zones: layers.zones !== false,
        routes: layers.routes !== false,
      },
      incidents: incidents.map((inc) => ({
        id: inc.id,
        latitude: inc.latitude,
        longitude: inc.longitude,
        category: inc.category,
        categoryLabel: inc.categoryLabel || inc.category,
        severity: inc.severity,
        description: inc.description,
        locationName: inc.locationName || 'Coimbatore Area',
        reportedAt: inc.reportedAt,
        provenance: inc.provenance || 'community_session',
        sourceLabel: inc.sourceLabel || 'Community Report',
        verificationStatus: inc.verificationStatus || 'unverified',
        locationAccuracy: inc.locationAccuracy || 'exact_pin',
        isSelected: inc.id === selectedIncidentId,
      })),
      heatmapSegments: heatmapSegments.map((seg) => ({
        id: seg.id,
        title: seg.title,
        riskLevel: seg.riskLevel,
        safetyScore: seg.safetyScore,
        description: seg.description,
        lightingRating: seg.lightingRating,
        crowdDensity: seg.crowdDensity,
        recentIncidentsCount: seg.recentIncidentsCount,
        coordinates: seg.coordinates || [],
        isSelected: seg.id === selectedSegmentId,
      })),
      zones: zones.map((z) => ({
        id: z.id,
        name: z.name,
        pinCode: z.pinCode,
        polygon: z.polygon,
        center: z.center,
        estimatedLightingLevel: z.estimatedLightingLevel,
        isSelected: z.id === selectedZoneId,
      })),
      routes: routes.map((r) => ({
        id: r.id,
        name: r.name,
        safetyScore: r.safetyScore,
        riskLevel: r.riskLevel,
        coordinates: r.coordinates || [],
        isSelected: r.id === (selectedRouteId || routes[0]?.id),
      })),
      facilities: facilities.map((f) => ({
        id: f.id,
        name: f.name,
        type: f.type,
        address: f.address,
        latitude: f.latitude,
        longitude: f.longitude,
        distanceMeters: f.distanceMeters,
        open24Hours: f.open24Hours,
        isDemoData: f.isDemoData,
        sourceLabel: f.sourceLabel,
      })),
    };
  }, [
    origin,
    destination,
    pickedCoordinate,
    basemap,
    allowCoordinatePick,
    layers,
    incidents,
    selectedIncidentId,
    heatmapSegments,
    selectedSegmentId,
    zones,
    selectedZoneId,
    routes,
    selectedRouteId,
    facilities,
  ]);

  const syncDataToIframe = useCallback(() => {
    if (Platform.OS !== 'web' || !iframeRef.current?.contentWindow) return;
    iframeRef.current.contentWindow.postMessage(
      { type: 'SAFEROUTE_SYNC_DATA', payload: buildPayload() },
      '*'
    );
  }, [buildPayload]);

  useEffect(() => {
    if (isMapReady) {
      syncDataToIframe();
    }
  }, [isMapReady, syncDataToIframe]);

  useEffect(() => {
    if (!isMapReady || !focusCoordinate || Platform.OS !== 'web') return;
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        {
          action: 'flyTo',
          lat: focusCoordinate.latitude,
          lng: focusCoordinate.longitude,
          zoom: focusCoordinate.zoom || 14.5,
          pitch: focusCoordinate.pitch ?? (is3DTilted ? 40 : 0),
        },
        '*'
      );
    }
  }, [isMapReady, focusCoordinate, is3DTilted]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const handleWindowMessage = (event: MessageEvent) => {
      try {
        const data = event.data;
        if (!data || typeof data !== 'object') return;

        if (data.type === 'SAFEROUTE_MAP_READY') {
          setIsMapReady(true);
          syncDataToIframe();
        } else if (data.type === 'SAFEROUTE_INCIDENT_CLICK') {
          const matched = incidents.find((inc) => inc.id === data.id);
          if (matched && onSelectIncident) onSelectIncident(matched);
        } else if (data.type === 'SAFEROUTE_SEGMENT_CLICK') {
          const matched = heatmapSegments.find((seg) => seg.id === data.id);
          if (matched && onSelectSegment) onSelectSegment(matched);
        } else if (data.type === 'SAFEROUTE_ZONE_CLICK') {
          const matched = zones.find((z) => z.id === data.id);
          if (matched && onSelectZone) onSelectZone(matched);
        } else if (data.type === 'SAFEROUTE_FACILITY_CLICK') {
          const matched = facilities.find((fac) => fac.id === data.id);
          if (matched && onSelectFacility) onSelectFacility(matched);
        } else if (data.type === 'SAFEROUTE_ROUTE_CLICK' && onSelectRoute) {
          onSelectRoute(data.id);
        } else if (data.type === 'SAFEROUTE_MAP_CLICK' && onSelectCoordinate) {
          onSelectCoordinate({ latitude: data.lat, longitude: data.lng });
        } else if (data.type === 'SAFEROUTE_VIEWPORT_CHANGE' && onViewportChange) {
          onViewportChange({
            bounds: data.bounds,
            center: data.center,
            zoom: data.zoom,
          });
        }
      } catch {
        // Ignore unrelated window messages
      }
    };

    window.addEventListener('message', handleWindowMessage);
    return () => window.removeEventListener('message', handleWindowMessage);
  }, [
    incidents,
    heatmapSegments,
    zones,
    facilities,
    onSelectIncident,
    onSelectSegment,
    onSelectZone,
    onSelectFacility,
    onSelectRoute,
    onSelectCoordinate,
    onViewportChange,
    syncDataToIframe,
  ]);

  const maplibreHtml = useMemo(() => {
    const startLat = initialCenterRef.current.lat;
    const startLng = initialCenterRef.current.lng;

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, user-scalable=no" />
  <link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet" />
  <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
  <style>
    html, body, #map {
      width: 100%;
      height: 100%;
      margin: 0;
      padding: 0;
      background: #E8EEF5;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      overflow: hidden;
    }
    .user-marker-container {
      position: relative;
      width: 24px;
      height: 24px;
      cursor: pointer;
    }
    .user-marker-pulse {
      position: absolute;
      width: 34px;
      height: 34px;
      left: -5px;
      top: -5px;
      border-radius: 50%;
      background: rgba(13, 148, 136, 0.3);
      animation: pulse 2s infinite ease-out;
    }
    .user-marker-core {
      position: absolute;
      width: 16px;
      height: 16px;
      left: 4px;
      top: 4px;
      border-radius: 50%;
      background: #0D9488;
      border: 3px solid #ffffff;
      box-shadow: 0 2px 8px rgba(8, 12, 21, 0.35);
    }
    @keyframes pulse {
      0% { transform: scale(0.65); opacity: 1; }
      100% { transform: scale(1.8); opacity: 0; }
    }
    .facility-pin {
      width: 26px;
      height: 26px;
      border-radius: 7px;
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 800;
      border: 2px solid #ffffff;
      box-shadow: 0 2px 8px rgba(8, 12, 21, 0.35);
      cursor: pointer;
    }
    .facility-police { background: #0284C7; }
    .facility-pharmacy { background: #0D9488; }
    .facility-hospital { background: #059669; }
    .facility-transit { background: #1E293B; }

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
      font-size: 13px;
      font-weight: 800;
      box-shadow: 0 3px 10px rgba(8, 12, 21, 0.45);
    }
    .picked-pin {
      width: 26px;
      height: 26px;
      border-radius: 13px;
      background: #D97706;
      border: 3px solid #ffffff;
      color: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 13px;
      font-weight: 800;
      box-shadow: 0 3px 10px rgba(8, 12, 21, 0.45);
    }
    .maplibregl-popup-content {
      border-radius: 10px !important;
      padding: 10px 12px !important;
      box-shadow: 0 8px 24px rgba(8, 12, 21, 0.22) !important;
      border: 1px solid #E2E8F0 !important;
      max-width: 270px;
    }
    .popup-tag {
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.6px;
      text-transform: uppercase;
      margin-bottom: 3px;
    }
    .popup-title {
      font-weight: 700;
      color: #0A0F1D;
      font-size: 12px;
      margin-bottom: 4px;
    }
    .popup-desc {
      color: #475569;
      font-size: 11px;
      line-height: 1.4;
      margin-bottom: 6px;
    }
    .popup-meta {
      border-top: 1px solid #F1F5F9;
      padding-top: 5px;
      font-size: 10px;
      color: #64748B;
      line-height: 1.45;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var basemapUrls = {
      voyager: [
        'https://a.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}@2x.png'
      ],
      light: [
        'https://a.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/light_all/{z}/{x}/{y}@2x.png'
      ],
      dark: [
        'https://a.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://b.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png',
        'https://c.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}@2x.png'
      ]
    };

    var map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8,
        sources: {
          'basemap-tiles': {
            type: 'raster',
            tiles: basemapUrls.voyager,
            tileSize: 256
          }
        },
        layers: [
          {
            id: 'basemap-layer',
            type: 'raster',
            source: 'basemap-tiles',
            minzoom: 0,
            maxzoom: 22
          }
        ]
      },
      center: [${startLng}, ${startLat}],
      zoom: 13.2,
      attributionControl: false
    });

    var currentBasemap = 'voyager';
    var styleReady = false;
    var pendingData = null;
    var allowPick = false;
    var domMarkers = [];
    var hasCenteredOnce = false;

    function clearDomMarkers() {
      domMarkers.forEach(function(m) { m.remove(); });
      domMarkers = [];
    }

    function applyData(data) {
      if (!data || !styleReady) {
        pendingData = data;
        return;
      }

      allowPick = !!data.allowCoordinatePick;

      if (data.basemap && data.basemap !== currentBasemap && basemapUrls[data.basemap]) {
        currentBasemap = data.basemap;
        var tileSrc = map.getSource('basemap-tiles');
        if (tileSrc && tileSrc.setTiles) {
          tileSrc.setTiles(basemapUrls[data.basemap]);
        }
        document.getElementById('map').style.background = data.basemap === 'dark' ? '#080C15' : '#E8EEF5';
      }

      var layers = data.layers || {};

      // 1. Coimbatore Zones GeoJSON
      var zoneFeatures = (layers.zones !== false && data.zones) ? data.zones.map(function(z) {
        var ring = z.polygon.map(function(p) { return [p.longitude, p.latitude]; });
        if (ring.length > 0) ring.push(ring[0]);
        return {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [ring] },
          properties: {
            id: z.id,
            name: z.name,
            pinCode: z.pinCode,
            isSelected: !!z.isSelected
          }
        };
      }) : [];
      var zonesSrc = map.getSource('zones-source');
      if (zonesSrc) zonesSrc.setData({ type: 'FeatureCollection', features: zoneFeatures });

      // 2. Heatmap Corridor Segments
      var segFeatures = (layers.heatmapCorridors !== false && data.heatmapSegments) ? data.heatmapSegments.map(function(seg) {
        return {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: (seg.coordinates || []).map(function(c) { return [c.longitude, c.latitude]; })
          },
          properties: {
            id: seg.id,
            title: seg.title,
            riskLevel: seg.riskLevel,
            safetyScore: seg.safetyScore,
            description: seg.description,
            isSelected: !!seg.isSelected
          }
        };
      }) : [];
      var segSrc = map.getSource('corridors-source');
      if (segSrc) segSrc.setData({ type: 'FeatureCollection', features: segFeatures });

      // 3. Evaluated Routes
      var routeFeatures = (layers.routes !== false && data.routes) ? data.routes.map(function(r) {
        return {
          type: 'Feature',
          geometry: {
            type: 'LineString',
            coordinates: (r.coordinates || []).map(function(c) { return [c.longitude, c.latitude]; })
          },
          properties: {
            id: r.id,
            name: r.name,
            riskLevel: r.riskLevel,
            isSelected: !!r.isSelected
          }
        };
      }) : [];
      var routeSrc = map.getSource('routes-source');
      if (routeSrc) routeSrc.setData({ type: 'FeatureCollection', features: routeFeatures });

      // 4. Incidents (Clustered points + Density Heatmap)
      var incidentFeatures = (data.incidents || []).filter(function(i) { return i.latitude && i.longitude; }).map(function(inc) {
        return {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [inc.longitude, inc.latitude] },
          properties: {
            id: inc.id,
            category: inc.category,
            categoryLabel: inc.categoryLabel,
            severity: inc.severity,
            description: inc.description,
            locationName: inc.locationName,
            reportedAt: inc.reportedAt,
            provenance: inc.provenance,
            sourceLabel: inc.sourceLabel,
            verificationStatus: inc.verificationStatus,
            locationAccuracy: inc.locationAccuracy,
            isSelected: !!inc.isSelected
          }
        };
      });

      var heatSrc = map.getSource('incidents-heat-source');
      if (heatSrc) {
        heatSrc.setData({
          type: 'FeatureCollection',
          features: layers.densityHeatmap !== false ? incidentFeatures : []
        });
      }

      var ptsSrc = map.getSource('incidents-cluster-source');
      if (ptsSrc) {
        ptsSrc.setData({
          type: 'FeatureCollection',
          features: layers.incidents !== false ? incidentFeatures : []
        });
      }

      // 5. DOM Markers (Origin GNSS, Destination, Picked Pin, Facilities)
      clearDomMarkers();

      if (data.origin && data.origin.latitude && data.origin.longitude) {
        var uEl = document.createElement('div');
        uEl.className = 'user-marker-container';
        uEl.innerHTML = '<div class="user-marker-pulse"></div><div class="user-marker-core"></div>';
        var uMarker = new maplibregl.Marker({ element: uEl })
          .setLngLat([data.origin.longitude, data.origin.latitude])
          .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(
            '<div class="popup-tag" style="color:#0D9488;">ACTIVE GNSS POSITION</div>' +
            '<div class="popup-title">Current Reference Location</div>' +
            '<div class="popup-meta">' + data.origin.latitude.toFixed(5) + ', ' + data.origin.longitude.toFixed(5) + '</div>'
          ))
          .addTo(map);
        domMarkers.push(uMarker);

        if (!hasCenteredOnce && !data.destination) {
          map.setCenter([data.origin.longitude, data.origin.latitude]);
          hasCenteredOnce = true;
        }
      }

      if (data.destination && data.destination.latitude && data.destination.longitude) {
        var dEl = document.createElement('div');
        dEl.className = 'dest-pin';
        dEl.innerHTML = '★';
        var dMarker = new maplibregl.Marker({ element: dEl })
          .setLngLat([data.destination.longitude, data.destination.latitude])
          .setPopup(new maplibregl.Popup({ offset: 18 }).setHTML(
            '<div class="popup-tag" style="color:#DC2626;">DESTINATION</div>' +
            '<div class="popup-title">Target Navigation Waypoint</div>'
          ))
          .addTo(map);
        domMarkers.push(dMarker);
      }

      if (data.pickedCoordinate && data.pickedCoordinate.latitude && data.pickedCoordinate.longitude) {
        var pEl = document.createElement('div');
        pEl.className = 'picked-pin';
        pEl.innerHTML = '⚑';
        var pMarker = new maplibregl.Marker({ element: pEl })
          .setLngLat([data.pickedCoordinate.longitude, data.pickedCoordinate.latitude])
          .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(
            '<div class="popup-tag" style="color:#D97706;">SELECTED REPORT PIN</div>' +
            '<div class="popup-meta">' + data.pickedCoordinate.latitude.toFixed(5) + ', ' + data.pickedCoordinate.longitude.toFixed(5) + '</div>'
          ))
          .addTo(map);
        domMarkers.push(pMarker);
      }

      if (layers.facilities !== false && data.facilities) {
        data.facilities.forEach(function(fac) {
          if (!fac.latitude || !fac.longitude) return;
          var cls = fac.type === 'police' ? 'facility-police' : fac.type === 'pharmacy' ? 'facility-pharmacy' : fac.type === 'hospital' ? 'facility-hospital' : 'facility-transit';
          var symbol = fac.type === 'police' ? 'P' : fac.type === 'pharmacy' ? 'Rx' : fac.type === 'hospital' ? '+' : 'T';
          var fEl = document.createElement('div');
          fEl.className = 'facility-pin ' + cls;
          fEl.textContent = symbol;

          var badgeText = fac.isDemoData ? 'Demo Fallback Reference' : (fac.sourceLabel || 'OpenStreetMap');
          var hoursTag = fac.open24Hours ? ' • 24/7' : '';
          var fMarker = new maplibregl.Marker({ element: fEl })
            .setLngLat([fac.longitude, fac.latitude])
            .setPopup(new maplibregl.Popup({ offset: 16 }).setHTML(
              '<div class="popup-tag" style="color:#0284C7;">' + fac.type.toUpperCase() + hoursTag + '</div>' +
              '<div class="popup-title">' + fac.name + '</div>' +
              '<div class="popup-desc">' + fac.address + '</div>' +
              '<div class="popup-meta">Source: ' + badgeText + '</div>'
            ))
            .addTo(map);

          fEl.addEventListener('click', function() {
            window.parent.postMessage({ type: 'SAFEROUTE_FACILITY_CLICK', id: fac.id }, '*');
          });
          domMarkers.push(fMarker);
        });
      }
    }

    map.on('load', function() {
      // Zone Polygons (Coimbatore Wards/Zones)
      map.addSource('zones-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.addLayer({
        id: 'zones-fill',
        type: 'fill',
        source: 'zones-source',
        paint: {
          'fill-color': ['case', ['get', 'isSelected'], 'rgba(13, 148, 136, 0.16)', 'rgba(2, 132, 199, 0.05)'],
          'fill-opacity': 1
        }
      });
      map.addLayer({
        id: 'zones-line',
        type: 'line',
        source: 'zones-source',
        paint: {
          'line-color': ['case', ['get', 'isSelected'], '#0D9488', 'rgba(2, 132, 199, 0.45)'],
          'line-width': ['case', ['get', 'isSelected'], 2.5, 1.2],
          'line-dasharray': [2, 2]
        }
      });

      // Corridor Heatmap Polylines
      map.addSource('corridors-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.addLayer({
        id: 'corridors-halo',
        type: 'line',
        source: 'corridors-source',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': [
            'match', ['get', 'riskLevel'],
            'LOW_RISK', '#059669',
            'MODERATE_RISK', '#D97706',
            '#DC2626'
          ],
          'line-width': ['case', ['get', 'isSelected'], 18, 13],
          'line-opacity': ['case', ['get', 'isSelected'], 0.28, 0.16]
        }
      });
      map.addLayer({
        id: 'corridors-line',
        type: 'line',
        source: 'corridors-source',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': [
            'match', ['get', 'riskLevel'],
            'LOW_RISK', '#059669',
            'MODERATE_RISK', '#D97706',
            '#DC2626'
          ],
          'line-width': ['case', ['get', 'isSelected'], 7, 4.5],
          'line-opacity': 0.9
        }
      });

      // Route Corridors
      map.addSource('routes-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.addLayer({
        id: 'routes-line',
        type: 'line',
        source: 'routes-source',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': [
            'match', ['get', 'riskLevel'],
            'LOW_RISK', '#0D9488',
            'MODERATE_RISK', '#D97706',
            '#DC2626'
          ],
          'line-width': ['case', ['get', 'isSelected'], 6, 3],
          'line-opacity': ['case', ['get', 'isSelected'], 0.95, 0.45]
        }
      });

      // Density Heatmap Layer (Abhaya Grid WebGL density ramp)
      map.addSource('incidents-heat-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] }
      });
      map.addLayer({
        id: 'incidents-heatmap',
        type: 'heatmap',
        source: 'incidents-heat-source',
        maxzoom: 17,
        paint: {
          'heatmap-weight': 1,
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 8, 0.7, 15, 1.8],
          'heatmap-color': [
            'interpolate', ['linear'], ['heatmap-density'],
            0, 'rgba(0,0,0,0)',
            0.2, 'rgba(217, 119, 6, 0.25)',
            0.45, 'rgba(245, 158, 11, 0.48)',
            0.7, 'rgba(220, 38, 38, 0.68)',
            1, 'rgba(185, 28, 28, 0.9)'
          ],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 8, 14, 13, 28, 16, 44],
          'heatmap-opacity': 0.75
        }
      });

      // Clustered Incident Points Layer (Abhaya Grid interactive points + clustering)
      map.addSource('incidents-cluster-source', {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
        cluster: true,
        clusterMaxZoom: 14,
        clusterRadius: 45
      });

      map.addLayer({
        id: 'incident-clusters',
        type: 'circle',
        source: 'incidents-cluster-source',
        filter: ['has', 'point_count'],
        paint: {
          'circle-color': ['step', ['get', 'point_count'], '#0F1626', 5, '#D97706', 15, '#DC2626'],
          'circle-radius': ['step', ['get', 'point_count'], 16, 5, 21, 15, 26],
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#FFFFFF'
        }
      });

      map.addLayer({
        id: 'incident-cluster-count',
        type: 'symbol',
        source: 'incidents-cluster-source',
        filter: ['has', 'point_count'],
        layout: {
          'text-field': '{point_count_abbreviated}',
          'text-size': 12
        },
        paint: {
          'text-color': '#FFFFFF'
        }
      });

      map.addLayer({
        id: 'incident-points',
        type: 'circle',
        source: 'incidents-cluster-source',
        filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-radius': ['case', ['get', 'isSelected'], 10, 7],
          'circle-color': [
            'match', ['get', 'severity'],
            'high', '#DC2626',
            'medium', '#D97706',
            '#0284C7'
          ],
          'circle-stroke-width': ['case', ['==', ['get', 'provenance'], 'synthetic_demo'], 2.5, 2],
          'circle-stroke-color': ['case', ['==', ['get', 'provenance'], 'synthetic_demo'], '#FDE68A', '#FFFFFF'],
          'circle-opacity': 0.92
        }
      });

      // Interactive Cursor & Click Handlers
      ['incident-clusters', 'incident-points', 'corridors-line', 'routes-line', 'zones-fill'].forEach(function(layerId) {
        map.on('mouseenter', layerId, function() {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, function() {
          map.getCanvas().style.cursor = allowPick ? 'crosshair' : '';
        });
      });

      map.on('click', 'incident-clusters', function(e) {
        var features = map.queryRenderedFeatures(e.point, { layers: ['incident-clusters'] });
        if (!features.length) return;
        var clusterId = features[0].properties.cluster_id;
        map.getSource('incidents-cluster-source').getClusterExpansionZoom(clusterId, function(err, zoom) {
          if (err) return;
          map.easeTo({ center: features[0].geometry.coordinates, zoom: zoom });
        });
      });

      map.on('click', 'incident-points', function(e) {
        var props = e.features[0].properties;
        var dateObj = props.reportedAt ? new Date(props.reportedAt) : null;
        var formattedDate = dateObj ? dateObj.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' }) : 'Recent';
        var formattedTime = dateObj ? dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
        var isSynth = props.provenance === 'synthetic_demo';
        var tagColor = isSynth ? '#D97706' : '#0D9488';
        var tagLabel = isSynth ? 'SYNTHETIC DEMO RECORD' : (props.verificationStatus === 'verified' ? 'VERIFIED RECORD' : 'COMMUNITY REPORT');

        new maplibregl.Popup({ offset: 14 })
          .setLngLat(e.lngLat)
          .setHTML(
            '<div class="popup-tag" style="color:' + tagColor + ';">' + tagLabel + '</div>' +
            '<div class="popup-title">' + (props.categoryLabel || props.category) + '</div>' +
            '<div class="popup-desc">' + props.description + '</div>' +
            '<div class="popup-meta">' +
              '<strong>Area:</strong> ' + (props.locationName || 'Coimbatore') + '<br/>' +
              '<strong>Period:</strong> ' + formattedDate + (formattedTime ? ' ' + formattedTime : '') + '<br/>' +
              '<strong>Source:</strong> ' + (props.sourceLabel || 'SafeRoute') + '<br/>' +
              '<strong>Accuracy:</strong> ' + (props.locationAccuracy || 'approximate').replace('_', ' ') +
            '</div>'
          )
          .addTo(map);

        window.parent.postMessage({ type: 'SAFEROUTE_INCIDENT_CLICK', id: props.id }, '*');
      });

      map.on('click', 'corridors-line', function(e) {
        var props = e.features[0].properties;
        window.parent.postMessage({ type: 'SAFEROUTE_SEGMENT_CLICK', id: props.id }, '*');
      });

      map.on('click', 'routes-line', function(e) {
        var props = e.features[0].properties;
        window.parent.postMessage({ type: 'SAFEROUTE_ROUTE_CLICK', id: props.id }, '*');
      });

      map.on('click', 'zones-fill', function(e) {
        if (allowPick) return;
        var hits = map.queryRenderedFeatures(e.point, { layers: ['incident-points', 'incident-clusters'] });
        if (hits && hits.length > 0) return;
        var props = e.features[0].properties;
        window.parent.postMessage({ type: 'SAFEROUTE_ZONE_CLICK', id: props.id }, '*');
      });

      map.on('click', function(e) {
        if (!allowPick) return;
        window.parent.postMessage({ type: 'SAFEROUTE_MAP_CLICK', lat: e.lngLat.lat, lng: e.lngLat.lng }, '*');
      });

      var moveTimer = null;
      map.on('moveend', function() {
        if (moveTimer) clearTimeout(moveTimer);
        moveTimer = setTimeout(function() {
          var b = map.getBounds();
          var c = map.getCenter();
          window.parent.postMessage({
            type: 'SAFEROUTE_VIEWPORT_CHANGE',
            bounds: {
              south: b.getSouth(),
              west: b.getWest(),
              north: b.getNorth(),
              east: b.getEast()
            },
            center: { latitude: c.lat, longitude: c.lng },
            zoom: map.getZoom()
          }, '*');
        }, 350);
      });

      styleReady = true;
      if (pendingData) {
        applyData(pendingData);
        pendingData = null;
      }
      window.parent.postMessage({ type: 'SAFEROUTE_MAP_READY' }, '*');
    });

    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function() {
        map.resize();
      });
      ro.observe(document.getElementById('map'));
    }
    window.addEventListener('resize', function() {
      map.resize();
    });

    window.addEventListener('message', function(event) {
      var data = event.data;
      if (!data) return;
      if (data.type === 'SAFEROUTE_SYNC_DATA') {
        applyData(data.payload);
      } else if (data.action === 'zoomIn') {
        map.zoomIn({ duration: 250 });
      } else if (data.action === 'zoomOut') {
        map.zoomOut({ duration: 250 });
      } else if (data.action === 'setPitch') {
        map.easeTo({ pitch: data.pitch || 0, duration: 500 });
      } else if (data.action === 'flyTo' && data.lat && data.lng) {
        map.flyTo({
          center: [data.lng, data.lat],
          zoom: data.zoom || 14.5,
          pitch: data.pitch || 0,
          essential: true,
          duration: 1400
        });
      } else if (data.action === 'fitBounds' && Array.isArray(data.points) && data.points.length >= 2) {
        var bounds = new maplibregl.LngLatBounds();
        data.points.forEach(function(p) { bounds.extend([p.longitude, p.latitude]); });
        map.fitBounds(bounds, { padding: 55, duration: 900 });
      }
    });
  </script>
</body>
</html>`;
  }, []);

  const postAction = (msg: any) => {
    if (iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(msg, '*');
    }
  };

  const handleToggle3D = () => {
    const next = !is3DTilted;
    setIs3DTilted(next);
    postAction({ action: 'setPitch', pitch: next ? 42 : 0 });
  };

  const handleRecenter = () => {
    if (origin) {
      postAction({
        action: 'flyTo',
        lat: origin.latitude,
        lng: origin.longitude,
        zoom: 15,
        pitch: is3DTilted ? 42 : 0,
      });
    } else if (onRetryLocation) {
      // Never recenter onto fake fallback coords when real GPS isn't confirmed
      onRetryLocation();
    }
  };

  const handleFitBounds = () => {
    const pts: Coordinates[] = [];
    if (origin) pts.push(origin);
    if (destination) pts.push(destination);
    if (pts.length >= 2) {
      postAction({ action: 'fitBounds', points: pts });
    } else {
      handleRecenter();
    }
  };

  return (
    <View style={[styles.container, style]}>
      {Platform.OS === 'web' ? (
        <iframe
          ref={iframeRef}
          srcDoc={maplibreHtml}
          onLoad={() => {
            setIsMapReady(true);
            syncDataToIframe();
          }}
          title="SafeRoute Coimbatore GIS Map"
          style={{
            width: '100%',
            height: '100%',
            border: 'none',
            display: 'block',
          }}
        />
      ) : (
        <View style={styles.nativeFallbackContainer}>
          <Ionicons name="map-outline" size={44} color={Theme.colors.teal} />
          <Text style={styles.nativeFallbackTitle}>SafeRoute Native Spatial Map</Text>
          <Text style={styles.nativeFallbackSub}>
            Coimbatore Focus: {centerLat.toFixed(4)}, {centerLng.toFixed(4)}
          </Text>
        </View>
      )}

      {/* Optional Crosshair for Regional Zone Center (Abhaya Grid style) */}
      {showCenterCrosshair && (
        <View style={styles.crosshairOverlay} pointerEvents="none">
          <Ionicons name="add" size={26} color="rgba(13, 148, 136, 0.7)" />
        </View>
      )}

      {/* Loading Indicator */}
      {isLoading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="small" color={Theme.colors.teal} />
          <Text style={styles.loadingText}>Detecting your current location...</Text>
        </View>
      )}

      {/* GPS Error Banner */}
      {errorMsg && (
        <View style={styles.errorBanner}>
          <Ionicons name="warning" size={16} color={Theme.colors.crimson} style={{ marginRight: 6 }} />
          <Text style={styles.errorBannerText} numberOfLines={2}>
            {errorMsg}
          </Text>
          {onRetryLocation && (
            <TouchableOpacity onPress={onRetryLocation} style={styles.retryBtn}>
              <Text style={styles.retryBtnText}>Retry</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Bottom-Right Grouped MapLibre Controls */}
      {(showZoomControls || showRecenterControl) && (
        <View style={styles.controlsDock}>
          {showRecenterControl && (
            <TouchableOpacity
              style={[
                styles.controlBtn,
                !origin && { backgroundColor: Theme.colors.crimsonBg, borderColor: Theme.colors.crimsonBorder },
              ]}
              onPress={handleRecenter}
              activeOpacity={0.75}
              accessibilityLabel="Center on location"
            >
              <Ionicons
                name="locate"
                size={18}
                color={origin ? Theme.colors.teal : Theme.colors.crimson}
              />
            </TouchableOpacity>
          )}

          {Platform.OS === 'web' && (
            <TouchableOpacity
              style={[styles.controlBtn, is3DTilted && styles.controlBtnActive]}
              onPress={handleToggle3D}
              activeOpacity={0.75}
              accessibilityLabel="Toggle 3D tilt view"
            >
              <Text style={[styles.tiltText, is3DTilted && { color: '#FFFFFF' }]}>3D</Text>
            </TouchableOpacity>
          )}

          {destination && (
            <TouchableOpacity
              style={styles.controlBtn}
              onPress={handleFitBounds}
              activeOpacity={0.75}
              accessibilityLabel="Fit origin and destination"
            >
              <Ionicons name="scan-outline" size={17} color={Theme.colors.textPrimary} />
            </TouchableOpacity>
          )}

          {showZoomControls && (
            <View style={styles.zoomGroup}>
              <TouchableOpacity
                style={styles.zoomBtn}
                onPress={() => postAction({ action: 'zoomIn' })}
                activeOpacity={0.75}
                accessibilityLabel="Zoom in"
              >
                <Ionicons name="add" size={18} color={Theme.colors.textPrimary} />
              </TouchableOpacity>
              <View style={styles.zoomDivider} />
              <TouchableOpacity
                style={styles.zoomBtn}
                onPress={() => postAction({ action: 'zoomOut' })}
                activeOpacity={0.75}
                accessibilityLabel="Zoom out"
              >
                <Ionicons name="remove" size={18} color={Theme.colors.textPrimary} />
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {showAttribution && (
        <View style={styles.mapAttribution}>
          <Ionicons name="shield-checkmark" size={11} color={Theme.colors.teal} style={{ marginRight: 4 }} />
          <Text style={styles.attributionText}>MapLibre GL • OpenStreetMap • Coimbatore GIS</Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 360,
    width: '100%',
    borderRadius: Theme.radii.lg,
    overflow: 'hidden',
    backgroundColor: '#E8EEF5',
    position: 'relative',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  nativeFallbackContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.colors.canvasSubtle,
  },
  nativeFallbackTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 8,
  },
  nativeFallbackSub: {
    fontSize: 12,
    color: Theme.colors.textMuted,
    marginTop: 2,
  },
  crosshairOverlay: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -13,
    marginTop: -13,
    zIndex: 6,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 12,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    ...Theme.shadows.soft,
    zIndex: 10,
  },
  loadingText: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.teal,
    marginLeft: 8,
  },
  errorBanner: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.crimsonBg,
    borderColor: Theme.colors.crimsonBorder,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Theme.radii.md,
    ...Theme.shadows.soft,
    zIndex: 10,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    color: Theme.colors.crimson,
    fontWeight: '600',
  },
  retryBtn: {
    marginLeft: 8,
    backgroundColor: Theme.colors.crimson,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Theme.radii.sm,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  controlsDock: {
    position: 'absolute',
    right: 14,
    bottom: 14,
    gap: 8,
    alignItems: 'center',
    zIndex: 12,
  },
  controlBtn: {
    width: 38,
    height: 38,
    borderRadius: Theme.radii.md,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    ...Theme.shadows.card,
  },
  controlBtnActive: {
    backgroundColor: Theme.colors.obsidian,
    borderColor: Theme.colors.obsidian,
  },
  tiltText: {
    fontSize: 11,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
  },
  zoomGroup: {
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    overflow: 'hidden',
    ...Theme.shadows.card,
  },
  zoomBtn: {
    width: 38,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomDivider: {
    height: 1,
    backgroundColor: Theme.colors.borderLight,
  },
  mapAttribution: {
    position: 'absolute',
    bottom: 10,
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
    fontSize: 10,
    color: Theme.colors.textSecondary,
    fontWeight: '600',
  },
});

export default MapViewComponent;
