/**
 * OnboardingScreen
 * Executive introductory carousel showcasing intelligent safety routing,
 * real-time hazard dispatch, and 24/7 emergency response.
 */
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import CustomButton from '../components/CustomButton';

interface Slide {
  id: string;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle: string;
  badge: string;
  telemetry: string;
}

const SLIDES: Slide[] = [
  {
    id: '1',
    icon: 'navigate-circle',
    title: 'High-Precision Safety Routing',
    subtitle:
      'Unlike conventional maps prioritizing vehicle speed, SafeRoute-AI computes multi-factor pedestrian safety scores based on street lighting, verified pedestrian density, and municipal surveillance.',
    badge: 'AI SAFETY SCORING',
    telemetry: 'Continuous corridor safety index from 0 to 100',
  },
  {
    id: '2',
    icon: 'shield-half',
    title: 'Real-Time Hazard Intelligence',
    subtitle:
      'Crowdsourced hazard telemetry highlights dark passages, broken infrastructure, harassment hotspots, and deserted roads before you step into unverified terrain.',
    badge: 'LIVE HAZARD HEATMAPS',
    telemetry: 'Automated temporal risk adjustments for day vs dusk vs night',
  },
  {
    id: '3',
    icon: 'alert-circle',
    title: 'Hardware-Linked Emergency SOS',
    subtitle:
      'Instant emergency broadcast with dual-confirmation safeguards, high-accuracy GPS telemetry transmission, and automatic emergency contact notifications.',
    badge: '24/7 RAPID DISPATCH',
    telemetry: 'Zero-latency distress dispatch with encrypted location stream',
  },
];

export const OnboardingScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);

  const handleNext = () => {
    if (currentSlideIndex < SLIDES.length - 1) {
      setCurrentSlideIndex(currentSlideIndex + 1);
    } else {
      handleComplete();
    }
  };

  const handleComplete = () => {
    navigation.replace('Auth');
  };

  const slide = SLIDES[currentSlideIndex];
  const isLastSlide = currentSlideIndex === SLIDES.length - 1;

  return (
    <AtmosphericBackground variant="obsidian">
      <SafeAreaView style={styles.safeArea}>
        <View style={[styles.container, isDesktop && styles.desktopContainer]}>
          {/* Top Brand & Skip */}
          <View style={styles.headerRow}>
            <View style={styles.brandRow}>
              <View style={styles.logoBadge}>
                <Ionicons name="shield-half" size={20} color={Theme.colors.teal} />
              </View>
              <Text style={styles.brandName}>SafeRoute</Text>
              <View style={styles.proPill}>
                <Text style={styles.proPillText}>PRO</Text>
              </View>
            </View>
            {!isLastSlide ? (
              <TouchableOpacity onPress={handleComplete} style={styles.skipButton} activeOpacity={0.7}>
                <Text style={styles.skipText}>Skip</Text>
              </TouchableOpacity>
            ) : <View style={{ width: 40 }} />}
          </View>

          {/* Center Carousel Card */}
          <View style={[styles.carouselCard, isDesktop && styles.desktopCarouselCard, Theme.shadows.floating]}>
            {/* Category / Telemetry Badge */}
            <View style={styles.badgeRow}>
              <View style={styles.badgePill}>
                <Ionicons name="hardware-chip-outline" size={12} color={Theme.colors.teal} style={{ marginRight: 5 }} />
                <Text style={styles.badgeText}>{slide.badge}</Text>
              </View>
            </View>

            {/* Emblem Icon */}
            <View style={styles.emblemContainer}>
              <View style={styles.emblemGlow} />
              <View style={styles.emblemIconBox}>
                <Ionicons name={slide.icon} size={44} color={Theme.colors.teal} />
              </View>
            </View>

            {/* Slide Headings */}
            <Text style={styles.slideTitle}>{slide.title}</Text>
            <Text style={styles.slideSubtitle}>{slide.subtitle}</Text>

            {/* Telemetry pill */}
            <View style={styles.telemetryBox}>
              <Ionicons name="analytics" size={14} color={Theme.colors.cyan} style={{ marginRight: 6 }} />
              <Text style={styles.telemetryText}>{slide.telemetry}</Text>
            </View>
          </View>

          {/* Bottom Navigation & Dots */}
          <View style={[styles.bottomControlRow, isDesktop && styles.desktopBottomControl]}>
            {/* Step Indicators */}
            <View style={styles.dotsRow}>
              {SLIDES.map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.dot,
                    idx === currentSlideIndex ? styles.activeDot : null,
                  ]}
                />
              ))}
            </View>

            {/* Next / Launch CTA */}
            <CustomButton
              title={isLastSlide ? 'Get Started' : 'Next System'}
              onPress={handleNext}
              iconName={isLastSlide ? 'arrow-forward-circle' : 'chevron-forward'}
              iconPosition="right"
              variant="teal"
              size="large"
              style={styles.nextButton}
            />
          </View>
        </View>
      </SafeAreaView>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  container: {
    flex: 1,
    paddingHorizontal: 24,
    paddingVertical: 20,
    justifyContent: 'space-between',
    maxWidth: 600,
    alignSelf: 'center',
    width: '100%',
  },
  desktopContainer: {
    paddingVertical: 40,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoBadge: {
    width: 32,
    height: 32,
    borderRadius: Theme.radii.sm,
    backgroundColor: 'rgba(13, 148, 136, 0.12)',
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  brandName: {
    fontSize: 18,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: -0.4,
  },
  proPill: {
    marginLeft: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Theme.radii.xs,
    backgroundColor: 'rgba(13, 148, 136, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(13, 148, 136, 0.4)',
  },
  proPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 0.8,
  },
  skipButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: Theme.radii.full,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  skipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.textInverseMuted,
  },
  carouselCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.xl,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  desktopCarouselCard: {
    padding: 40,
  },
  badgeRow: {
    marginBottom: 24,
  },
  badgePill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.tealLight,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 1,
  },
  emblemContainer: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  emblemGlow: {
    position: 'absolute',
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: 'rgba(13, 148, 136, 0.15)',
  },
  emblemIconBox: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: Theme.colors.canvasSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  slideTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    textAlign: 'center',
    letterSpacing: -0.4,
    marginBottom: 10,
  },
  slideSubtitle: {
    fontSize: 13,
    color: Theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 20,
  },
  telemetryBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvasSubtle,
    borderRadius: Theme.radii.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  telemetryText: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.cyanDark,
  },
  bottomControlRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
  },
  desktopBottomControl: {
    marginTop: 32,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    marginRight: 6,
  },
  activeDot: {
    width: 22,
    borderRadius: 4,
    backgroundColor: Theme.colors.teal,
  },
  nextButton: {
    minWidth: 150,
  },
});

export default OnboardingScreen;
