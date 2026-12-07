/**
 * MainTabNavigator
 * Responsive Application Shell:
 * - On Desktop/Tablet (width >= 768px):
 *   Renders the Obsidian Sidebar (268px) + spacious full-width workspace.
 * - On Mobile (width < 768px):
 *   Renders an ergonomic frosted bottom dock.
 * - Tracks tab history so Spatial Navigator's Back button always returns
 *   to the exact previous workspace tab.
 */
import React, { useRef, useCallback } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import DesktopSidebar from '../components/DesktopSidebar';
import ErrorBoundary from '../components/ErrorBoundary';
import HomeScreen from '../screens/HomeScreen';
import MapScreen from '../screens/MapScreen';
import IncidentReportScreen from '../screens/IncidentReportScreen';
import HeatmapScreen from '../screens/HeatmapScreen';
import ProfileScreen from '../screens/ProfileScreen';
import { MainTabParamList } from '../types/navigation';

const Tab = createBottomTabNavigator<MainTabParamList>();

const SafeHomeScreen = (props: any) => (
  <ErrorBoundary fallbackTitle="Command Center Error">
    <HomeScreen {...props} />
  </ErrorBoundary>
);

const SafeIncidentReportScreen = (props: any) => (
  <ErrorBoundary fallbackTitle="Hazard Dispatch Error">
    <IncidentReportScreen {...props} />
  </ErrorBoundary>
);

const SafeHeatmapScreen = (props: any) => (
  <ErrorBoundary fallbackTitle="Threat Heatmap Error">
    <HeatmapScreen {...props} />
  </ErrorBoundary>
);

const SafeProfileScreen = (props: any) => (
  <ErrorBoundary fallbackTitle="Security & Profile Error">
    <ProfileScreen {...props} />
  </ErrorBoundary>
);

export const MainTabNavigator = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  // Track last visited non-map tab so MapTab Back always returns cleanly
  const lastNonMapTabRef = useRef<keyof MainTabParamList>('HomeTab');
  const activeTabRef = useRef<keyof MainTabParamList>('HomeTab');

  const handleStateChange = useCallback((state: any) => {
    const currentName = state?.routes?.[state.index]?.name as keyof MainTabParamList | undefined;
    if (!currentName) return;
    if (activeTabRef.current !== currentName) {
      if (activeTabRef.current !== 'MapTab') {
        lastNonMapTabRef.current = activeTabRef.current;
      }
      activeTabRef.current = currentName;
    }
  }, []);

  const renderMapScreen = useCallback(
    (props: any) => (
      <ErrorBoundary fallbackTitle="Spatial Navigator Error">
        <MapScreen
          {...props}
          onBackFromTab={() => {
            const target = lastNonMapTabRef.current || 'HomeTab';
            props.navigation.navigate(target);
          }}
        />
      </ErrorBoundary>
    ),
    []
  );

  return (
    <View style={styles.shellContainer}>
      <Tab.Navigator
        backBehavior="history"
        screenListeners={{
          state: (e) => handleStateChange((e.data as any)?.state),
        }}
        tabBar={(props) => {
          if (isDesktop) {
            const currentRoute = props.state.routes[props.state.index]?.name || 'HomeTab';
            return (
              <DesktopSidebar
                currentTab={currentRoute}
                onNavigate={(tabName) => props.navigation.navigate(tabName)}
                onOpenSOS={() => navigation.navigate('SOS')}
              />
            );
          }

          // Custom Mobile Dock
          return (
            <View style={styles.mobileDockContainer}>
              <View style={styles.mobileDock}>
                {props.state.routes.map((route, index) => {
                  const isFocused = props.state.index === index;
                  let iconName: keyof typeof Ionicons.glyphMap;

                  switch (route.name) {
                    case 'HomeTab':
                      iconName = isFocused ? 'grid' : 'grid-outline';
                      break;
                    case 'MapTab':
                      iconName = isFocused ? 'navigate' : 'navigate-outline';
                      break;
                    case 'ReportsTab':
                      iconName = isFocused ? 'warning' : 'warning-outline';
                      break;
                    case 'SafetyTab':
                      iconName = isFocused ? 'shield-checkmark' : 'shield-checkmark-outline';
                      break;
                    case 'ProfileTab':
                      iconName = isFocused ? 'person' : 'person-outline';
                      break;
                    default:
                      iconName = 'help-circle-outline';
                  }

                  return (
                    <View
                      key={route.key}
                      onTouchEnd={() => props.navigation.navigate(route.name)}
                      style={[styles.dockItem, isFocused && styles.activeDockItem]}
                    >
                      <Ionicons
                        name={iconName}
                        size={20}
                        color={isFocused ? Theme.colors.teal : Theme.colors.textInverseMuted}
                      />
                    </View>
                  );
                })}
              </View>
            </View>
          );
        }}
        screenOptions={{
          headerShown: false,
          tabBarPosition: isDesktop ? 'left' : 'bottom',
          sceneStyle: styles.mainContentArea,
        }}
      >
        <Tab.Screen name="HomeTab" component={SafeHomeScreen} />
        <Tab.Screen name="MapTab" children={renderMapScreen} />
        <Tab.Screen name="ReportsTab" component={SafeIncidentReportScreen} />
        <Tab.Screen name="SafetyTab" component={SafeHeatmapScreen} />
        <Tab.Screen name="ProfileTab" component={SafeProfileScreen} />
      </Tab.Navigator>
    </View>
  );
};

const styles = StyleSheet.create({
  shellContainer: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: Theme.colors.canvas,
  },
  mainContentArea: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: Theme.colors.canvas,
  },
  mobileDockContainer: {
    position: 'absolute',
    bottom: 12,
    left: 16,
    right: 16,
    alignItems: 'center',
    zIndex: 100,
  },
  mobileDock: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(8, 12, 21, 0.94)',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: Theme.radii.full,
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    shadowColor: '#080C15',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
    elevation: 8,
  },
  dockItem: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeDockItem: {
    backgroundColor: 'rgba(13, 148, 136, 0.18)',
    borderWidth: 1,
    borderColor: 'rgba(13, 148, 136, 0.4)',
  },
});

export default MainTabNavigator;
