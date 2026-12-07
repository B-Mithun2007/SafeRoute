/**
 * RegisterScreen
 * Executive registration gateway with dual-mode dark glass styling,
 * phone number option, and instant account provisioning.
 */
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import InputField from '../components/InputField';
import CustomButton from '../components/CustomButton';
import { useAuth } from '../context/AuthContext';

export const RegisterScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { register } = useAuth();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [isLoading, setIsLoading] = useState(false);

  const validate = (): boolean => {
    const newErrors: Record<string, string> = {};

    if (!name.trim()) {
      newErrors.name = 'Full name is required';
    }

    if (!email.trim()) {
      newErrors.email = 'Email address is required';
    } else if (!/\S+@\S+\.\S+/.test(email.trim())) {
      newErrors.email = 'Enter a valid email address';
    }

    if (!password) {
      newErrors.password = 'Password is required';
    } else if (password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }

    if (password !== confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleRegister = async () => {
    if (isLoading) return;
    if (!validate()) return;

    setIsLoading(true);
    setErrors({});
    try {
      await register(name.trim(), email.trim(), password, phone.trim());
    } catch (err: any) {
      let errorMessage = 'Registration failed. Please try again.';

      if (err?.status === 409) {
        errorMessage = 'An account with this email already exists. Please sign in instead.';
      } else if (err?.isNetworkError) {
        errorMessage = 'Backend is unreachable. Please verify server status.';
      } else if (err?.message) {
        errorMessage = err.message;
      }

      setErrors({ general: errorMessage });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AtmosphericBackground variant="obsidian">
      <SafeAreaView style={styles.safeArea}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.keyboardView}
        >
          <ScrollView
            contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}
            keyboardShouldPersistTaps="handled"
          >
            {/* Register Card */}
            <View style={[styles.registerCard, isDesktop && styles.desktopRegisterCard, Theme.shadows.floating]}>
              {/* Brand Emblem */}
              <View style={styles.brandRow}>
                <View style={styles.logoBadge}>
                  <Ionicons name="shield-half" size={24} color={Theme.colors.teal} />
                </View>
                <View>
                  <View style={styles.titleRow}>
                    <Text style={styles.brandTitle}>SafeRoute</Text>
                    <View style={styles.proPill}>
                      <Text style={styles.proPillText}>PRO</Text>
                    </View>
                  </View>
                  <Text style={styles.brandTagline}>GEOSPATIAL SAFETY PLATFORM</Text>
                </View>
              </View>

              <Text style={styles.registerTitle}>Create Account</Text>
              <Text style={styles.registerSubtitle}>
                Join the verified pedestrian intelligence network with real-time hazard monitoring.
              </Text>

              {/* General Error Banner */}
              {errors.general && (
                <View style={styles.generalErrorBanner}>
                  <Ionicons name="alert-circle" size={16} color={Theme.colors.crimson} style={{ marginRight: 8 }} />
                  <Text style={styles.generalErrorText}>{errors.general}</Text>
                </View>
              )}

              {/* Fields */}
              <InputField
                label="FULL LEGAL NAME"
                placeholder="Jane Doe"
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (errors.name) setErrors((prev) => ({ ...prev, name: undefined as any }));
                }}
                iconName="person-outline"
                error={errors.name}
              />

              <InputField
                label="EMAIL ADDRESS"
                placeholder="name@organization.com"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined as any }));
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                iconName="mail-outline"
                error={errors.email}
              />

              <InputField
                label="PHONE NUMBER (FOR SOS DISPATCH)"
                placeholder="+1 (555) 000-0000"
                value={phone}
                onChangeText={setPhone}
                keyboardType="phone-pad"
                iconName="call-outline"
                hint="Used strictly to transmit verified alerts to designated contacts"
              />

              <InputField
                label="ACCOUNT PASSWORD"
                placeholder="Minimum 6 characters"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined as any }));
                }}
                isPassword
                iconName="lock-closed-outline"
                error={errors.password}
              />

              <InputField
                label="CONFIRM PASSWORD"
                placeholder="Repeat password"
                value={confirmPassword}
                onChangeText={(text) => {
                  setConfirmPassword(text);
                  if (errors.confirmPassword) setErrors((prev) => ({ ...prev, confirmPassword: undefined as any }));
                }}
                isPassword
                iconName="lock-closed-outline"
                error={errors.confirmPassword}
              />

              {/* Submit CTA */}
              <CustomButton
                title="Complete Registration"
                onPress={handleRegister}
                isLoading={isLoading}
                iconName="checkmark-circle-outline"
                size="large"
                variant="teal"
                style={styles.submitButton}
              />

              {/* Bottom Switcher */}
              <View style={styles.footerRow}>
                <Text style={styles.footerText}>Already have an account? </Text>
                <TouchableOpacity onPress={() => navigation.navigate('Login')} activeOpacity={0.7}>
                  <Text style={styles.loginLink}>Sign In</Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  keyboardView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  desktopScrollContent: {
    paddingVertical: 48,
  },
  registerCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 32,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  desktopRegisterCard: {
    padding: 36,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  logoBadge: {
    width: 44,
    height: 44,
    borderRadius: Theme.radii.md,
    backgroundColor: 'rgba(13, 148, 136, 0.12)',
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.5,
  },
  proPill: {
    marginLeft: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: Theme.radii.xs,
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
  },
  proPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 0.8,
  },
  brandTagline: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.textMuted,
    letterSpacing: 0.8,
    marginTop: 2,
  },
  registerTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  registerSubtitle: {
    fontSize: 13,
    color: Theme.colors.textSecondary,
    lineHeight: 19,
    marginBottom: 22,
  },
  generalErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.crimsonBg,
    borderRadius: Theme.radii.md,
    padding: 12,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: Theme.colors.crimsonBorder,
  },
  generalErrorText: {
    flex: 1,
    fontSize: 13,
    color: Theme.colors.crimson,
    fontWeight: '500',
  },
  submitButton: {
    width: '100%',
    marginTop: 8,
    marginBottom: 20,
  },
  footerRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
  },
  footerText: {
    fontSize: 13,
    color: Theme.colors.textSecondary,
  },
  loginLink: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
});

export default RegisterScreen;
