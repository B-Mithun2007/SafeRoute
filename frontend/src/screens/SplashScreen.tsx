/**
 * SplashScreen
 * Displays SafeRoute Obsidian & Lumina branding, logo pulse, and handles initial route transition.
 */
import React, { useEffect } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import { Config } from '../constants/config';
import { useAuth } from '../context/AuthContext';

export const SplashScreen = ({ navigation }: any) => {
  const { isAuthenticated, isLoading } = useAuth();

  useEffect(() => {
    if (isLoading) return;

    const timer = setTimeout(() => {
      if (isAuthenticated) {
        navigation.replace('Main');
      } else {
        navigation.replace('Onboarding');
      }
    }, 1600);

    return () => clearTimeout(timer);
  }, [isAuthenticated, isLoading, navigation]);

  return (
    <AtmosphericBackground variant="obsidian">
      <View style={styles.container}>
        <View style={styles.content}>
          {/* Brand Shield Logo with Lumina Ring */}
          <View style={styles.logoBadgeContainer}>
            <View style={styles.logoAura} />
            <View style={styles.logoBadge}>
              <Ionicons name="shield-half" size={54} color={Theme.colors.teal} />
            </View>
          </View>

          <View style={styles.titleRow}>
            <Text style={styles.brandTitle}>SafeRoute</Text>
            <View style={styles.proPill}>
              <Text style={styles.proPillText}>PRO</Text>
            </View>
          </View>
          <Text style={styles.tagline}>{Config.TAGLINE}</Text>

          <View style={styles.pillContainer}>
            <Ionicons name="hardware-chip-outline" size={13} color={Theme.colors.teal} style={{ marginRight: 6 }} />
            <Text style={styles.pillText}>GEOSPATIAL PEDESTRIAN INTELLIGENCE</Text>
          </View>
        </View>

        <View style={styles.footer}>
          <Text style={styles.versionText}>System Engine v{Config.VERSION} • Lumina Architecture</Text>
        </View>
      </View>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    padding: 24,
  },
  content: {
    alignItems: 'center',
  },
  logoBadgeContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  logoAura: {
    position: 'absolute',
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: 'rgba(13, 148, 136, 0.16)',
  },
  logoBadge: {
    width: 90,
    height: 90,
    borderRadius: Theme.radii.lg,
    backgroundColor: Theme.colors.obsidianElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: Theme.colors.tealBorder,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  brandTitle: {
    fontSize: 28,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.6,
  },
  proPill: {
    marginLeft: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Theme.radii.xs,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(13, 148, 136, 0.4)',
  },
  proPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 0.8,
  },
  tagline: {
    fontSize: 14,
    color: Theme.colors.textInverseSecondary,
    marginBottom: 20,
  },
  pillContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  pillText: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.textInverseMuted,
    letterSpacing: 0.8,
  },
  footer: {
    position: 'absolute',
    bottom: 32,
    alignItems: 'center',
  },
  versionText: {
    fontSize: 11,
    color: Theme.colors.textMuted,
    fontWeight: '500',
  },
});

export default SplashScreen;
