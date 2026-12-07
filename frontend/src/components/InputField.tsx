/**
 * InputField Component
 * Modern high-precision input field with clear focus states,
 * calibrated icon slots, and robust validation feedback.
 */
import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  TextInputProps,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';

interface InputFieldProps extends TextInputProps {
  label?: string;
  error?: string;
  hint?: string;
  iconName?: keyof typeof Ionicons.glyphMap;
  isPassword?: boolean;
  containerStyle?: ViewStyle;
}

export const InputField: React.FC<InputFieldProps> = ({
  label,
  error,
  hint,
  iconName,
  isPassword = false,
  containerStyle,
  ...inputProps
}) => {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [isFocused, setIsFocused] = useState(false);

  return (
    <View style={[styles.container, containerStyle]}>
      {label && <Text style={styles.label}>{label}</Text>}
      <View
        style={[
          styles.inputWrapper,
          isFocused && styles.focusedWrapper,
          error ? styles.errorWrapper : null,
        ]}
      >
        {iconName && (
          <Ionicons
            name={iconName}
            size={18}
            color={error ? Theme.colors.crimson : isFocused ? Theme.colors.teal : Theme.colors.textMuted}
            style={styles.leftIcon}
          />
        )}
        <TextInput
          placeholderTextColor={Theme.colors.textTertiary}
          secureTextEntry={isPassword && !isPasswordVisible}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          style={styles.textInput}
          {...inputProps}
        />
        {isPassword && (
          <TouchableOpacity
            onPress={() => setIsPasswordVisible(!isPasswordVisible)}
            style={styles.rightIconButton}
            activeOpacity={0.7}
          >
            <Ionicons
              name={isPasswordVisible ? 'eye-off-outline' : 'eye-outline'}
              size={18}
              color={Theme.colors.textMuted}
            />
          </TouchableOpacity>
        )}
      </View>
      {error ? (
        <View style={styles.feedbackRow}>
          <Ionicons name="alert-circle" size={13} color={Theme.colors.crimson} style={{ marginRight: 4 }} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  label: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginBottom: 6,
    letterSpacing: -0.1,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 12,
    minHeight: 46,
  },
  focusedWrapper: {
    borderColor: Theme.colors.teal,
    backgroundColor: '#FFFFFF',
    shadowColor: Theme.colors.teal,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
  },
  errorWrapper: {
    borderColor: Theme.colors.crimson,
    backgroundColor: Theme.colors.crimsonBg,
  },
  leftIcon: {
    marginRight: 8,
  },
  textInput: {
    flex: 1,
    fontSize: 14,
    color: Theme.colors.textPrimary,
    paddingVertical: 10,
  },
  rightIconButton: {
    padding: 6,
  },
  feedbackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 5,
  },
  errorText: {
    fontSize: 12,
    color: Theme.colors.crimson,
    fontWeight: '500',
  },
  hintText: {
    fontSize: 11,
    color: Theme.colors.textMuted,
    marginTop: 4,
  },
});

export default InputField;
