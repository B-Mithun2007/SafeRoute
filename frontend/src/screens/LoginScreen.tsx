/**
 * LoginScreen
 * Executive authentication gateway with dual-mode dark glass styling,
 * real-time validation, and protected session creation.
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

export const LoginScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; general?: string }>({});
  const [isLoading, setIsLoading] = useState(false);

  const validate = (): boolean => {
    const newErrors: { email?: string; password?: string } = {};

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

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleLogin = async () => {
    if (isLoading) return;
    if (!validate()) return;

    setIsLoading(true);
    setErrors({});
    try {
      await login(email.trim(), password);
    } catch (err: any) {
      let errorMessage = 'Login failed. Please verify your credentials or server connectivity.';

      if (err?.status === 401) {
        errorMessage = 'Incorrect email or password. Please verify your credentials.';
      } else if (err?.status === 404) {
        errorMessage = 'Authentication endpoint not found. Please ensure backend is active.';
      } else if (err?.isNetworkError) {
        errorMessage = 'Backend is unreachable. Please verify network connection.';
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
            {/* Authenticated Portal Container */}
            <View style={[styles.loginCard, isDesktop && styles.desktopLoginCard, Theme.shadows.floating]}>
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

              <Text style={styles.loginTitle}>Welcome Back</Text>
              <Text style={styles.loginSubtitle}>
                Access real-time navigation telemetry, hazard alerts, and emergency dispatch.
              </Text>

              {/* General Error Banner */}
              {errors.general && (
                <View style={styles.generalErrorBanner}>
                  <Ionicons name="alert-circle" size={16} color={Theme.colors.crimson} style={{ marginRight: 8 }} />
                  <Text style={styles.generalErrorText}>{errors.general}</Text>
                </View>
              )}

              {/* Credentials Fields */}
              <InputField
                label="VERIFIED EMAIL"
                placeholder="name@organization.com"
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                }}
                keyboardType="email-address"
                autoCapitalize="none"
                iconName="mail-outline"
                error={errors.email}
              />

              <InputField
                label="ACCOUNT PASSWORD"
                placeholder="Enter password"
                value={password}
                onChangeText={(text) => {
                  setPassword(text);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
                isPassword
                iconName="lock-closed-outline"
                error={errors.password}
              />

              {/* Forgot Password */}
              <TouchableOpacity
                onPress={() => navigation.navigate('ForgotPassword')}
                style={styles.forgotPasswordTouch}
                activeOpacity={0.7}
              >
                <Text style={styles.forgotPasswordText}>Forgot credentials?</Text>
              </TouchableOpacity>

              {/* Submit CTA */}
              <CustomButton
                title="Authenticate & Launch"
                onPress={handleLogin}
                isLoading={isLoading}
                iconName="log-in-outline"
                size="large"
                variant="teal"
                style={styles.loginButton}
              />

              {/* Bottom Switcher */}
              <View style={styles.footerRow}>
                <Text style={styles.footerText}>New to SafeRoute? </Text>
                <TouchableOpacity onPress={() => navigation.navigate('Register')} activeOpacity={0.7}>
                  <Text style={styles.registerLink}>Create Account</Text>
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
  loginCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 32,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  desktopLoginCard: {
    padding: 36,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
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
  loginTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  loginSubtitle: {
    fontSize: 13,
    color: Theme.colors.textSecondary,
    lineHeight: 19,
    marginBottom: 24,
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
  forgotPasswordTouch: {
    alignSelf: 'flex-end',
    marginBottom: 20,
    marginTop: -4,
  },
  forgotPasswordText: {
    fontSize: 12,
    color: Theme.colors.teal,
    fontWeight: '600',
  },
  loginButton: {
    width: '100%',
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
  registerLink: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
});

export default LoginScreen;
