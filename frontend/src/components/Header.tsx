/**
 * Header Component
 * Premium executive top bar with crisp typography, back navigation,
 * status chip indicators, and contextual action triggers.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';

interface HeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  onBackPress?: () => void;
  badge?: string;
  badgeType?: 'safe' | 'caution' | 'neutral';
  rightAction?: {
    icon: keyof typeof Ionicons.glyphMap;
    onPress: () => void;
    color?: string;
    label?: string;
  };
}

export const Header: React.FC<HeaderProps> = ({
  title,
  subtitle,
  showBack = false,
  onBackPress,
  badge,
  badgeType = 'neutral',
  rightAction,
}) => {
  const getBadgeStyle = () => {
    switch (badgeType) {
      case 'safe':
        return { bg: Theme.colors.emeraldBg, border: Theme.colors.emeraldBorder, text: Theme.colors.emerald };
      case 'caution':
        return { bg: Theme.colors.amberBg, border: Theme.colors.amberBorder, text: Theme.colors.amber };
      default:
        return { bg: Theme.colors.canvasSubtle, border: Theme.colors.borderCard, text: Theme.colors.textSecondary };
    }
  };

  const badgeStyle = getBadgeStyle();

  return (
    <View style={styles.container}>
      <View style={styles.leftRow}>
        {showBack && onBackPress && (
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onBackPress}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={18} color={Theme.colors.textPrimary} />
          </TouchableOpacity>
        )}
        <View style={styles.textContainer}>
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>
              {title}
            </Text>
            {badge && (
              <View style={[styles.badgePill, { backgroundColor: badgeStyle.bg, borderColor: badgeStyle.border }]}>
                <Text style={[styles.badgeText, { color: badgeStyle.text }]}>{badge}</Text>
              </View>
            )}
          </View>
          {subtitle && (
            <Text style={styles.subtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          )}
        </View>
      </View>

      {rightAction && (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={rightAction.onPress}
          style={styles.rightButton}
        >
          <Ionicons
            name={rightAction.icon}
            size={18}
            color={rightAction.color || Theme.colors.teal}
          />
          {rightAction.label && (
            <Text style={[styles.rightActionLabel, { color: rightAction.color || Theme.colors.teal }]}>
              {rightAction.label}
            </Text>
          )}
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: Theme.colors.surfaceLight,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderLight,
  },
  leftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  backButton: {
    width: 36,
    height: 36,
    borderRadius: Theme.radii.sm,
    backgroundColor: Theme.colors.canvasSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  textContainer: {
    flex: 1,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.3,
  },
  badgePill: {
    marginLeft: 8,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    marginTop: 2,
  },
  rightButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Theme.radii.md,
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
  },
  rightActionLabel: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 6,
  },
});

export default Header;
