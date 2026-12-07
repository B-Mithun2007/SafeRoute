/**
 * PreferencesScreen
 * Personalized routing preferences (well-lit roads, public activity, incident avoidance,
 * safety vs travel time tradeoff) styled in executive Obsidian & Lumina design.
 */
import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  Switch,
  TouchableOpacity,
  Alert,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import Header from '../components/Header';
import CustomButton from '../components/CustomButton';
import { usePreferences } from '../context/PreferencesContext';

export const PreferencesScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { preferences, updatePreferences, resetToDefaults } = usePreferences();
  const [isSaving, setIsSaving] = useState(false);

  const [preferWellLit, setPreferWellLit] = useState(preferences.preferWellLit);
  const [avoidIsolated, setAvoidIsolated] = useState(preferences.avoidIsolated);
  const [preferPublicActivity, setPreferPublicActivity] = useState(preferences.preferPublicActivity);
  const [avoidRecentIncidents, setAvoidRecentIncidents] = useState(preferences.avoidRecentIncidents);
  const [safetyPriority, setSafetyPriority] = useState(preferences.safetyPriority);
  const [autoNotifyContacts, setAutoNotifyContacts] = useState(preferences.autoNotifyContacts);

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await updatePreferences({
        preferWellLit,
        avoidIsolated,
        preferPublicActivity,
        avoidRecentIncidents,
        safetyPriority,
        autoNotifyContacts,
      });
      Alert.alert('Preferences Saved', 'Your safe routing telemetry filters have been updated.', [
        { text: 'OK', onPress: () => navigation.goBack() },
      ]);
    } catch {
      Alert.alert('Error', 'Unable to save preferences locally.');
    } finally {
      setIsSaving(false);
    }
  };

  const priorityOptions = [
    {
      key: 'safety_first',
      title: 'Safety First (Strict Corridor Mode)',
      desc: 'Routes stay strictly on well-lit boulevards with public surveillance, even if it adds 10-15 minutes.',
      icon: 'shield-checkmark',
    },
    {
      key: 'balanced',
      title: 'Balanced Optimization (Recommended)',
      desc: 'Optimal tradeoff between duration and hazard avoidance. Bypasses verified high-risk corridors.',
      icon: 'scale-outline',
    },
    {
      key: 'fastest',
      title: 'Shortest Duration Priority',
      desc: 'Minimizes travel time while displaying real-time warning overlays on hazardous stretches.',
      icon: 'flash-outline',
    },
  ];

  return (
    <AtmosphericBackground variant="canvas">
      <SafeAreaView style={styles.safeArea}>
        <Header
          title="Telemetry & Safety Preferences"
          subtitle="Configure how SafeRoute-AI algorithms rank pedestrian paths"
          showBack
          onBackPress={() => navigation.goBack()}
        />

        <ScrollView contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}>
          <View style={[styles.mainCard, isDesktop && styles.desktopMainCard, Theme.shadows.card]}>
            {/* Algorithm Priority Segment */}
            <Text style={styles.sectionHeader}>ALGORITHM ROUTING OPTIMIZATION</Text>
            <View style={styles.priorityGroup}>
              {priorityOptions.map((opt) => {
                const isSelected = safetyPriority === opt.key;
                return (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.priorityItem, isSelected && styles.priorityItemSelected]}
                    onPress={() => setSafetyPriority(opt.key as any)}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.priorityIconBox, isSelected && styles.priorityIconBoxSelected]}>
                      <Ionicons
                        name={opt.icon as any}
                        size={18}
                        color={isSelected ? Theme.colors.teal : Theme.colors.textMuted}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.priorityTitle, isSelected && styles.priorityTitleSelected]}>
                        {opt.title}
                      </Text>
                      <Text style={styles.priorityDesc}>{opt.desc}</Text>
                    </View>
                    <View style={[styles.radioOuter, isSelected && styles.radioOuterSelected]}>
                      {isSelected && <View style={styles.radioInner} />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Environmental Factors Toggles */}
            <Text style={[styles.sectionHeader, { marginTop: 24 }]}>ENVIRONMENTAL SAFETY PARAMETERS</Text>
            <View style={styles.toggleList}>
              <View style={styles.toggleRow}>
                <View style={styles.toggleTexts}>
                  <Text style={styles.toggleTitle}>Prioritize Continuous Lighting</Text>
                  <Text style={styles.toggleDesc}>
                    Favor streets with verified municipal street illumination coverage (above 80%).
                  </Text>
                </View>
                <Switch
                  value={preferWellLit}
                  onValueChange={setPreferWellLit}
                  trackColor={{ false: '#E2E8F0', true: Theme.colors.tealLight }}
                  thumbColor={preferWellLit ? Theme.colors.teal : '#FFFFFF'}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleTexts}>
                  <Text style={styles.toggleTitle}>Bypass Deserted Passages</Text>
                  <Text style={styles.toggleDesc}>
                    Avoid alleys, unmonitored pathways, and dead-end pedestrian stretches.
                  </Text>
                </View>
                <Switch
                  value={avoidIsolated}
                  onValueChange={setAvoidIsolated}
                  trackColor={{ false: '#E2E8F0', true: Theme.colors.tealLight }}
                  thumbColor={avoidIsolated ? Theme.colors.teal : '#FFFFFF'}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleTexts}>
                  <Text style={styles.toggleTitle}>Prefer Public Activity Hubs</Text>
                  <Text style={styles.toggleDesc}>
                    Route along open storefronts, transit stations, and active commercial areas.
                  </Text>
                </View>
                <Switch
                  value={preferPublicActivity}
                  onValueChange={setPreferPublicActivity}
                  trackColor={{ false: '#E2E8F0', true: Theme.colors.tealLight }}
                  thumbColor={preferPublicActivity ? Theme.colors.teal : '#FFFFFF'}
                />
              </View>

              <View style={styles.toggleRow}>
                <View style={styles.toggleTexts}>
                  <Text style={styles.toggleTitle}>Strict Recent Incident Avoidance</Text>
                  <Text style={styles.toggleDesc}>
                    Dynamically detour around corridors with hazard reports logged in the past 72h.
                  </Text>
                </View>
                <Switch
                  value={avoidRecentIncidents}
                  onValueChange={setAvoidRecentIncidents}
                  trackColor={{ false: '#E2E8F0', true: Theme.colors.tealLight }}
                  thumbColor={avoidRecentIncidents ? Theme.colors.teal : '#FFFFFF'}
                />
              </View>

              <View style={[styles.toggleRow, { borderBottomWidth: 0 }]}>
                <View style={styles.toggleTexts}>
                  <Text style={styles.toggleTitle}>Automated Distress Broadcast</Text>
                  <Text style={styles.toggleDesc}>
                    Notify designated emergency contacts when corridor risk exceeds critical thresholds.
                  </Text>
                </View>
                <Switch
                  value={autoNotifyContacts}
                  onValueChange={setAutoNotifyContacts}
                  trackColor={{ false: '#E2E8F0', true: Theme.colors.tealLight }}
                  thumbColor={autoNotifyContacts ? Theme.colors.teal : '#FFFFFF'}
                />
              </View>
            </View>

            {/* Actions */}
            <View style={styles.buttonDeck}>
              <CustomButton
                title="Save Routing Filters"
                onPress={handleSave}
                isLoading={isSaving}
                iconName="checkmark-circle-outline"
                size="large"
                variant="teal"
                style={{ flex: 1, marginRight: 10 }}
              />
              <CustomButton
                title="Reset Defaults"
                onPress={() => {
                  resetToDefaults();
                  setPreferWellLit(true);
                  setAvoidIsolated(true);
                  setPreferPublicActivity(true);
                  setAvoidRecentIncidents(true);
                  setSafetyPriority('safety_first');
                  setAutoNotifyContacts(false);
                }}
                variant="outline"
                size="large"
              />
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
    alignItems: 'center',
  },
  desktopScrollContent: {
    paddingVertical: 32,
  },
  mainCard: {
    width: '100%',
    maxWidth: 720,
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 24,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  desktopMainCard: {
    padding: 32,
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 1.1,
    marginBottom: 12,
  },
  priorityGroup: {
    marginBottom: 8,
  },
  priorityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    backgroundColor: Theme.colors.canvasSubtle,
    marginBottom: 10,
  },
  priorityItemSelected: {
    borderColor: Theme.colors.teal,
    backgroundColor: Theme.colors.tealLight,
  },
  priorityIconBox: {
    width: 36,
    height: 36,
    borderRadius: Theme.radii.sm,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  priorityIconBoxSelected: {
    borderColor: Theme.colors.tealBorder,
    backgroundColor: '#FFFFFF',
  },
  priorityTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginBottom: 2,
  },
  priorityTitleSelected: {
    color: Theme.colors.tealDark,
  },
  priorityDesc: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    lineHeight: 17,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  radioOuterSelected: {
    borderColor: Theme.colors.teal,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Theme.colors.teal,
  },
  toggleList: {
    backgroundColor: Theme.colors.canvasSubtle,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 16,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderLight,
  },
  toggleTexts: {
    flex: 1,
    marginRight: 16,
  },
  toggleTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginBottom: 2,
  },
  toggleDesc: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    lineHeight: 16,
  },
  buttonDeck: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 24,
  },
});

export default PreferencesScreen;
