/**
 * WorkspaceHeader Component
 * Unified, production-grade GIS workspace top bar used across all main desktop & mobile screens.
 * Supports functional back navigation, live GNSS status badge, operational mode tags,
 * and contextual right-side actions.
 */
import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';

export interface WorkspaceHeaderAction {
  label?: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  variant?: 'default' | 'teal' | 'obsidian' | 'danger';
  accessibilityLabel?: string;
}

interface WorkspaceHeaderProps {
  title: string;
  subtitle?: string;
  showBack?: boolean;
  backLabel?: string;
  onBackPress?: () => void;
  gnssStatus?: string;
  isGnssLocked?: boolean;
  statusBadge?: {
    label: string;
    tone: 'live' | 'demo' | 'caution' | 'danger' | 'neutral';
  };
  actions?: WorkspaceHeaderAction[];
  children?: React.ReactNode;
}

export const WorkspaceHeader: React.FC<WorkspaceHeaderProps> = ({
  title,
  subtitle,
  showBack = false,
  backLabel = 'Back',
  onBackPress,
  gnssStatus,
  isGnssLocked = true,
  statusBadge,
  actions = [],
  children,
}) => {
  const { width } = useWindowDimensions();
  const isCompact = width < 768;

  const getStatusColors = () => {
    switch (statusBadge?.tone) {
      case 'live':
        return { bg: Theme.colors.emeraldBg, border: Theme.colors.emeraldBorder, text: Theme.colors.emerald, dot: Theme.colors.emerald };
      case 'demo':
        return { bg: Theme.colors.cyanLight, border: '#BAE6FD', text: Theme.colors.cyanDark, dot: Theme.colors.cyan };
      case 'caution':
        return { bg: Theme.colors.amberBg, border: Theme.colors.amberBorder, text: Theme.colors.amber, dot: Theme.colors.amber };
      case 'danger':
        return { bg: Theme.colors.crimsonBg, border: Theme.colors.crimsonBorder, text: Theme.colors.crimson, dot: Theme.colors.crimson };
      default:
        return { bg: Theme.colors.canvasSubtle, border: Theme.colors.borderCard, text: Theme.colors.textSecondary, dot: Theme.colors.textMuted };
    }
  };

  const getActionStyle = (variant: WorkspaceHeaderAction['variant']) => {
    switch (variant) {
      case 'teal':
        return {
          container: { backgroundColor: Theme.colors.teal, borderColor: Theme.colors.tealDark },
          text: '#FFFFFF',
          icon: '#FFFFFF',
        };
      case 'obsidian':
        return {
          container: { backgroundColor: Theme.colors.obsidian, borderColor: Theme.colors.obsidianBorder },
          text: '#FFFFFF',
          icon: '#FFFFFF',
        };
      case 'danger':
        return {
          container: { backgroundColor: Theme.colors.crimson, borderColor: Theme.colors.sosRed },
          text: '#FFFFFF',
          icon: '#FFFFFF',
        };
      default:
        return {
          container: { backgroundColor: Theme.colors.canvasSubtle, borderColor: Theme.colors.borderCard },
          text: Theme.colors.textPrimary,
          icon: Theme.colors.textPrimary,
        };
    }
  };

  const badgeColors = getStatusColors();

  return (
    <View style={[styles.headerShell, isCompact && styles.compactHeaderShell]}>
      <View style={styles.mainRow}>
        {/* Left: Back Button + Title Block */}
        <View style={styles.leftBlock}>
          {showBack && onBackPress && (
            <TouchableOpacity
              onPress={onBackPress}
              activeOpacity={0.78}
              style={styles.backButton}
              accessibilityRole="button"
              accessibilityLabel="Go back to previous screen"
            >
              <Ionicons name="arrow-back" size={16} color={Theme.colors.textPrimary} />
              <Text style={styles.backButtonText}>{backLabel}</Text>
            </TouchableOpacity>
          )}

          <View style={styles.titleBlock}>
            <View style={styles.titleLine}>
              <Text style={[styles.title, isCompact && styles.compactTitle]} numberOfLines={1}>
                {title}
              </Text>
              {statusBadge && (
                <View
                  style={[
                    styles.statusPill,
                    { backgroundColor: badgeColors.bg, borderColor: badgeColors.border },
                  ]}
                >
                  <View style={[styles.statusDot, { backgroundColor: badgeColors.dot }]} />
                  <Text style={[styles.statusText, { color: badgeColors.text }]}>
                    {statusBadge.label}
                  </Text>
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

        {/* Right: GNSS Status & Actions */}
        <View style={styles.rightBlock}>
          {gnssStatus && !isCompact && (
            <View style={styles.gnssPill}>
              <View
                style={[
                  styles.gnssDot,
                  { backgroundColor: isGnssLocked ? Theme.colors.emerald : Theme.colors.amber },
                ]}
              />
              <Ionicons
                name="navigate-circle-outline"
                size={14}
                color={isGnssLocked ? Theme.colors.teal : Theme.colors.amber}
                style={{ marginRight: 5 }}
              />
              <Text style={styles.gnssText} numberOfLines={1}>
                {gnssStatus}
              </Text>
            </View>
          )}

          {actions.map((action, idx) => {
            const st = getActionStyle(action.variant);
            return (
              <TouchableOpacity
                key={`${action.icon}_${idx}`}
                onPress={action.onPress}
                activeOpacity={0.8}
                style={[styles.actionBtn, st.container]}
                accessibilityLabel={action.accessibilityLabel || action.label}
              >
                <Ionicons name={action.icon} size={16} color={st.icon} />
                {action.label && (!isCompact || actions.length <= 2) && (
                  <Text style={[styles.actionBtnText, { color: st.text }]}>
                    {action.label}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {children ? <View style={styles.bottomExtension}>{children}</View> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  headerShell: {
    backgroundColor: Theme.colors.surfaceLight,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderCard,
    paddingHorizontal: 24,
    paddingVertical: 14,
  },
  compactHeaderShell: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  leftBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  backButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvasSubtle,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Theme.radii.md,
    marginRight: 14,
  },
  backButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginLeft: 6,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  titleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  title: {
    fontSize: 19,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.4,
  },
  compactTitle: {
    fontSize: 16,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  statusText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  subtitle: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    marginTop: 2,
  },
  rightBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  gnssPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    borderRadius: Theme.radii.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
    maxWidth: 230,
  },
  gnssDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  gnssText: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textPrimary,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    gap: 6,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  bottomExtension: {
    marginTop: 12,
  },
});

export default WorkspaceHeader;
