/**
 * ProfileScreen (Security & Identity Management)
 * Enterprise two-column account & security management console:
 * - WorkspaceHeader with session verification indicator
 * - Left Column: Verified Account Card, JWT Session Telemetry, Device Alert Switches,
 *   and cross-platform Sign Out flow
 * - Right Column: Active Routing Safety Filters summary, Trusted Emergency Contacts,
 *   and Live Backend Health & Zero-Knowledge Privacy Disclosures
 */
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Alert,
  Switch,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import WorkspaceHeader from '../components/WorkspaceHeader';
import CustomButton from '../components/CustomButton';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import EmergencyService from '../services/emergencyService';
import HealthService, { HealthCheckResponse } from '../services/healthService';
import { Config } from '../constants/config';
import { EmergencyContact } from '../types/user';

export const ProfileScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isWideDesktop = width >= 1040;
  const isDesktop = width >= 768;

  const { user, token, logout } = useAuth();
  const { preferences } = usePreferences();

  const [pushNotifications, setPushNotifications] = useState(true);
  const [offlineDataCaching, setOfflineDataCaching] = useState(true);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [healthStatus, setHealthStatus] = useState<HealthCheckResponse | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  useEffect(() => {
    EmergencyService.getContacts().then(setContacts).catch(() => {});
    runHealthDiagnostic();
  }, []);

  const runHealthDiagnostic = async () => {
    setIsCheckingHealth(true);
    const res = await HealthService.check();
    setHealthStatus(res);
    setIsCheckingHealth(false);
  };

  const handleLogout = () => {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm('Are you sure you want to sign out of SafeRoute?')) {
        void logout();
      }
      return;
    }

    Alert.alert('Sign Out', 'Are you sure you want to sign out of SafeRoute?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: async () => {
          await logout();
        },
      },
    ]);
  };

  return (
    <AtmosphericBackground variant="canvas">
      <SafeAreaView style={styles.safeArea}>
        <WorkspaceHeader
          title="Security & Profile"
          subtitle="Authenticated identity, routing safeguards, and backend session telemetry"
          statusBadge={{
            label: token ? 'JWT SESSION ACTIVE' : 'NO ACTIVE SESSION',
            tone: token ? 'live' : 'caution',
          }}
          actions={[
            {
              label: 'Routing Filters',
              icon: 'options-outline',
              onPress: () => navigation.navigate('Preferences'),
            },
            {
              label: 'SOS Contacts',
              icon: 'alert-circle',
              variant: 'danger',
              onPress: () => navigation.navigate('SOS'),
            },
          ]}
        />

        <ScrollView contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}>
          <View style={[styles.workspaceGrid, isWideDesktop && styles.wideWorkspaceGrid]}>
            {/* LEFT COLUMN: Identity, Session & Device Controls */}
            <View style={[styles.col, isWideDesktop && styles.leftCol]}>
              {/* Verified Member Card */}
              <View style={[styles.panelCard, Theme.shadows.card]}>
                <View style={styles.userRow}>
                  <View style={styles.avatarCircle}>
                    <Text style={styles.avatarLetter}>
                      {user?.name ? user.name.charAt(0).toUpperCase() : 'U'}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.userName}>{user?.name || 'Verified Member'}</Text>
                    <Text style={styles.userEmail}>{user?.email || 'Not signed in'}</Text>
                    {user?.phone && (
                      <View style={styles.phoneRow}>
                        <Ionicons name="call-outline" size={12} color={Theme.colors.teal} />
                        <Text style={styles.userPhone}>{user.phone}</Text>
                      </View>
                    )}
                  </View>
                  <View style={styles.verifiedPill}>
                    <Ionicons name="shield-checkmark" size={13} color={Theme.colors.emerald} />
                    <Text style={styles.verifiedText}>ACTIVE</Text>
                  </View>
                </View>

                <View style={styles.sessionGrid}>
                  <View style={styles.sessionBox}>
                    <Text style={styles.sessionKey}>MEMBER ID</Text>
                    <Text style={styles.sessionVal} numberOfLines={1}>
                      {user?.id || 'Session Local'}
                    </Text>
                  </View>
                  <View style={styles.sessionBox}>
                    <Text style={styles.sessionKey}>TOKEN STORAGE</Text>
                    <Text style={styles.sessionVal}>
                      {Platform.OS === 'web' ? 'Web AsyncStorage' : 'SecureStore Vault'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Device Preferences */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <Text style={styles.sectionHeader}>DEVICE & ALERT SETTINGS</Text>

                <View style={styles.switchRow}>
                  <View style={styles.switchTexts}>
                    <Text style={styles.rowTitle}>Proximity Hazard Radar Alerts</Text>
                    <Text style={styles.rowSub}>
                      Warn when entering corridors with active safety reports
                    </Text>
                  </View>
                  <Switch
                    value={pushNotifications}
                    onValueChange={setPushNotifications}
                    trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.teal }}
                    thumbColor="#FFFFFF"
                  />
                </View>

                <View style={styles.divider} />

                <View style={styles.switchRow}>
                  <View style={styles.switchTexts}>
                    <Text style={styles.rowTitle}>Offline Route Caching</Text>
                    <Text style={styles.rowSub}>
                      Retain recent destination evaluations in persistent device storage
                    </Text>
                  </View>
                  <Switch
                    value={offlineDataCaching}
                    onValueChange={setOfflineDataCaching}
                    trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.teal }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>

              {/* Sign Out Action */}
              <TouchableOpacity
                style={[styles.logoutCard, Theme.shadows.soft]}
                onPress={handleLogout}
                activeOpacity={0.8}
              >
                <Ionicons name="log-out-outline" size={18} color={Theme.colors.crimson} />
                <Text style={styles.logoutText}>Sign Out of SafeRoute</Text>
              </TouchableOpacity>
            </View>

            {/* RIGHT COLUMN: Safety Routing Preferences, Contacts, Diagnostics */}
            <View style={[styles.col, isWideDesktop && styles.rightCol]}>
              {/* Active Routing Safety Profile */}
              <View style={[styles.panelCard, Theme.shadows.card]}>
                <View style={styles.cardHeaderRow}>
                  <View>
                    <Text style={styles.sectionHeader}>ACTIVE SAFETY ROUTING PROFILE</Text>
                    <Text style={styles.rowTitle}>
                      Mode:{' '}
                      {preferences.safetyPriority === 'safety_first'
                        ? 'Safety First (Strict)'
                        : preferences.safetyPriority === 'balanced'
                        ? 'Balanced Optimization'
                        : 'Shortest Duration'}
                    </Text>
                  </View>
                  <CustomButton
                    title="Configure"
                    size="small"
                    variant="secondary"
                    iconName="options-outline"
                    onPress={() => navigation.navigate('Preferences')}
                  />
                </View>

                <View style={styles.badgesWrap}>
                  <View style={[styles.prefChip, preferences.preferWellLit && styles.prefChipOn]}>
                    <Ionicons
                      name={preferences.preferWellLit ? 'checkmark-circle' : 'close-circle'}
                      size={13}
                      color={preferences.preferWellLit ? Theme.colors.emerald : Theme.colors.textMuted}
                    />
                    <Text style={styles.prefChipText}>Prioritize Street Lighting</Text>
                  </View>
                  <View style={[styles.prefChip, preferences.avoidIsolated && styles.prefChipOn]}>
                    <Ionicons
                      name={preferences.avoidIsolated ? 'checkmark-circle' : 'close-circle'}
                      size={13}
                      color={preferences.avoidIsolated ? Theme.colors.emerald : Theme.colors.textMuted}
                    />
                    <Text style={styles.prefChipText}>Bypass Isolated Roads</Text>
                  </View>
                  <View style={[styles.prefChip, preferences.preferPublicActivity && styles.prefChipOn]}>
                    <Ionicons
                      name={preferences.preferPublicActivity ? 'checkmark-circle' : 'close-circle'}
                      size={13}
                      color={preferences.preferPublicActivity ? Theme.colors.emerald : Theme.colors.textMuted}
                    />
                    <Text style={styles.prefChipText}>Public Transit Hubs</Text>
                  </View>
                  <View style={[styles.prefChip, preferences.avoidRecentIncidents && styles.prefChipOn]}>
                    <Ionicons
                      name={preferences.avoidRecentIncidents ? 'checkmark-circle' : 'close-circle'}
                      size={13}
                      color={preferences.avoidRecentIncidents ? Theme.colors.emerald : Theme.colors.textMuted}
                    />
                    <Text style={styles.prefChipText}>Avoid Recent Hazards</Text>
                  </View>
                </View>
              </View>

              {/* Emergency Contacts Summary */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <View style={styles.cardHeaderRow}>
                  <View>
                    <Text style={styles.sectionHeader}>TRUSTED EMERGENCY CONTACTS</Text>
                    <Text style={styles.rowTitle}>{contacts.length} Designated SOS Recipients</Text>
                  </View>
                  <CustomButton
                    title="Manage SOS"
                    size="small"
                    variant="danger"
                    iconName="alert-circle"
                    onPress={() => navigation.navigate('SOS')}
                  />
                </View>

                {contacts.map((c) => (
                  <View key={c.id} style={styles.contactRow}>
                    <View style={styles.contactAvatar}>
                      <Text style={styles.contactInitial}>{c.name.charAt(0)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactName}>{c.name}</Text>
                      <Text style={styles.contactMeta}>{c.phone} • {c.relationship}</Text>
                    </View>
                    {c.isPrimary && (
                      <View style={styles.primaryTag}>
                        <Text style={styles.primaryTagText}>PRIMARY</Text>
                      </View>
                    )}
                  </View>
                ))}
              </View>

              {/* Live Backend & Privacy Diagnostics */}
              <View style={[styles.panelCard, Theme.shadows.soft]}>
                <View style={styles.cardHeaderRow}>
                  <View>
                    <Text style={styles.sectionHeader}>BACKEND & PRIVACY DIAGNOSTICS</Text>
                    <Text style={styles.rowSub}>Target Host: {Config.API_BASE_URL}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={runHealthDiagnostic}
                    style={styles.diagBtn}
                    disabled={isCheckingHealth}
                  >
                    <Ionicons name="refresh" size={14} color={Theme.colors.teal} />
                    <Text style={styles.diagBtnText}>
                      {isCheckingHealth ? 'Pinging...' : 'Test API'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.diagBox}>
                  <View style={styles.diagRow}>
                    <Text style={styles.diagKey}>API Health Status</Text>
                    <Text
                      style={[
                        styles.diagVal,
                        { color: healthStatus?.isHealthy ? Theme.colors.emerald : Theme.colors.crimson },
                      ]}
                    >
                      {healthStatus
                        ? healthStatus.isHealthy
                          ? `Healthy (${healthStatus.service || 'FastAPI'})`
                          : `Unreachable (${healthStatus.httpStatus || 'Network'})`
                        : 'Checking...'}
                    </Text>
                  </View>
                  <View style={styles.diagRow}>
                    <Text style={styles.diagKey}>Anonymous Dispatch</Text>
                    <Text style={styles.diagVal}>Strips user identity from public feeds</Text>
                  </View>
                  <View style={styles.diagRow}>
                    <Text style={styles.diagKey}>App Version</Text>
                    <Text style={styles.diagVal}>SafeRoute v{Config.VERSION}</Text>
                  </View>
                </View>
              </View>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </AtmosphericBackground>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 80,
  },
  desktopScrollContent: {
    padding: 24,
    paddingBottom: 48,
  },
  workspaceGrid: {
    width: '100%',
    maxWidth: 1440,
    alignSelf: 'center',
    flexDirection: 'column',
    gap: 20,
  },
  wideWorkspaceGrid: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  col: {
    width: '100%',
    gap: 16,
  },
  leftCol: {
    flex: 0.95,
  },
  rightCol: {
    flex: 1.15,
  },
  panelCard: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 20,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: Theme.colors.obsidian,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    borderWidth: 2,
    borderColor: Theme.colors.teal,
  },
  avatarLetter: {
    fontSize: 22,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  userName: {
    fontSize: 17,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
  },
  userEmail: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    marginTop: 2,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    gap: 4,
  },
  userPhone: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.tealDark,
  },
  verifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.emeraldBg,
    borderWidth: 1,
    borderColor: Theme.colors.emeraldBorder,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Theme.radii.full,
    gap: 4,
  },
  verifiedText: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.emerald,
  },
  sessionGrid: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
  },
  sessionBox: {
    flex: 1,
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    padding: 10,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  sessionKey: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 0.7,
  },
  sessionVal: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 2,
  },
  sectionHeader: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  switchTexts: {
    flex: 1,
    marginRight: 12,
  },
  rowTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  rowSub: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: Theme.colors.borderLight,
    marginVertical: 4,
  },
  logoutCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Theme.colors.surfaceLight,
    borderWidth: 1.5,
    borderColor: Theme.colors.crimsonBorder,
    borderRadius: Theme.radii.lg,
    paddingVertical: 14,
    gap: 8,
  },
  logoutText: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.crimson,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  badgesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  prefChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    borderRadius: Theme.radii.full,
    paddingHorizontal: 10,
    paddingVertical: 6,
    gap: 5,
  },
  prefChipOn: {
    backgroundColor: Theme.colors.emeraldBg,
    borderColor: Theme.colors.emeraldBorder,
  },
  prefChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textPrimary,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    gap: 10,
  },
  contactAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactInitial: {
    fontSize: 13,
    fontWeight: '800',
    color: Theme.colors.teal,
  },
  contactName: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  contactMeta: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
  },
  primaryTag: {
    backgroundColor: Theme.colors.tealLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
  },
  primaryTagText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.tealDark,
  },
  diagBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Theme.radii.sm,
    gap: 5,
  },
  diagBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: Theme.colors.tealDark,
  },
  diagBox: {
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    padding: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
    gap: 8,
  },
  diagRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 10,
  },
  diagKey: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textMuted,
  },
  diagVal: {
    fontSize: 11,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    textAlign: 'right',
    flex: 1,
  },
});

export default ProfileScreen;
