/**
 * IncidentCard Component
 * Displays community-reported safety hazards with severity indicators
 * and crisp typography in the Obsidian & Lumina design system.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import { IncidentReport, IncidentCategory, IncidentSeverity } from '../types/incident';

interface IncidentCardProps {
  incident: IncidentReport;
  onPress?: () => void;
}

export const IncidentCard: React.FC<IncidentCardProps> = ({ incident, onPress }) => {
  const getCategoryIcon = (category: IncidentCategory): keyof typeof Ionicons.glyphMap => {
    switch (category) {
      case 'poor_lighting':
        return 'flashlight';
      case 'harassment':
        return 'hand-left';
      case 'isolated_road':
        return 'walk';
      case 'suspicious_activity':
        return 'eye';
      case 'unsafe_crowd':
        return 'people';
      default:
        return 'alert-circle';
    }
  };

  const getSeverityStyle = (severity: IncidentSeverity) => {
    switch (severity) {
      case 'high':
        return {
          bg: Theme.colors.crimsonBg,
          text: Theme.colors.crimson,
          border: Theme.colors.crimsonBorder,
          label: 'CRITICAL',
        };
      case 'medium':
        return {
          bg: Theme.colors.amberBg,
          text: Theme.colors.amber,
          border: Theme.colors.amberBorder,
          label: 'CAUTION',
        };
      default:
        return {
          bg: Theme.colors.tealLight,
          text: Theme.colors.teal,
          border: Theme.colors.tealBorder,
          label: 'INFORMATIONAL',
        };
    }
  };

  const severityConfig = getSeverityStyle(incident.severity);

  const formatTimeAgo = (dateStr: string): string => {
    try {
      const diffMs = Date.now() - new Date(dateStr).getTime();
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      if (diffHours < 1) return 'Just now';
      if (diffHours === 1) return '1h ago';
      if (diffHours < 24) return `${diffHours}h ago`;
      const diffDays = Math.floor(diffHours / 24);
      return `${diffDays}d ago`;
    } catch {
      return 'Recent';
    }
  };

  const formatCategoryName = (cat: string) => {
    return cat
      .split('_')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  };

  return (
    <TouchableOpacity
      activeOpacity={onPress ? 0.82 : 1}
      onPress={onPress}
      style={[styles.card, Theme.shadows.soft]}
    >
      <View style={styles.topRow}>
        <View style={styles.categoryBadge}>
          <View style={styles.iconBox}>
            <Ionicons
              name={getCategoryIcon(incident.category)}
              size={14}
              color={severityConfig.text}
            />
          </View>
          <Text style={styles.categoryText}>{formatCategoryName(incident.category)}</Text>
        </View>

        <View style={[styles.severityPill, { backgroundColor: severityConfig.bg, borderColor: severityConfig.border }]}>
          <Text style={[styles.severityText, { color: severityConfig.text }]}>
            {severityConfig.label}
          </Text>
        </View>
      </View>

      <Text style={styles.description} numberOfLines={2}>
        {incident.description}
      </Text>

      <View style={styles.metaRow}>
        <View style={styles.locationGroup}>
          <Ionicons name="location-outline" size={13} color={Theme.colors.textMuted} style={{ marginRight: 4 }} />
          <Text style={styles.locationText} numberOfLines={1}>
            {incident.locationName || `${incident.latitude.toFixed(3)}, ${incident.longitude.toFixed(3)}`}
          </Text>
        </View>

        <View style={styles.timeGroup}>
          <Ionicons name="time-outline" size={12} color={Theme.colors.textMuted} style={{ marginRight: 3 }} />
          <Text style={styles.timeText}>{formatTimeAgo(incident.reportedAt)}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    marginBottom: 10,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  categoryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBox: {
    width: 24,
    height: 24,
    borderRadius: Theme.radii.xs,
    backgroundColor: Theme.colors.canvasSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 8,
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  severityPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
  },
  severityText: {
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  description: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    lineHeight: 18,
    marginBottom: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
  },
  locationGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  locationText: {
    fontSize: 11,
    color: Theme.colors.textMuted,
  },
  timeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeText: {
    fontSize: 11,
    color: Theme.colors.textMuted,
    fontWeight: '500',
  },
});

export default IncidentCard;
