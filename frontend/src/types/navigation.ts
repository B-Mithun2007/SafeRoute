/**
 * Type definitions for React Navigation Stacks and Tab Navigators.
 */
import { NavigatorScreenParams } from '@react-navigation/native';
import { LocationPoint, RouteOption } from './route';

export type RootStackParamList = {
  Splash: undefined;
  Onboarding: undefined;
  Auth: NavigatorScreenParams<AuthStackParamList>;
  Main: NavigatorScreenParams<MainTabParamList>;
  LocationSearch: {
    target: 'origin' | 'destination';
    currentOrigin?: LocationPoint;
    currentDestination?: LocationPoint;
    returnScreen?: 'MapDetail' | 'MapTab' | 'RouteComparison';
  };
  RouteComparison: {
    origin: LocationPoint;
    destination: LocationPoint;
  };
  MapDetail: {
    selectedRoute?: RouteOption;
    origin?: LocationPoint;
    destination?: LocationPoint;
    routes?: RouteOption[];
    mode?: 'navigate' | 'pick_report_location';
  };
  IncidentReport: {
    prefillLocation?: LocationPoint;
    pickedLocation?: LocationPoint;
  };
  Preferences: undefined;
  SOS: undefined;
  SafetyHeatmap: undefined;
};

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
  ForgotPassword: undefined;
};

export type MainTabParamList = {
  HomeTab: undefined;
  MapTab: {
    selectedRoute?: RouteOption;
    origin?: LocationPoint;
    destination?: LocationPoint;
    routes?: RouteOption[];
    mode?: 'navigate' | 'pick_report_location';
  } | undefined;
  ReportsTab: {
    prefillLocation?: LocationPoint;
    pickedLocation?: LocationPoint;
  } | undefined;
  SafetyTab: undefined;
  ProfileTab: undefined;
};
