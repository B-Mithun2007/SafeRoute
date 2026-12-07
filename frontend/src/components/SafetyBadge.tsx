/**
 * SafetyBadge Component
 * Precision geospatial safety indicator pill and score badge.
 */
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import { RiskLevel } from '../types/route';

interface SafetyBadgeProps {
  score?: number | null;
  riskLevel?: RiskLevel;
  size?: 'small' | 'medium' | 'large';
  showIcon?: boolean;
}

export const SafetyBadge: React.FC<SafetyBadgeProps> = ({
  score,
  riskLevel = 'UNKNOWN',
  size = 'medium',
  showIcon = true,
}) => {
  const getBadgeConfig = () => {
    switch (riskLevel) {
      case 'LOW_RISK':
        return {
          bg: Theme.colors.emeraldBg,
          border: Theme.colors.emeraldBorder,
          text: Theme.colors.emerald,
          label: 'Optimal Corridor',
          icon: 'shield-checkmark' as const,
        };
      case 'MODERATE_RISK':
        return {
          bg: Theme.colors.amberBg,
          border: Theme.colors.amberBorder,
          text: Theme.colors.amber,
          label: 'Caution Required',
          icon: 'alert-circle' as const,
        };
      case 'HIGH_RISK':
        return {
          bg: Theme.colors.crimsonBg,
          border: Theme.colors.crimsonBorder,
          text: Theme.colors.crimson,
          label: 'High Hazard Zone',
          icon: 'warning' as const,
        };
      default:
        return {
          bg: Theme.colors.canvasSubtle,
          border: Theme.colors.borderCard,
          text: Theme.colors.textMuted,
          label: 'Safety data unavailable',
          icon: 'help-circle' as const,
        };
    }
  };

  const config = getBadgeConfig();
  const isSmall = size === 'small';
  const isLarge = size === 'large';

  return (
    <View
      style={[
        styles.badge,
        {
          backgroundColor: config.bg,
          borderColor: config.border,
          paddingVertical: isSmall ? 3 : isLarge ? 6 : 4,
          paddingHorizontal: isSmall ? 8 : isLarge ? 12 : 10,
        },
      ]}
    >
      {showIcon && (
        <Ionicons
          name={config.icon}
          size={isSmall ? 12 : isLarge ? 16 : 14}
          color={config.text}
          style={styles.icon}
        />
      )}
      <Text
        style={[
          styles.labelText,
          {
            color: config.text,
            fontSize: isSmall ? 10 : isLarge ? 13 : 11,
          },
        ]}
      >
        {config.label}
      </Text>
      {typeof score === 'number' && riskLevel !== 'UNKNOWN' && (
        <View style={[styles.scorePill, { backgroundColor: config.border }]}>
          <Text
            style={[
              styles.scoreText,
              {
                color: config.text,
                fontSize: isSmall ? 10 : isLarge ? 12 : 11,
              },
            ]}
          >
            {Math.round(score)}
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Theme.radii.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  icon: {
    marginRight: 5,
  },
  labelText: {
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  scorePill: {
    marginLeft: 6,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: Theme.radii.full,
  },
  scoreText: {
    fontWeight: '800',
  },
});

export default SafetyBadge;
