/**
 * RouteCard Component
 * Displays route comparison metrics: duration, distance, safety score, lighting, and hazards
 * with clean executive Obsidian & Lumina micro-surfaces.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import SafetyBadge from './SafetyBadge';
import { RouteOption } from '../types/route';

interface RouteCardProps {
  route: RouteOption;
  isSelected: boolean;
  onSelect: () => void;
  onNavigateDetail?: () => void;
}

export const RouteCard: React.FC<RouteCardProps> = ({
  route,
  isSelected,
  onSelect,
  onNavigateDetail,
}) => {
  const durationMinutes = Math.round(route.durationSeconds / 60);
  const distanceKm = (route.distanceMeters / 1000).toFixed(1);

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      onPress={onSelect}
      style={[
        styles.card,
        isSelected && styles.selectedCard,
        Theme.shadows.card,
      ]}
    >
      {/* Top Banner / Title */}
      <View style={styles.headerRow}>
        <View style={styles.titleGroup}>
          <Text style={[styles.routeName, isSelected && styles.selectedRouteName]}>
            {route.name}
          </Text>
          {route.highlightPill && (
            <View style={[styles.highlightBadge, isSelected && styles.selectedHighlightBadge]}>
              <Text style={[styles.highlightText, isSelected && styles.selectedHighlightText]}>
                {route.highlightPill}
              </Text>
            </View>
          )}
        </View>

        {/* Radio Indicator */}
        <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
          {isSelected && <View style={styles.radioInner} />}
        </View>
      </View>

      {/* Safety Score & Category */}
      <View style={styles.badgeRow}>
        <SafetyBadge score={route.safetyScore} riskLevel={route.riskLevel} size="medium" />
        {!route.isBackendGenerated && (
          <Text style={styles.sampleTag}>Simulated Corridor</Text>
        )}
      </View>

      <Text style={styles.description}>{route.description}</Text>

      {/* Metric Pills Grid */}
      <View style={styles.statsRow}>
        <View style={styles.statItem}>
          <Ionicons name="time-outline" size={15} color={Theme.colors.teal} />
          <Text style={styles.statValue}>{durationMinutes} min</Text>
          <Text style={styles.statLabel}>Est. Duration</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Ionicons name="walk-outline" size={15} color={Theme.colors.cyan} />
          <Text style={styles.statValue}>{distanceKm} km</Text>
          <Text style={styles.statLabel}>Distance</Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Ionicons name="sunny-outline" size={15} color={Theme.colors.amber} />
          <Text style={styles.statValue}>
            {typeof route.wellLitPercentage === 'number' ? `${Math.round(route.wellLitPercentage)}%` : 'Unavailable'}
          </Text>
          <Text style={styles.statLabel}>
            {typeof route.wellLitPercentage === 'number' ? 'Illumination' : 'Lighting unavailable'}
          </Text>
        </View>

        <View style={styles.statDivider} />

        <View style={styles.statItem}>
          <Ionicons name="shield-outline" size={15} color={Theme.colors.emerald} />
          <Text style={styles.statValue}>
            {route.reportedConcernsCount === 0 ? 'Clear' : `${route.reportedConcernsCount} hazards`}
          </Text>
          <Text style={styles.statLabel}>Reported Risk</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 18,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
  },
  selectedCard: {
    borderColor: Theme.colors.teal,
    backgroundColor: '#FAFEFD',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  routeName: {
    fontSize: 15,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.2,
  },
  selectedRouteName: {
    color: Theme.colors.tealDark,
  },
  highlightBadge: {
    marginLeft: 8,
    backgroundColor: Theme.colors.canvasSubtle,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  selectedHighlightBadge: {
    backgroundColor: Theme.colors.tealLight,
    borderColor: Theme.colors.tealBorder,
  },
  highlightText: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.textSecondary,
    letterSpacing: 0.5,
  },
  selectedHighlightText: {
    color: Theme.colors.tealDark,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 10,
  },
  radioOuterSelected: {
    borderColor: Theme.colors.teal,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Theme.colors.teal,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  sampleTag: {
    fontSize: 10,
    fontWeight: '600',
    color: Theme.colors.textMuted,
    marginLeft: 8,
    fontStyle: 'italic',
  },
  description: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    lineHeight: 18,
    marginBottom: 14,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Theme.colors.canvasSubtle,
    borderRadius: Theme.radii.md,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 3,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: Theme.colors.textMuted,
    marginTop: 1,
  },
  statDivider: {
    width: 1,
    height: 24,
    backgroundColor: Theme.colors.borderLight,
  },
});

export default RouteCard;
