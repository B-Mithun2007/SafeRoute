/**
 * IncidentReportScreen (Hazard Dispatch Workspace)
 * Professional two-column geospatial incident dispatch console:
 * - Unified GIS WorkspaceHeader with GNSS status & connectivity badge
 * - Primary Column: Hazard category grid, severity selector, occurrence date/time,
 *   detailed observation with counter, photo evidence uploader (replace/remove),
 *   privacy toggle, and honest Broadcast Safety Hazard action
 * - Secondary Column: Interactive Map Preview (tap-to-adjust pin), Selected Hazard
 *   Summary, Nearby Mapped Facilities & Recent Reports, and Reporting Guidance
 */
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Switch,
  Platform,
  Image,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Theme from '../constants/theme';
import Config from '../constants/config';
import AtmosphericBackground from '../components/AtmosphericBackground';
import WorkspaceHeader from '../components/WorkspaceHeader';
import LocationStatusBanner from '../components/LocationStatusBanner';
import CustomButton from '../components/CustomButton';
import MapViewComponent from '../maps/MapViewComponent';
import IncidentService, { IncidentSubmitResult } from '../services/incidentService';
import FacilityService, { SafetyFacility, formatDistance } from '../services/facilityService';
import { useLocation } from '../context/LocationContext';
import { formatCoordinates } from '../services/locationBridge';
import { IncidentCategory, IncidentReport, IncidentSeverity } from '../types/incident';
import { Coordinates, LocationPoint } from '../types/route';

interface CategoryOption {
  key: IncidentCategory;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  description: string;
}

const CATEGORIES: CategoryOption[] = [
  {
    key: 'poor_lighting',
    label: 'Poor Lighting',
    icon: 'flashlight-outline',
    description: 'Broken streetlamps or unlit walkway stretch',
  },
  {
    key: 'harassment',
    label: 'Harassment',
    icon: 'hand-left-outline',
    description: 'Verbal harassment, stalking, or intimidation',
  },
  {
    key: 'isolated_road',
    label: 'Isolated Road',
    icon: 'walk-outline',
    description: 'Deserted passage with zero pedestrian presence',
  },
  {
    key: 'suspicious_activity',
    label: 'Suspicious Activity',
    icon: 'eye-outline',
    description: 'Hostile loitering or concerning surveillance',
  },
  {
    key: 'unsafe_crowd',
    label: 'Unruly Gathering',
    icon: 'people-outline',
    description: 'Blocked walkways or aggressive group activity',
  },
  {
    key: 'other',
    label: 'Environmental Risk',
    icon: 'alert-circle-outline',
    description: 'Construction barrier, flooding, or other danger',
  },
];

type TimingPreset = 'now' | '15m' | '1h' | 'custom';

interface AttachedPhoto {
  name: string;
  sizeFormatted: string;
  uri?: string;
}

