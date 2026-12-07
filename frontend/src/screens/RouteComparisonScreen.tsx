/**
 * RouteComparisonScreen
 * Two-column GIS route evaluation view:
 * - WorkspaceHeader with functional Back button and honest LIVE vs DEMO badge
 * - Left Column: Origin-Destination summary + selectable evaluated RouteCards
 * - Right Column: Live interactive MapViewComponent displaying all candidate corridors
 */
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import WorkspaceHeader from '../components/WorkspaceHeader';
import RouteCard from '../components/RouteCard';
import CustomButton from '../components/CustomButton';
import LoadingIndicator from '../components/LoadingIndicator';
import MapViewComponent from '../maps/MapViewComponent';
import RouteService from '../services/routeService';
import { RouteOption, LocationPoint } from '../types/route';

export const RouteComparisonScreen = ({ route, navigation }: any) => {
  const { width } = useWindowDimensions();
  const isWideDesktop = width >= 1040;
  const isDesktop = width >= 768;

  const { origin, destination } = route.params as {
    origin: LocationPoint;
    destination: LocationPoint;
  };

  const [routesList, setRoutesList] = useState<RouteOption[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isMockData, setIsMockData] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [disclaimer, setDisclaimer] = useState<string | null>(null);

  useEffect(() => {
    fetchEvaluatedRoutes();
  }, [origin, destination]);

  const fetchEvaluatedRoutes = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    setRoutesList([]);
    setSelectedRouteId('');
    try {
      const result = await RouteService.evaluateRoutes({
        origin: origin.coordinates,
        destination: destination.coordinates,
        travelMode: 'driving',
      });
      setRoutesList(result.routes);
      setIsMockData(result.isMock);
      setDisclaimer(result.disclaimer || null);
      if (result.routes.length > 0) {
        setSelectedRouteId(result.routes[0].id);
      } else {
        setErrorMsg('No routes were returned for the selected locations.');
      }
    } catch (err: any) {
      setRoutesList([]);
      setSelectedRouteId('');
      setErrorMsg(err?.message || 'Unable to evaluate routes. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const selectedRoute = routesList.find((r) => r.id === selectedRouteId) || routesList[0];

  const handleStartNavigation = () => {
    navigation.navigate('MapDetail', {
      selectedRoute,
      routes: routesList,
      origin,
      destination,
    });
  };

  return (
    <AtmosphericBackground variant="canvas">
      <SafeAreaView style={styles.safeArea}>
        <WorkspaceHeader
          title="Evaluated Route Corridors"
          subtitle={`${origin.name.split(',')[0]} → ${destination.name.split(',')[0]}`}
          showBack
          backLabel="Back"
          onBackPress={() => {
            if (navigation.canGoBack()) navigation.goBack();
            else navigation.navigate('Main', { screen: 'HomeTab' });
          }}
          statusBadge={{
            label: isMockData ? 'DEMO SAMPLE CORRIDORS' : 'LIVE API ROUTES',
            tone: isMockData ? 'demo' : 'live',
          }}
        />

        {isLoading ? (
          <View style={styles.centerLoading}>
            <LoadingIndicator message="Evaluating street illumination, pedestrian density, and hazard telemetry..." />
          </View>
        ) : errorMsg ? (
          <View style={styles.centerLoading}>
            <Ionicons name="alert-circle-outline" size={40} color={Theme.colors.crimson} />
            <Text style={{ fontSize: 15, fontWeight: '700', color: Theme.colors.textPrimary, marginTop: 10, textAlign: 'center' }}>
              Route Evaluation Unavailable
            </Text>
            <Text style={{ fontSize: 13, color: Theme.colors.textMuted, marginTop: 6, textAlign: 'center', marginBottom: 16 }}>
              {errorMsg}
            </Text>
            <CustomButton title="Retry Route Evaluation" onPress={fetchEvaluatedRoutes} iconName="refresh" />
          </View>
        ) : (
          <ScrollView contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}>
            <View style={[styles.workspaceGrid, isWideDesktop && styles.wideWorkspaceGrid]}>
              {/* Left Column: Corridor Selection */}
              <View style={[styles.leftCol, isWideDesktop && styles.wideLeftCol]}>
                <View style={[styles.summaryCapsule, Theme.shadows.soft]}>
                  <View style={styles.pointRow}>
                    <View style={styles.originDot} />
                    <Text style={styles.pointLabel}>Origin: </Text>
                    <Text style={styles.pointText} numberOfLines={1}>{origin.name}</Text>
                  </View>
                  <View style={styles.dividerLine} />
                  <View style={styles.pointRow}>
                    <View style={styles.destDot} />
                    <Text style={styles.pointLabel}>Target: </Text>
                    <Text style={styles.pointText} numberOfLines={1}>{destination.name}</Text>
                  </View>
                </View>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.sectionHeaderTitle}>
                    Ranked Alternatives ({routesList.length})
                  </Text>
                  <Text style={styles.sectionHeaderHint}>Select corridor to highlight</Text>
                </View>

                {routesList.map((r) => (
                  <View key={r.id} style={{ marginBottom: 12 }}>
                    <RouteCard
                      route={r}
                      isSelected={r.id === selectedRouteId}
                      onSelect={() => setSelectedRouteId(r.id)}
                    />
                  </View>
                ))}

                {disclaimer && (
                  <Text style={{ fontSize: 11, color: Theme.colors.textMuted, marginBottom: 10, lineHeight: 15 }}>
                    {disclaimer}
                  </Text>
                )}

                <View style={[styles.actionDeck, Theme.shadows.card]}>
                  <View style={styles.actionInfo}>
                    <Text style={styles.actionRouteName}>{selectedRoute?.name || 'Selected Corridor'}</Text>
                    <Text style={styles.actionMetrics}>
                      {Math.round((selectedRoute?.durationSeconds || 0) / 60)} min •{' '}
                      {((selectedRoute?.distanceMeters || 0) / 1000).toFixed(1)} km
                    </Text>
                  </View>
                  <CustomButton
                    title="Launch Spatial Navigator"
                    onPress={handleStartNavigation}
                    iconName="navigate-circle"
                    variant="teal"
                    size="large"
                    style={{ minWidth: 210 }}
                  />
                </View>
              </View>

              {/* Right Column: Interactive Route Comparison Map */}
              <View style={[styles.rightCol, isWideDesktop && styles.wideRightCol]}>
                <View style={[styles.mapCard, Theme.shadows.card]}>
                  <Text style={styles.mapTag}>CORRIDOR GEOMETRY COMPARISON</Text>
                  <Text style={styles.mapSub}>Tap a route line or card to inspect safety tradeoffs</Text>
                  <MapViewComponent
                    origin={origin.coordinates}
                    destination={destination.coordinates}
                    routes={routesList}
                    selectedRouteId={selectedRouteId}
                    onSelectRoute={(id) => setSelectedRouteId(id)}
                    style={isWideDesktop ? styles.mapDesktop : styles.mapMobile}
                    showZoomControls
                    showRecenterControl
                  />
                </View>
              </View>
            </View>
          </ScrollView>
        )}
      </SafeAreaView>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  centerLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 60,
  },
  desktopScrollContent: {
    padding: 24,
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
  leftCol: {
    width: '100%',
  },
  wideLeftCol: {
    flex: 1.1,
  },
  rightCol: {
    width: '100%',
  },
  wideRightCol: {
    flex: 1,
  },
  summaryCapsule: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.md,
    padding: 14,
    marginBottom: 18,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  pointRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  originDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Theme.colors.teal,
    marginRight: 8,
  },
  destDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Theme.colors.crimson,
    marginRight: 8,
  },
  pointLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textMuted,
  },
  pointText: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.textPrimary,
    flex: 1,
  },
  dividerLine: {
    height: 1,
    backgroundColor: Theme.colors.borderLight,
    marginVertical: 8,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  sectionHeaderTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
  },
  sectionHeaderHint: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textMuted,
  },
  actionDeck: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    gap: 12,
  },
  actionInfo: {
    flex: 1,
  },
  actionRouteName: {
    fontSize: 14,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    marginBottom: 2,
  },
  actionMetrics: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.teal,
  },
  mapCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  mapTag: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 0.7,
  },
  mapSub: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    marginTop: 2,
    marginBottom: 12,
  },
  mapDesktop: {
    height: 540,
    borderRadius: Theme.radii.md,
  },
  mapMobile: {
    height: 300,
    borderRadius: Theme.radii.md,
  },
});

export default RouteComparisonScreen;
