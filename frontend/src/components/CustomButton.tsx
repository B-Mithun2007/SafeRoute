/**
 * CustomButton Component
 * Modern high-precision button with calibrated variants,
 * active micro-interaction feedback, and accessible focus states.
 */
import React from 'react';
import {
  TouchableOpacity,
  Text,
  StyleSheet,
  ActivityIndicator,
  ViewStyle,
  TextStyle,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';

interface CustomButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost' | 'teal' | 'obsidian';
  size?: 'small' | 'medium' | 'large';
  isLoading?: boolean;
  disabled?: boolean;
  iconName?: keyof typeof Ionicons.glyphMap;
  iconPosition?: 'left' | 'right';
  style?: ViewStyle;
  textStyle?: TextStyle;
}

export const CustomButton: React.FC<CustomButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  size = 'medium',
  isLoading = false,
  disabled = false,
  iconName,
  iconPosition = 'left',
  style,
  textStyle,
}) => {
  const getVariantStyles = () => {
    switch (variant) {
      case 'primary':
      case 'teal':
        return {
          button: {
            backgroundColor: Theme.colors.teal,
            borderWidth: 1,
            borderColor: Theme.colors.tealDark,
          },
          text: { color: '#FFFFFF' },
          spinner: '#FFFFFF',
        };
      case 'obsidian':
        return {
          button: {
            backgroundColor: Theme.colors.obsidian,
            borderWidth: 1,
            borderColor: Theme.colors.obsidianBorder,
          },
          text: { color: '#FFFFFF' },
          spinner: '#FFFFFF',
        };
      case 'secondary':
        return {
          button: {
            backgroundColor: Theme.colors.canvasSubtle,
            borderWidth: 1,
            borderColor: Theme.colors.borderCard,
          },
          text: { color: Theme.colors.textPrimary },
          spinner: Theme.colors.textPrimary,
        };
      case 'outline':
        return {
          button: {
            backgroundColor: 'transparent',
            borderWidth: 1.5,
            borderColor: Theme.colors.borderCard,
          },
          text: { color: Theme.colors.textPrimary },
          spinner: Theme.colors.textPrimary,
        };
      case 'danger':
        return {
          button: {
            backgroundColor: Theme.colors.crimson,
            borderWidth: 1,
            borderColor: 'rgba(255, 255, 255, 0.2)',
          },
          text: { color: '#FFFFFF' },
          spinner: '#FFFFFF',
        };
      case 'ghost':
        return {
          button: { backgroundColor: 'transparent' },
          text: { color: Theme.colors.textSecondary },
          spinner: Theme.colors.textSecondary,
        };
    }
  };

  const getSizeStyles = () => {
    switch (size) {
      case 'small':
        return {
          button: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: Theme.radii.sm },
          text: { fontSize: 12, fontWeight: '600' as const },
          iconSize: 15,
        };
      case 'large':
        return {
          button: { paddingVertical: 14, paddingHorizontal: 22, borderRadius: Theme.radii.md },
          text: { fontSize: 15, fontWeight: '700' as const, letterSpacing: -0.2 },
          iconSize: 20,
        };
      case 'medium':
      default:
        return {
          button: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: Theme.radii.md },
          text: { fontSize: 13, fontWeight: '600' as const },
          iconSize: 17,
        };
    }
  };

  const variantStyle = getVariantStyles();
  const sizeStyle = getSizeStyles();

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      onPress={onPress}
      disabled={disabled || isLoading}
      style={[
        styles.baseButton,
        variantStyle.button,
        sizeStyle.button,
        disabled && styles.disabledButton,
        style,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator size="small" color={variantStyle.spinner} />
      ) : (
        <View style={styles.contentRow}>
          {iconName && iconPosition === 'left' && (
            <Ionicons
              name={iconName}
              size={sizeStyle.iconSize}
              color={variantStyle.text.color}
              style={{ marginRight: 6 }}
            />
          )}
          <Text style={[styles.baseText, variantStyle.text, sizeStyle.text, textStyle]}>
            {title}
          </Text>
          {iconName && iconPosition === 'right' && (
            <Ionicons
              name={iconName}
              size={sizeStyle.iconSize}
              color={variantStyle.text.color}
              style={{ marginLeft: 6 }}
            />
          )}
        </View>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  baseButton: {
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  baseText: {
    textAlign: 'center',
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: {
    opacity: 0.5,
  },
});

export default CustomButton;