export const IncidentReportScreen = ({ route, navigation }: any) => {
  const { width } = useWindowDimensions();
  const isWideDesktop = width >= 1100;
  const isDesktop = width >= 768;

  const {
    currentLocation,
    currentAddress,
    refreshLocation,
    retryLocation,
    isLoadingLocation,
    isConfirmed,
    status,
    errorMsg,
  } = useLocation();
  const prefillLocation: LocationPoint | undefined = route?.params?.prefillLocation;
  const isModalRoute = route?.name === 'IncidentReport';

  const [selectedCategory, setSelectedCategory] = useState<IncidentCategory>('poor_lighting');
  const [severity, setSeverity] = useState<IncidentSeverity>('medium');
  const [timingPreset, setTimingPreset] = useState<TimingPreset>('now');
  const [customDateTime, setCustomDateTime] = useState<string>(() => {
    const d = new Date();
    return `${d.toISOString().slice(0, 10)} ${d.toTimeString().slice(0, 5)}`;
  });
  const [customPinnedCoords, setCustomPinnedCoords] = useState<Coordinates | null>(null);
  const [description, setDescription] = useState('');
  const [isAnonymous, setIsAnonymous] = useState(true);
  const [attachedPhoto, setAttachedPhoto] = useState<AttachedPhoto | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<IncidentSubmitResult | null>(null);
  const [nearbyIncidents, setNearbyIncidents] = useState<IncidentReport[]>([]);
  const [incidentsIsDemo, setIncidentsIsDemo] = useState<boolean>(true);
  const [nearbyFacilities, setNearbyFacilities] = useState<SafetyFacility[]>([]);
  const [facilitiesIsDemo, setFacilitiesIsDemo] = useState<boolean>(true);
  const [validationErrors, setValidationErrors] = useState<{
    category?: string;
    description?: string;
    location?: string;
    photo?: string;
    dateTime?: string;
    general?: string;
  }>({});

  const confirmedGps = isConfirmed ? currentLocation : null;
  const baseCoords = prefillLocation?.coordinates || confirmedGps || Config.DEFAULT_REGION;
  const reportLocation = customPinnedCoords || prefillLocation?.coordinates || confirmedGps || null;
  const reportAddress = customPinnedCoords
    ? `Pinned Map Point (${formatCoordinates(customPinnedCoords.latitude, customPinnedCoords.longitude)})`
    : prefillLocation?.address ||
      (confirmedGps
        ? currentAddress || formatCoordinates(confirmedGps.latitude, confirmedGps.longitude)
        : 'Unconfirmed GPS — tap map to pin incident location');

  useEffect(() => {
    const picked: LocationPoint | undefined = route?.params?.pickedLocation;
    if (picked?.coordinates) {
      setCustomPinnedCoords(picked.coordinates);
    }
  }, [route?.params?.pickedLocation]);

  useEffect(() => {
    const coords = reportLocation || baseCoords;
    let active = true;

    const loadContext = async () => {
      const [incRes, facRes] = await Promise.all([
        IncidentService.getNearbyIncidentsWithMeta(coords.latitude, coords.longitude, 2500),
        FacilityService.getNearbyFacilities(coords, 2500),
      ]);
      if (!active) return;
      setNearbyIncidents(incRes.incidents.slice(0, 4));
      setIncidentsIsDemo(incRes.isDemoData);
      setNearbyFacilities(facRes.facilities.slice(0, 3));
      setFacilitiesIsDemo(facRes.isDemoData);
    };

    loadContext();
    return () => {
      active = false;
    };
  }, [reportLocation?.latitude, reportLocation?.longitude]);

  const resolveReportedIsoTimestamp = (): string => {
    const now = Date.now();
    if (timingPreset === '15m') return new Date(now - 15 * 60000).toISOString();
    if (timingPreset === '1h') return new Date(now - 60 * 60000).toISOString();
    if (timingPreset === 'custom') {
      const parsed = new Date(customDateTime.replace(' ', 'T'));
      if (!isNaN(parsed.getTime())) return parsed.toISOString();
    }
    return new Date(now).toISOString();
  };

  const handlePickPhoto = () => {
    setValidationErrors((prev) => ({ ...prev, photo: undefined }));

    if (Platform.OS === 'web') {
      try {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/png, image/jpeg, image/jpg, image/webp';
        input.onchange = (e: any) => {
          const file = e.target?.files?.[0];
          if (!file) return;

          const allowedTypes = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
          if (!allowedTypes.includes(file.type)) {
            setValidationErrors((prev) => ({
              ...prev,
              photo: 'Unsupported file format. Accepted: JPEG, PNG, or WEBP.',
            }));
            return;
          }

          const maxSizeBytes = 5 * 1024 * 1024;
          if (file.size > maxSizeBytes) {
            setValidationErrors((prev) => ({
              ...prev,
              photo: 'Photo exceeds 5 MB limit. Please select a smaller image.',
            }));
            return;
          }

          const sizeKb = Math.round(file.size / 1024);
          const sizeFormatted = sizeKb > 1000 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`;

          const reader = new FileReader();
          reader.onload = () => {
            setAttachedPhoto({
              name: file.name,
              sizeFormatted,
              uri: reader.result as string,
            });
          };
          reader.readAsDataURL(file);
        };
        input.click();
      } catch {
        setValidationErrors((prev) => ({
          ...prev,
          photo: 'Unable to open browser file dialog.',
        }));
      }
    } else {
      setAttachedPhoto({
        name: 'evidence_capture.jpg',
        sizeFormatted: '1.2 MB',
      });
    }
  };

  const handleRemovePhoto = () => {
    setAttachedPhoto(null);
    setValidationErrors((prev) => ({ ...prev, photo: undefined }));
  };

  const validateForm = (): boolean => {
    const errors: typeof validationErrors = {};

    if (!selectedCategory) {
      errors.category = 'Please select a hazard classification.';
    }

    if (timingPreset === 'custom') {
      const parsed = new Date(customDateTime.replace(' ', 'T'));
      if (isNaN(parsed.getTime())) {
        errors.dateTime = 'Enter a valid date and time (YYYY-MM-DD HH:MM).';
      }
    }

    if (!description.trim()) {
      errors.description = 'Please describe the observed hazard condition.';
    } else if (description.trim().length < 10) {
      errors.description = 'Please enter at least 10 characters so travelers understand the risk.';
    }

    if (!reportLocation) {
      errors.location = 'Valid GPS coordinates or a pinned map point are required.';
    }

    setValidationErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async () => {
    if (!validateForm() || isSubmitting) return;

    setIsSubmitting(true);
    setValidationErrors({});

    try {
      const activeCoords = reportLocation!;
      const result = await IncidentService.submitReport({
        category: selectedCategory,
        description: description.trim(),
        latitude: activeCoords.latitude,
        longitude: activeCoords.longitude,
        locationName: reportAddress || undefined,
        severity,
        anonymous: isAnonymous,
        reportedAt: resolveReportedIsoTimestamp(),
        photoUri: attachedPhoto?.uri,
      });

      setSubmitResult(result);
      // Refresh nearby list to show newly dispatched session item
      const incRes = await IncidentService.getNearbyIncidentsWithMeta(
        activeCoords.latitude,
        activeCoords.longitude,
        2500
      );
      setNearbyIncidents(incRes.incidents.slice(0, 4));
      setIncidentsIsDemo(incRes.isDemoData);
    } catch (err: any) {
      setValidationErrors({
        general:
          err?.message || 'Unable to submit hazard report. Please check your connection or retry.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDispatchAnother = () => {
    setSubmitResult(null);
    setDescription('');
    setAttachedPhoto(null);
    setCustomPinnedCoords(null);
    setValidationErrors({});
  };

  const selectedCatMeta = CATEGORIES.find((c) => c.key === selectedCategory) || CATEGORIES[0];
  const severityMeta =
    severity === 'high'
      ? { label: 'Urgent Hazard', color: Theme.colors.crimson, bg: Theme.colors.crimsonBg, border: Theme.colors.crimsonBorder }
      : severity === 'medium'
      ? { label: 'Caution Needed', color: Theme.colors.amber, bg: Theme.colors.amberBg, border: Theme.colors.amberBorder }
      : { label: 'Low Risk', color: Theme.colors.emerald, bg: Theme.colors.emeraldBg, border: Theme.colors.emeraldBorder };

  return (
    <AtmosphericBackground variant="canvas">
      <SafeAreaView style={styles.safeArea}>
        <WorkspaceHeader
          title="Hazard Dispatch"
          subtitle="Report street lighting failures, suspicious activity, or unsafe pedestrian stretches"
          showBack={isModalRoute}
          onBackPress={() => {
            if (navigation.canGoBack()) {
              navigation.goBack();
            } else {
              navigation.navigate('Main', { screen: 'HomeTab' });
            }
          }}
          gnssStatus={
            reportLocation
              ? formatCoordinates(reportLocation.latitude, reportLocation.longitude)
              : status === 'loading'
              ? 'Detecting GPS...'
              : 'Pin Map or Retry GPS'
          }
          isGnssLocked={Boolean(reportLocation)}
          statusBadge={{
            label: incidentsIsDemo ? 'SESSION PREVIEW READY' : 'LIVE DISPATCH',
            tone: incidentsIsDemo ? 'demo' : 'live',
          }}
          actions={[
            {
              label: 'Open Navigator',
              icon: 'navigate-outline',
              onPress: () => navigation.navigate('MapTab'),
            },
            {
              label: 'SOS',
              icon: 'alert-circle',
              variant: 'danger',
              onPress: () => navigation.navigate('SOS'),
            },
          ]}
        />

        <ScrollView
          contentContainerStyle={[styles.scrollContent, isDesktop && styles.desktopScrollContent]}
        >
          {status !== 'confirmed' && !customPinnedCoords && (
            <View style={{ marginBottom: 12 }}>
              <LocationStatusBanner compact />
            </View>
          )}
          <View style={[styles.workspaceGrid, isWideDesktop && styles.wideWorkspaceGrid]}>
            {/* PRIMARY COLUMN: Structured Dispatch Form */}
            <View style={[styles.primaryColumn, isWideDesktop && styles.widePrimaryColumn]}>
              {submitResult ? (
                <View
                  style={[
                    styles.confirmationCard,
                    Theme.shadows.card,
                    {
                      borderColor: submitResult.persistedToBackend
                        ? Theme.colors.emeraldBorder
                        : Theme.colors.amberBorder,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.confirmationIconCircle,
                      {
                        backgroundColor: submitResult.persistedToBackend
                          ? Theme.colors.emeraldBg
                          : Theme.colors.amberBg,
                      },
                    ]}
                  >
                    <Ionicons
                      name={submitResult.persistedToBackend ? 'shield-checkmark' : 'information-circle'}
                      size={36}
                      color={submitResult.persistedToBackend ? Theme.colors.emerald : Theme.colors.amber}
                    />
                  </View>

                  <Text style={styles.confirmationTitle}>
                    {submitResult.persistedToBackend
                      ? 'Safety Hazard Dispatched to Server'
                      : 'Hazard Added to Local Session Map'}
                  </Text>
                  <Text style={styles.confirmationRef}>
                    REFERENCE: {submitResult.report.id.toUpperCase()}
                  </Text>
                  <Text style={styles.confirmationBody}>{submitResult.statusMessage}</Text>

                  <View style={styles.confirmationMetaBox}>
                    <View style={styles.confMetaRow}>
                      <Text style={styles.confMetaKey}>Category</Text>
                      <Text style={styles.confMetaVal}>{submitResult.report.categoryLabel}</Text>
                    </View>
                    <View style={styles.confMetaRow}>
                      <Text style={styles.confMetaKey}>Severity</Text>
                      <Text style={styles.confMetaVal}>{severityMeta.label}</Text>
                    </View>
                    <View style={styles.confMetaRow}>
                      <Text style={styles.confMetaKey}>Privacy</Text>
                      <Text style={styles.confMetaVal}>
                        {submitResult.report.anonymous ? 'Anonymous (ID Stripped)' : 'Attributed to Account'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.confirmationActions}>
                    <CustomButton
                      title="Inspect on Spatial Navigator"
                      onPress={() => navigation.navigate('MapTab')}
                      iconName="map"
                      size="large"
                      variant="teal"
                      style={{ flex: 1 }}
                    />
                    <CustomButton
                      title="Report Another"
                      onPress={handleDispatchAnother}
                      iconName="add-circle-outline"
                      size="large"
                      variant="secondary"
                      style={{ flex: 1 }}
                    />
                  </View>
                </View>
              ) : (
                <View style={[styles.formPanel, Theme.shadows.card]}>
                  {validationErrors.general && (
                    <View style={styles.errorBanner}>
                      <Ionicons name="alert-circle" size={18} color={Theme.colors.crimson} />
                      <Text style={styles.errorBannerText}>{validationErrors.general}</Text>
                    </View>
                  )}

                  {/* Section 1: Category Grid */}
                  <View style={styles.sectionHeader}>
                    <View>
                      <Text style={styles.sectionTitle}>1. Hazard Classification</Text>
                      <Text style={styles.sectionSub}>Select the category that best describes the risk</Text>
                    </View>
                    <View style={styles.reqPill}>
                      <Text style={styles.reqPillText}>REQUIRED</Text>
                    </View>
                  </View>

                  <View style={styles.categoryGrid}>
                    {CATEGORIES.map((cat) => {
                      const isSelected = selectedCategory === cat.key;
                      return (
                        <TouchableOpacity
                          key={cat.key}
                          onPress={() => setSelectedCategory(cat.key)}
                          activeOpacity={0.8}
                          style={[
                            styles.categoryCard,
                            isDesktop && styles.desktopCategoryCard,
                            isSelected && styles.selectedCategoryCard,
                          ]}
                        >
                          <View style={styles.catTopRow}>
                            <View style={[styles.catIconBox, isSelected && styles.selectedCatIconBox]}>
                              <Ionicons
                                name={cat.icon}
                                size={18}
                                color={isSelected ? Theme.colors.teal : Theme.colors.textSecondary}
                              />
                            </View>
                            {isSelected && (
                              <Ionicons name="checkmark-circle" size={16} color={Theme.colors.teal} />
                            )}
                          </View>
                          <Text style={[styles.catLabel, isSelected && styles.selectedCatLabel]}>
                            {cat.label}
                          </Text>
                          <Text style={styles.catDesc} numberOfLines={2}>
                            {cat.description}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Section 2: Threat Severity */}
                  <View style={styles.sectionHeader}>
                    <View>
                      <Text style={styles.sectionTitle}>2. Threat Severity</Text>
                      <Text style={styles.sectionSub}>Indicate immediacy and potential impact on pedestrians</Text>
                    </View>
                    <View
                      style={[
                        styles.severityTagPill,
                        { backgroundColor: severityMeta.bg, borderColor: severityMeta.border },
                      ]}
                    >
                      <Text style={[styles.severityTagText, { color: severityMeta.color }]}>
                        {severityMeta.label}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.severityRow}>
                    {(
                      [
                        { key: 'low', label: 'Low Risk', sub: 'Advisory notice', color: Theme.colors.emerald },
                        { key: 'medium', label: 'Caution Needed', sub: 'Take detour if dark', color: Theme.colors.amber },
                        { key: 'high', label: 'Urgent Hazard', sub: 'Active danger / avoid', color: Theme.colors.crimson },
                      ] as const
                    ).map((opt) => {
                      const isSelected = severity === opt.key;
                      return (
                        <TouchableOpacity
                          key={opt.key}
                          onPress={() => setSeverity(opt.key)}
                          activeOpacity={0.82}
                          style={[
                            styles.severityCard,
                            isSelected && {
                              borderColor: opt.color,
                              backgroundColor:
                                opt.key === 'high'
                                  ? Theme.colors.crimsonBg
                                  : opt.key === 'medium'
                                  ? Theme.colors.amberBg
                                  : Theme.colors.emeraldBg,
                            },
                          ]}
                        >
                          <View style={styles.sevLabelRow}>
                            <View style={[styles.sevDot, { backgroundColor: opt.color }]} />
                            <Text style={[styles.sevTitle, isSelected && { color: Theme.colors.textPrimary }]}>
                              {opt.label}
                            </Text>
                          </View>
                          <Text style={styles.sevSub}>{opt.sub}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Section 3: Incident Date & Time */}
                  <View style={styles.sectionHeader}>
                    <View>
                      <Text style={styles.sectionTitle}>3. Observation Time</Text>
                      <Text style={styles.sectionSub}>When was this condition observed?</Text>
                    </View>
                  </View>

                  <View style={styles.timingRow}>
                    {(
                      [
                        { key: 'now', label: 'Just Now' },
                        { key: '15m', label: '15 Min Ago' },
                        { key: '1h', label: '1 Hour Ago' },
                        { key: 'custom', label: 'Custom Date/Time' },
                      ] as { key: TimingPreset; label: string }[]
                    ).map((preset) => {
                      const active = timingPreset === preset.key;
                      return (
                        <TouchableOpacity
                          key={preset.key}
                          onPress={() => setTimingPreset(preset.key)}
                          activeOpacity={0.8}
                          style={[styles.timingChip, active && styles.activeTimingChip]}
                        >
                          <Text style={[styles.timingChipText, active && styles.activeTimingChipText]}>
                            {preset.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {timingPreset === 'custom' && (
                    <View style={styles.customTimeBox}>
                      <Ionicons name="calendar-outline" size={16} color={Theme.colors.teal} style={{ marginRight: 8 }} />
                      <TextInput
                        value={customDateTime}
                        onChangeText={(val) => {
                          setCustomDateTime(val);
                          if (validationErrors.dateTime) {
                            setValidationErrors((p) => ({ ...p, dateTime: undefined }));
                          }
                        }}
                        placeholder="YYYY-MM-DD HH:MM"
                        placeholderTextColor={Theme.colors.textTertiary}
                        style={styles.customTimeInput}
                      />
                    </View>
                  )}
                  {validationErrors.dateTime && (
                    <Text style={styles.inlineError}>{validationErrors.dateTime}</Text>
                  )}

                  {/* Section 4: Detailed Observation */}
                  <View style={styles.sectionHeader}>
                    <View>
                      <Text style={styles.sectionTitle}>4. Detailed Observation</Text>
                      <Text style={styles.sectionSub}>Include landmarks, lighting range, or blocked access details</Text>
                    </View>
                    <Text style={styles.charCount}>{description.length} / 600</Text>
                  </View>

                  <View
                    style={[
                      styles.textAreaWrapper,
                      validationErrors.description && styles.errorBorder,
                    ]}
                  >
                    <TextInput
                      placeholder="Example: Two consecutive streetlamps out between 4th St and Oak Alley (~150m dark stretch). Sidewalk construction narrows walkway."
                      placeholderTextColor={Theme.colors.textTertiary}
                      multiline
                      numberOfLines={4}
                      value={description}
                      maxLength={600}
                      onChangeText={(text) => {
                        setDescription(text);
                        if (validationErrors.description) {
                          setValidationErrors((p) => ({ ...p, description: undefined }));
                        }
                      }}
                      style={styles.textArea}
                    />
                  </View>
                  {validationErrors.description && (
                    <Text style={styles.inlineError}>{validationErrors.description}</Text>
                  )}

                  {/* Section 5: Photo Evidence & Anonymity */}
                  <View style={styles.twoColSubRow}>
                    {/* Photo Upload */}
                    <View style={{ flex: 1 }}>
                      <View style={styles.subLabelRow}>
                        <Text style={styles.sectionTitle}>5. Photo Evidence</Text>
                        <Text style={styles.optText}>JPEG / PNG / WEBP • MAX 5MB</Text>
                      </View>

                      {attachedPhoto ? (
                        <View style={styles.photoPreviewCard}>
                          {attachedPhoto.uri ? (
                            <Image source={{ uri: attachedPhoto.uri }} style={styles.photoThumb} />
                          ) : (
                            <View style={styles.photoPlaceholder}>
                              <Ionicons name="image-outline" size={20} color={Theme.colors.teal} />
                            </View>
                          )}
                          <View style={{ flex: 1, marginLeft: 12 }}>
                            <Text style={styles.photoName} numberOfLines={1}>
                              {attachedPhoto.name}
                            </Text>
                            <Text style={styles.photoMeta}>{attachedPhoto.sizeFormatted} • Ready</Text>
                          </View>
                          <TouchableOpacity onPress={handlePickPhoto} style={styles.photoActionBtn}>
                            <Ionicons name="swap-horizontal" size={16} color={Theme.colors.teal} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            onPress={handleRemovePhoto}
                            style={[styles.photoActionBtn, { backgroundColor: Theme.colors.crimsonBg }]}
                          >
                            <Ionicons name="trash-outline" size={16} color={Theme.colors.crimson} />
                          </TouchableOpacity>
                        </View>
                      ) : (
                        <TouchableOpacity
                          style={styles.uploadDropzone}
                          onPress={handlePickPhoto}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="cloud-upload-outline" size={22} color={Theme.colors.teal} />
                          <View style={{ marginLeft: 12, flex: 1 }}>
                            <Text style={styles.uploadTitle}>Attach Visual Verification (Optional)</Text>
                            <Text style={styles.uploadSub}>Supports JPEG, PNG, or WEBP up to 5 MB</Text>
                          </View>
                          <View style={styles.browseBtn}>
                            <Text style={styles.browseBtnText}>Select File</Text>
                          </View>
                        </TouchableOpacity>
                      )}
                      {validationErrors.photo && (
                        <Text style={styles.inlineError}>{validationErrors.photo}</Text>
                      )}
                    </View>
                  </View>

                  {/* Anonymous Dispatch Toggle */}
                  <View style={styles.privacyCard}>
                    <View style={styles.privacyIconBox}>
                      <Ionicons
                        name={isAnonymous ? 'eye-off' : 'person'}
                        size={18}
                        color={isAnonymous ? Theme.colors.teal : Theme.colors.textSecondary}
                      />
                    </View>
                    <View style={{ flex: 1, marginRight: 12 }}>
                      <Text style={styles.privacyTitle}>Anonymous Community Dispatch</Text>
                      <Text style={styles.privacySub}>
                        {isAnonymous
                          ? 'Your account name and user ID are stripped from public incident feeds (sets anonymous=true on submission).'
                          : 'Your report carries anonymous=false metadata in submission payloads.'}
                      </Text>
                    </View>
                    <Switch
                      value={isAnonymous}
                      onValueChange={setIsAnonymous}
                      trackColor={{ false: Theme.colors.borderCard, true: Theme.colors.teal }}
                      thumbColor="#FFFFFF"
                    />
                  </View>

                  {validationErrors.location && (
                    <Text style={styles.inlineError}>{validationErrors.location}</Text>
                  )}

                  {/* Submit Action */}
                  <CustomButton
                    title={isSubmitting ? 'Dispatching Safety Hazard...' : 'Broadcast Safety Hazard'}
                    onPress={handleSubmit}
                    isLoading={isSubmitting}
                    disabled={isSubmitting}
                    iconName="send"
                    size="large"
                    variant="teal"
                    style={styles.submitBtn}
                  />
                </View>
              )}
            </View>

            {/* SECONDARY COLUMN: Map Preview, Summary, Facilities, Guidance */}
            <View style={[styles.secondaryColumn, isWideDesktop && styles.wideSecondaryColumn]}>
              {/* Interactive Reporting Location Map Preview */}
              <View style={[styles.contextCard, Theme.shadows.card]}>
                <View style={styles.contextCardHeader}>
                  <View>
                    <Text style={styles.contextTag}>REPORTING PIN PREVIEW</Text>
                    <Text style={styles.contextTitle}>Tap map to adjust exact coordinate</Text>
                  </View>
                  <View style={styles.cardHeaderBtns}>
                    <TouchableOpacity
                      onPress={() =>
                        navigation.navigate(isModalRoute ? 'MapDetail' : 'MapTab', {
                          mode: 'pick_report_location',
                        })
                      }
                      style={styles.resetPinBtn}
                    >
                      <Text style={styles.resetPinText}>Full Map</Text>
                    </TouchableOpacity>
                    {customPinnedCoords && (
                      <TouchableOpacity
                        onPress={() => setCustomPinnedCoords(null)}
                        style={styles.resetPinBtn}
                      >
                        <Text style={styles.resetPinText}>Use GPS</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      onPress={retryLocation}
                      style={styles.iconPillBtn}
                      accessibilityLabel="Refresh GPS position"
                    >
                      <Ionicons name="refresh" size={14} color={Theme.colors.teal} />
                    </TouchableOpacity>
                  </View>
                </View>

                <MapViewComponent
                  initialRegion={baseCoords}
                  origin={confirmedGps}
                  pickedCoordinate={customPinnedCoords || prefillLocation?.coordinates || null}
                  incidents={nearbyIncidents}
                  facilities={nearbyFacilities}
                  allowCoordinatePick
                  onSelectCoordinate={(coords) => setCustomPinnedCoords(coords)}
                  style={styles.previewMap}
                  showZoomControls
                  showRecenterControl
                  showAttribution={false}
                  isLoading={isLoadingLocation}
                  errorMsg={errorMsg}
                  onRetryLocation={retryLocation}
                />

                <View style={styles.coordsStrip}>
                  <Ionicons name="location" size={14} color={Theme.colors.teal} />
                  <Text style={styles.coordsAddress} numberOfLines={1}>
                    {reportAddress}
                  </Text>
                  {reportLocation && (
                    <Text style={styles.coordsNumeric}>
                      {formatCoordinates(reportLocation.latitude, reportLocation.longitude)}
                    </Text>
                  )}
                </View>
              </View>

              {/* Selected Hazard Live Summary */}
              <View style={[styles.contextCard, Theme.shadows.soft]}>
                <Text style={styles.contextTag}>DISPATCH SUMMARY PREVIEW</Text>
                <View style={styles.summaryRow}>
                  <View style={styles.summaryItem}>
                    <Text style={styles.summaryKey}>Classification</Text>
                    <Text style={styles.summaryVal}>{selectedCatMeta.label}</Text>
                  </View>
                  <View style={styles.summaryItem}>
                    <Text style={styles.summaryKey}>Severity</Text>
                    <Text style={[styles.summaryVal, { color: severityMeta.color }]}>
                      {severityMeta.label}
                    </Text>
                  </View>
                </View>
                <View style={[styles.summaryRow, { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: Theme.colors.borderLight }]}>
                  <View style={styles.summaryItem}>
                    <Text style={styles.summaryKey}>Identity</Text>
                    <Text style={styles.summaryVal}>{isAnonymous ? 'Anonymous' : 'Attributed'}</Text>
                  </View>
                  <View style={styles.summaryItem}>
                    <Text style={styles.summaryKey}>Evidence</Text>
                    <Text style={styles.summaryVal}>
                      {attachedPhoto ? '1 Image Attached' : 'Text Only'}
                    </Text>
                  </View>
                </View>
              </View>

              {/* Nearby Mapped Facilities */}
              <View style={[styles.contextCard, Theme.shadows.soft]}>
                <View style={styles.contextCardHeader}>
                  <View>
                    <Text style={styles.contextTag}>
                      NEARBY SAFE HAVENS {facilitiesIsDemo ? '(DEMO FALLBACK)' : '(OSM LIVE)'}
                    </Text>
                    <Text style={styles.contextTitle}>Police & Medical Support</Text>
                  </View>
                </View>

                {nearbyFacilities.map((fac) => (
                  <View key={fac.id} style={styles.facilityRow}>
                    <View
                      style={[
                        styles.facilityBadge,
                        {
                          backgroundColor:
                            fac.type === 'police'
                              ? Theme.colors.cyanLight
                              : fac.type === 'hospital'
                              ? Theme.colors.emeraldBg
                              : Theme.colors.canvasSubtle,
                        },
                      ]}
                    >
                      <Ionicons
                        name={
                          fac.type === 'police'
                            ? 'shield'
                            : fac.type === 'hospital'
                            ? 'medkit'
                            : 'train'
                        }
                        size={14}
                        color={
                          fac.type === 'police'
                            ? Theme.colors.cyanDark
                            : fac.type === 'hospital'
                            ? Theme.colors.emerald
                            : Theme.colors.textPrimary
                        }
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.facilityName} numberOfLines={1}>{fac.name}</Text>
                      <Text style={styles.facilityAddress} numberOfLines={1}>{fac.address}</Text>
                    </View>
                    <Text style={styles.facilityDist}>{formatDistance(fac.distanceMeters)}</Text>
                  </View>
                ))}
              </View>

              {/* Reporting Guidance */}
              <View style={[styles.guidanceCard, Theme.shadows.soft]}>
                <View style={styles.guidanceHeader}>
                  <Ionicons name="shield-checkmark-outline" size={16} color={Theme.colors.teal} />
                  <Text style={styles.guidanceTitle}>Reporting Guidance & Emergency Protocol</Text>
                </View>
                <Text style={styles.guidanceBullet}>
                  • Verify the pin matches the hazardous street segment before submitting.
                </Text>
                <Text style={styles.guidanceBullet}>
                  • Avoid entering personally identifiable names or license plates unless strictly relevant.
                </Text>
                <Text style={styles.guidanceBullet}>
                  • If you are currently in immediate physical danger, use CRITICAL SOS or dial local emergency services immediately.
                </Text>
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
  primaryColumn: {
    width: '100%',
  },
  widePrimaryColumn: {
    flex: 1.35,
  },
  secondaryColumn: {
    width: '100%',
    gap: 16,
  },
  wideSecondaryColumn: {
    flex: 0.95,
  },
  formPanel: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 22,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.crimsonBg,
    borderWidth: 1,
    borderColor: Theme.colors.crimsonBorder,
    borderRadius: Theme.radii.md,
    padding: 12,
    marginBottom: 16,
    gap: 8,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    color: Theme.colors.crimson,
    fontWeight: '600',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 10,
    marginTop: 6,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    letterSpacing: -0.2,
  },
  sectionSub: {
    fontSize: 12,
    color: Theme.colors.textSecondary,
    marginTop: 1,
  },
  reqPill: {
    backgroundColor: Theme.colors.tealLight,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: Theme.radii.full,
  },
  reqPillText: {
    fontSize: 9,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 0.5,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 20,
  },
  categoryCard: {
    width: '48%',
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    padding: 12,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
  },
  desktopCategoryCard: {
    width: '31.8%',
  },
  selectedCategoryCard: {
    borderColor: Theme.colors.teal,
    backgroundColor: Theme.colors.tealLight,
  },
  catTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  catIconBox: {
    width: 32,
    height: 32,
    borderRadius: Theme.radii.sm,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  selectedCatIconBox: {
    borderColor: Theme.colors.tealBorder,
  },
  catLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  selectedCatLabel: {
    color: Theme.colors.tealDark,
  },
  catDesc: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    marginTop: 2,
    lineHeight: 15,
  },
  severityTagPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: Theme.radii.full,
    borderWidth: 1,
  },
  severityTagText: {
    fontSize: 10,
    fontWeight: '800',
  },
  severityRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  severityCard: {
    flex: 1,
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    padding: 12,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
  },
  sevLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 3,
  },
  sevDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  sevTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textSecondary,
  },
  sevSub: {
    fontSize: 10,
    color: Theme.colors.textMuted,
  },
  timingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 14,
  },
  timingChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: Theme.radii.full,
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  activeTimingChip: {
    backgroundColor: Theme.colors.obsidian,
    borderColor: Theme.colors.obsidian,
  },
  timingChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.textSecondary,
  },
  activeTimingChipText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  customTimeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    borderRadius: Theme.radii.md,
    paddingHorizontal: 12,
    marginBottom: 14,
    height: 42,
  },
  customTimeInput: {
    flex: 1,
    fontSize: 13,
    color: Theme.colors.textPrimary,
  },
  charCount: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.textMuted,
  },
  textAreaWrapper: {
    backgroundColor: '#FFFFFF',
    borderRadius: Theme.radii.md,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
    padding: 12,
    marginBottom: 6,
  },
  errorBorder: {
    borderColor: Theme.colors.crimson,
  },
  textArea: {
    fontSize: 13,
    color: Theme.colors.textPrimary,
    minHeight: 92,
    textAlignVertical: 'top',
    lineHeight: 20,
  },
  inlineError: {
    fontSize: 12,
    color: Theme.colors.crimson,
    fontWeight: '500',
    marginBottom: 12,
  },
  twoColSubRow: {
    marginTop: 12,
    marginBottom: 16,
  },
  subLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  optText: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.textMuted,
  },
  uploadDropzone: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1.5,
    borderColor: Theme.colors.borderCard,
    borderStyle: 'dashed',
    borderRadius: Theme.radii.md,
    padding: 14,
  },
  uploadTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  uploadSub: {
    fontSize: 11,
    color: Theme.colors.textMuted,
    marginTop: 1,
  },
  browseBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: Theme.radii.sm,
  },
  browseBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
  photoPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
    borderRadius: Theme.radii.md,
    padding: 10,
    gap: 8,
  },
  photoThumb: {
    width: 48,
    height: 48,
    borderRadius: Theme.radii.sm,
  },
  photoPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: Theme.radii.sm,
    backgroundColor: Theme.colors.tealLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoName: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  photoMeta: {
    fontSize: 11,
    color: Theme.colors.tealDark,
    marginTop: 2,
  },
  photoActionBtn: {
    padding: 8,
    borderRadius: Theme.radii.sm,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  privacyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Theme.colors.canvas,
    padding: 14,
    borderRadius: Theme.radii.md,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    marginBottom: 18,
  },
  privacyIconBox: {
    width: 34,
    height: 34,
    borderRadius: Theme.radii.sm,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
    borderWidth: 1,
    borderColor: Theme.colors.borderLight,
  },
  privacyTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  privacySub: {
    fontSize: 11,
    color: Theme.colors.textSecondary,
    marginTop: 2,
    lineHeight: 15,
  },
  submitBtn: {
    width: '100%',
  },
  contextCard: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  contextCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  contextTag: {
    fontSize: 10,
    fontWeight: '800',
    color: Theme.colors.textMuted,
    letterSpacing: 0.8,
  },
  contextTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 2,
  },
  cardHeaderBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  resetPinBtn: {
    backgroundColor: Theme.colors.tealLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Theme.radii.sm,
    borderWidth: 1,
    borderColor: Theme.colors.tealBorder,
  },
  resetPinText: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.tealDark,
  },
  iconPillBtn: {
    width: 30,
    height: 30,
    borderRadius: Theme.radii.sm,
    backgroundColor: Theme.colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
  },
  previewMap: {
    height: 230,
    borderRadius: Theme.radii.md,
  },
  coordsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    gap: 6,
  },
  coordsAddress: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.textPrimary,
  },
  coordsNumeric: {
    fontSize: 11,
    fontWeight: '600',
    color: Theme.colors.cyanDark,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 10,
  },
  summaryItem: {
    flex: 1,
  },
  summaryKey: {
    fontSize: 10,
    fontWeight: '700',
    color: Theme.colors.textMuted,
    textTransform: 'uppercase',
  },
  summaryVal: {
    fontSize: 13,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
    marginTop: 2,
  },
  facilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: Theme.colors.borderLight,
    gap: 10,
  },
  facilityBadge: {
    width: 30,
    height: 30,
    borderRadius: Theme.radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  facilityName: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  facilityAddress: {
    fontSize: 11,
    color: Theme.colors.textMuted,
  },
  facilityDist: {
    fontSize: 11,
    fontWeight: '700',
    color: Theme.colors.teal,
  },
  guidanceCard: {
    backgroundColor: Theme.colors.obsidian,
    borderRadius: Theme.radii.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: Theme.colors.obsidianBorder,
  },
  guidanceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  guidanceTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  guidanceBullet: {
    fontSize: 11,
    color: Theme.colors.textInverseSecondary,
    lineHeight: 17,
    marginTop: 4,
  },
  confirmationCard: {
    backgroundColor: Theme.colors.surfaceLight,
    borderRadius: Theme.radii.lg,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1.5,
  },
  confirmationIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  confirmationTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Theme.colors.textPrimary,
    textAlign: 'center',
    marginBottom: 4,
  },
  confirmationRef: {
    fontSize: 11,
    fontWeight: '800',
    color: Theme.colors.teal,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  confirmationBody: {
    fontSize: 13,
    color: Theme.colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
    marginBottom: 18,
  },
  confirmationMetaBox: {
    width: '100%',
    backgroundColor: Theme.colors.canvas,
    borderRadius: Theme.radii.md,
    padding: 14,
    borderWidth: 1,
    borderColor: Theme.colors.borderCard,
    marginBottom: 20,
    gap: 8,
  },
  confMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  confMetaKey: {
    fontSize: 12,
    fontWeight: '600',
    color: Theme.colors.textMuted,
  },
  confMetaVal: {
    fontSize: 12,
    fontWeight: '700',
    color: Theme.colors.textPrimary,
  },
  confirmationActions: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
});

export default IncidentReportScreen;
