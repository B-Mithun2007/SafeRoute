/**
 * SafeRoute-AI Main Application Component
 * Initializes global context providers, root navigation container,
 * and web URL linking for reliable browser back/forward support.
 */
import React from 'react';
import { LinkingOptions, NavigationContainer } from '@react-navigation/native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { AuthProvider } from './src/context/AuthContext';
import { LocationProvider } from './src/context/LocationContext';
import { PreferencesProvider } from './src/context/PreferencesContext';
import AppNavigator from './src/navigation/AppNavigator';
import { RootStackParamList } from './src/types/navigation';

const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['http://localhost:8081', 'http://127.0.0.1:8081', 'saferoute://'],
  config: {
    screens: {
      Splash: 'splash',
      Onboarding: 'onboarding',
      Auth: {
        path: 'auth',
        screens: {
          Login: 'login',
          Register: 'register',
          ForgotPassword: 'forgot-password',
        },
      },
      Main: {
        path: '',
        screens: {
          HomeTab: 'command-center',
          MapTab: 'spatial-navigator',
          ReportsTab: 'hazard-dispatch',
          SafetyTab: 'threat-heatmap',
          ProfileTab: 'security-profile',
        },
      },
      LocationSearch: 'search',
      RouteComparison: 'routes/compare',
      MapDetail: 'navigator/detail',
      IncidentReport: 'report/new',
      Preferences: 'preferences',
      SOS: 'sos',
      SafetyHeatmap: 'heatmap',
    },
  },
};

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <LocationProvider>
          <PreferencesProvider>
            <NavigationContainer linking={linking}>
              <StatusBar style="dark" />
              <AppNavigator />
            </NavigationContainer>
          </PreferencesProvider>
        </LocationProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
