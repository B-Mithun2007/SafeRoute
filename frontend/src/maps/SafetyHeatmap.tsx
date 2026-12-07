/**
 * SafetyHeatmap Component
 * Enterprise GIS Legend explaining corridor ratings, facility markers
 * (Police [P], 24/7 Pharmacy [Rx], Medical [+]), data provenance, and coverage limits.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';

interface SafetyHeatmapProps {
  showDisclaimer?: boolean;
  showFacilityMarkers?: boolean;
  compact?: boolean;
}

export const SafetyHeatmapLegend: React.FC<SafetyHeatmapProps> = ({
  showDisclaimer = true,
  showFacilityMarkers = true,
  compact = false,
}) => {
  return (
    <View style={[styles.container, compact && styles.compactContainer]}>
      <View style={styles.headerRow}>
        <Ionicons name="layers-outline" size={14} color={Theme.colors.teal} style={{ marginRight: 6 }} />
        <Text style={styles.title}>GIS Layer & Data Provenance Legend</Text>
      </View>

      <View style={styles.legendGrid}>
        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: Theme.colors.emerald }]} />
          <Text style={styles.legendText}>Higher Indicator (75–100)</Text>
        </View>

        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: Theme.colors.amber }]} />
          <Text style={styles.legendText}>Moderate Caution (50–74)</Text>
        </View>

        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: Theme.colors.crimson }]} />
          <Text style={styles.legendText}>Elevated Reports / Risk (&lt;50)</Text>
        </View>

        <View style={styles.legendItem}>
          <View style={[styles.dot, { backgroundColor: '#94A3B8', borderWidth: 1, borderColor: '#64748B' }]} />
          <Text style={styles.legendText}>Unmapped (Unknown Data)</Text>
        </View>
      </View>

      {showFacilityMarkers && (
        <View style={styles.markerRow}>
          <View style={styles.markerTag}>
            <View style={[styles.symbolBadge, { backgroundColor: Theme.colors.cyan }]}>
              <Text style={styles.symbolText}>P</Text>
            </View>
            <Text style={styles.markerTagText}>Police</Text>
          </View>
          <View style={styles.markerTag}>
            <View style={[styles.symbolBadge, { backgroundColor: Theme.colors.teal }]}>
              <Text style={styles.symbolText}>Rx</Text>
            </View>
            <Text style={styles.markerTagText}>Pharmacy (24/7)</Text>
          </View>
          <View style={styles.markerTag}>
            <View style={[styles.symbolBadge, { backgroundColor: Theme.colors.emerald }]}>
              <Text style={styles.symbolText}>+</Text>
            </View>
            <Text style={styles.markerTagText}>Hospital</Text>
          </View>
          <View style={styles.markerTag}>
            <View style={[styles.dot, { backgroundColor: Theme.colors.amber, borderWidth: 1.5, borderColor: '#FDE68A' }]} />
            <Text style={styles.markerTagText}>Synthetic Demo Pin</Text>
          </View>
        </View>
      )}

      {showDisclaimer && (
        <View style={styles.disclaimerContainer}>
          <Ionicons name="information-circle-outline" size={14} color={Theme.colors.textSecondary} />
          <Text style={styles.disclaimerText}>
            Verified reports, community submissions, official state aggregates, and synthetic demo records are strictly separated. Unmapped streets indicate missing coverage — never guaranteed safety.
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.md,
    padding: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  compactContainer: {
    padding: 10,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  legendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 8,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    marginRight: 5,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textSecondary,
  },
  markerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    marginBottom: 8,
  },
  markerTag: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  symbolBadge: {
    minWidth: 16,
    height: 16,
    paddingHorizontal: 3,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 5,
  },
  symbolText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '800',
  },
  markerTagText: {
    fontSize: 10,
    fontWeight: '600',
    color: Theme.colors.textMuted,
  },
  disclaimerContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Theme.colors.canvasSubtle,
    padding: 8,
    borderRadius: Theme.radii.sm,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  disclaimerText: {
    fontSize: 10,
    color: Theme.colors.textSecondary,
    marginLeft: 6,
    flex: 1,
    lineHeight: 14,
  },
});

export default SafetyHeatmapLegend;
