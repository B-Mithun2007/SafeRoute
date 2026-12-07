/**
 * SOSScreen
 * Dedicated emergency assistance screen featuring prominent SOS trigger with accidental-activation safeguards,
 * verified contact alert dispatcher, live location sharing toggle, and instant helpline dialing.
 * Redesigned in executive Obsidian & Lumina with emergency beacon glowing aura.
 */
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TouchableOpacity,
  Modal,
  Alert,
  Switch,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import AtmosphericBackground from '../components/AtmosphericBackground';
import Header from '../components/Header';
import CustomButton from '../components/CustomButton';
import EmergencyService from '../services/emergencyService';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';
import LocationStatusBanner from '../components/LocationStatusBanner';
import { EmergencyContact } from '../types/user';

export const SOSScreen = ({ navigation }: any) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { currentLocation, isConfirmed } = useLocation();

  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [isLocationSharingActive, setIsLocationSharingActive] = useState<boolean>(false);
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [isDispatching, setIsDispatching] = useState<boolean>(false);
  const [alertSuccessPayload, setAlertSuccessPayload] = useState<{
    timestamp: string;
    message: string;
  } | null>(null);

  useEffect(() => {
    loadContacts();
  }, []);

  const loadContacts = async () => {
    const list = await EmergencyService.getContacts();
    setContacts(list);
  };

  const handleTriggerSOS = async () => {
    setIsDispatching(true);
    try {
      const res = await EmergencyService.triggerSOS(currentLocation);
      setAlertSuccessPayload({
        timestamp: res.timestamp,
        message: res.smsMessage,
      });
      setIsLocationSharingActive(true);
      setShowConfirmModal(false);
    } catch {
      Alert.alert('Dispatch Error', 'Unable to transmit emergency alert. Please dial helpline directly.');
    } finally {
      setIsDispatching(false);
    }
  };

  const handleCallHelpline = () => {
    EmergencyService.dialNumber('911');
  };

  const handleCallContact = (phone: string) => {
    EmergencyService.dialNumber(phone);
  };

  return (
    <AtmosphericBackground variant="obsidian">
      <SafeAreaView style={styles.safeArea}>
        <Header
          title="Emergency Distress Dispatch"
          subtitle="Real-time location transmission & rapid SOS"
          showBack
          onBackPress={() => navigation.goBack()}
          badge="24/7 ACTIVE"
          badgeType="safe"
        />

        <ScrollView contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}>
          <View style={[styles.mainContainer, isDesktop && styles.desktopContainer]}>
            {/* Live GPS Telemetry Strip */}
            <View style={{ marginBottom: 20 }}>
              <LocationStatusBanner />
              {isConfirmed && currentLocation && (
                <Text style={[styles.coordText, { marginTop: 6, marginLeft: 4 }]}>
                  Confirmed SOS Broadcast Coordinates: {formatCoordinates(currentLocation.latitude, currentLocation.longitude, 5)}
                </Text>
              )}
            </View>

            {/* Central Giant SOS Beacon Trigger */}
            <View style={styles.sosBeaconWrapper}>
              <View style={styles.outerGlowRing} />
              <View style={styles.middleGlowRing} />
              <TouchableOpacity
                style={[styles.sosMainButton, Theme.shadows.glowSOS]}
                activeOpacity={0.85}
                onPress={() => setShowConfirmModal(true)}
              >
                <Ionicons name="alert" size={48} color="#FFFFFF" />
                <Text style={styles.sosButtonLabel}>BROADCAST SOS</Text>
                <Text style={styles.sosButtonHint}>TAP TO INITIATE</Text>
              </TouchableOpacity>
            </View>

            {/* Success Dispatch Banner */}
            {alertSuccessPayload && (
              <View style={[styles.successBanner, Theme.shadows.card]}>
                <Ionicons name="checkmark-circle" size={24} color={Theme.colors.emerald} style={{ marginRight: 12 }} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.successTitle}>Distress Broadcast Dispatched</Text>
                  <Text style={styles.successSub}>{alertSuccessPayload.message}</Text>
                  <Text style={styles.successTime}>Logged at {alertSuccessPayload.timestamp}</Text>
                </View>
              </View>
            )}

            {/* Emergency Helplines Quick Action */}
            <View style={[styles.helplineCard, Theme.shadows.card]}>
              <View style={styles.helplineHeader}>
                <Ionicons name="call" size={18} color={Theme.colors.crimson} style={{ marginRight: 8 }} />
                <Text style={styles.helplineTitle}>Immediate National Helplines</Text>
              </View>
              <View style={styles.helplineButtonsRow}>
                <CustomButton
                  title="Call 911 (Police / EMS)"
                  onPress={handleCallHelpline}
                  variant="danger"
                  iconName="call"
                  size="medium"
                  style={{ flex: 1, marginRight: 8 }}
                />
                <CustomButton
                  title="Emergency Transit"
                  onPress={() => EmergencyService.dialNumber('1091')}
                  variant="secondary"
                  iconName="shield-checkmark"
                  size="medium"
                  style={{ flex: 1 }}
                />
              </View>
            </View>

            {/* Designated Trusted Emergency Contacts */}
            <View style={[styles.contactsCard, Theme.shadows.card]}>
              <View style={styles.contactsHeaderRow}>
                <Text style={styles.contactsTitle}>Designated Safety Contacts ({contacts.length})</Text>
                <Text style={styles.contactsHint}>Notified on SOS</Text>
              </View>

              {contacts.length === 0 ? (
                <Text style={styles.noContactsText}>
                  No contacts registered yet. Add them in Security & Profile.
                </Text>
              ) : (
                contacts.map((contact) => (
                  <View key={contact.id} style={styles.contactItem}>
                    <View style={styles.contactAvatar}>
                      <Text style={styles.contactInitial}>{contact.name.charAt(0)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.contactName}>{contact.name}</Text>
                      <Text style={styles.contactPhone}>{contact.phone} • {contact.relationship}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.callIconBtn}
                      onPress={() => handleCallContact(contact.phone)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name="call" size={16} color={Theme.colors.teal} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
          </View>
        </ScrollView>

        {/* Dual Confirmation Modal to Prevent Accidental Triggering */}
        <Modal
          visible={showConfirmModal}
          transparent
          animationType="fade"
          onRequestClose={() => setShowConfirmModal(false)}
        >
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, Theme.shadows.floating]}>
              <View style={styles.modalAlertIcon}>
                <Ionicons name="warning" size={32} color={Theme.colors.crimson} />
              </View>
              <Text style={styles.modalTitle}>Confirm Emergency SOS</Text>
              <Text style={styles.modalDesc}>
                This will immediately transmit your high-accuracy GPS coordinates and an urgent SMS distress signal to all designated contacts and log a safety emergency.
              </Text>

              <View style={styles.modalActions}>
                <CustomButton
                  title="Transmit SOS Alert"
                  onPress={handleTriggerSOS}
                  isLoading={isDispatching}
                  variant="danger"
                  size="large"
                  style={{ width: '100%', marginBottom: 10 }}
                />
                <CustomButton
                  title="Cancel & Dismiss"
                  onPress={() => setShowConfirmModal(false)}
                  variant="outline"
                  size="large"
                  style={{ width: '100%' }}
                />
              </View>
            </View>
          </View>
        </Modal>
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
  mainContainer: {
    width: '100%',
    maxWidth: 680,
  },
  desktopContainer: {
    maxWidth: 720,
  },
  telemetryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 18,
    marginBottom: 24,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  telemetryTop: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  pulseContainer: {
    width: 10,
    height: 10,
    position: 'relative',
    marginRight: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pulsePing: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(220, 38, 38, 0.4)',
  },
  pulseCore: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Theme.colors.crimson,
  },
  telemetryLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.crimson,
    letterSpacing: 1,
  },
  addressText: {
    fontSize: 14,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginBottom: 4,
  },
  coordText: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.cyanDark,
  },
  sosBeaconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 20,
    position: 'relative',
  },
  outerGlowRing: {
    position: 'absolute',
    width: 260,
    height: 260,
    borderRadius: 130,
    backgroundColor: 'rgba(220, 38, 38, 0.08)',
  },
  middleGlowRing: {
    position: 'absolute',
    width: 220,
    height: 220,
    borderRadius: 110,
    backgroundColor: 'rgba(220, 38, 38, 0.16)',
  },
  sosMainButton: {
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: Theme.colors.crimson,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  },
  sosButtonLabel: {
    fontSize: 15,
    fontWeight: '900',
    color: '#FFFFFF',
    letterSpacing: 1,
    marginTop: 6,
  },
  sosButtonHint: {
    fontSize: 9,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.8)',
    letterSpacing: 0.8,
    marginTop: 2,
  },
  successBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.emeraldBg,
    borderRadius: Theme.radii.lg,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: Theme.colors.emeraldBorder,
  },
  successTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Theme.colors.emerald,
    marginBottom: 2,
  },
  successSub: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    lineHeight: 16,
  },
  successTime: {
    fontSize: 10,
    fontWeight: '600',
    color: Theme.colors.textMuted,
    marginTop: 4,
  },
  helplineCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 18,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  helplineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  helplineTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.2,
  },
  helplineButtonsRow: {
    flexDirection: 'row',
  },
  contactsCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.lg,
    padding: 18,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  contactsHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  contactsTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
  },
  contactsHint: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.teal,
  },
  noContactsText: {
    fontSize: 12,
    color: Theme.colors.textMuted,
    fontStyle: 'italic',
    paddingVertical: 10,
  },
  contactItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Theme.colors.borderLight,
  },
  contactAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Theme.colors.tealLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
  },
  contactInitial: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
  contactName: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  contactPhone: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    marginTop: 1,
  },
  callIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Theme.colors.canvasSubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(8, 12, 21, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.xl,
    padding: 28,
    alignItems: 'center',
  },
  modalAlertIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Theme.colors.crimsonBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    borderWidth: 1,
    borderColor: Theme.colors.crimsonBorder,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    marginBottom: 8,
    letterSpacing: -0.4,
  },
  modalDesc: {
    fontSize: 13,
    color: Theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 24,
  },
  modalActions: {
    width: '100%',
  },
});

export default SOSScreen;
