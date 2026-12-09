import { useQueryClient, useQuery } from '@tanstack/react-query';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import ErrorState from '../../src/components/ErrorState';
import LoadingState from '../../src/components/LoadingState';
import SensitiveScreenFallback from '../../src/components/SensitiveScreenFallback';
import {
  deleteProfileImage,
  fetchCurrentUser,
  login,
  register,
} from '../../src/features/auth/api';
import {
  establishSession,
  logoutSession,
} from '../../src/features/auth/session-manager';
import { useAuthStore } from '../../src/features/auth/store';
import { useSensitiveScreenProtection } from '../../src/features/lib/sensitive-screen-protection';
import {
  clearPendingOrderLinkIntent,
  consumePendingOrderLinkIntent,
  getPendingOrderLinkIntent,
} from '../../src/features/lib/pending-order-link-intent';
import { loginSchema, registerSchema } from '../../src/features/auth/validation';
import {
  selectImage,
  type ImageSource,
} from '../../src/features/media/image-picker';
import { ImagePreview } from '../../src/features/media/image-preview';
import type { ImagePickerAsset } from 'expo-image-picker';
import {
  AvatarUploadCancelledError,
  AvatarUploadError,
  uploadProfileImage,
} from '../../src/features/media/image-upload';
import { processProfileImage } from '../../src/features/media/image-processor';
import { requestNotificationPermissionAfterLogin } from '../../src/features/notifications/push-notification-service';
import {
  stageProfileImage,
  type ProfileImageState,
} from '../../src/features/media/profile-image-state';
import { theme } from '../../src/theme';

type AuthMode = 'login' | 'register';
type ImageUploadStage = 'idle' | 'processing' | 'uploading';
type AvatarModal = 'actions' | 'confirm-delete' | 'viewer' | null;

export default function ProfileScreen() {
  const protectionStatus = useSensitiveScreenProtection('profile');
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((state) => state.accessToken);
  const userRole = useAuthStore((state) => state.userRole);
  const setAccessToken = useAuthStore((state) => state.setAccessToken);
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [profileImage, setProfileImage] = useState<ProfileImageState>({
    currentUri: null,
    selectedUri: null,
  });
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageSource, setImageSource] = useState<ImageSource | null>(null);
  const [settingsRequired, setSettingsRequired] = useState(false);
  const [selectedAsset, setSelectedAsset] = useState<ImagePickerAsset | null>(null);
  const [uploadStage, setUploadStage] = useState<ImageUploadStage>('idle');
  const [uploadProgress, setUploadProgress] = useState({
    percentage: 0,
    bytesSent: 0,
    totalBytes: 0,
  });
  const [retryableUpload, setRetryableUpload] = useState(false);
  const [avatarModal, setAvatarModal] = useState<AvatarModal>(null);
  const [deletingAvatar, setDeletingAvatar] = useState(false);
  const [pendingOrderLink, setPendingOrderLink] = useState(
    () => getPendingOrderLinkIntent()?.path ?? null,
  );
  const uploadInFlight = useRef(false);
  const uploadController = useRef<AbortController | null>(null);

  const profile = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: ({ signal }) => fetchCurrentUser(accessToken ?? '', signal),
    enabled: Boolean(accessToken),
  });
  const savedAvatarUri =
    profileImage.currentUri ?? profile.data?.avatarUrl ?? null;
  const displayedAvatarUri = profileImage.selectedUri ?? savedAvatarUri;
  const hasSavedAvatar = Boolean(savedAvatarUri);

  useFocusEffect(
    useCallback(() => {
      setPendingOrderLink(getPendingOrderLinkIntent()?.path ?? null);
      return () => {
        clearPendingOrderLinkIntent();
      };
    }, []),
  );

  useEffect(
    () => () => {
      uploadController.current?.abort();
    },
    [],
  );

  async function submitAuth() {
    setFormError(null);
    const schema = mode === 'register' ? registerSchema : loginSchema;
    const result = schema.safeParse({ email, password });
    if (!result.success) {
      setFormError(result.error.issues[0]?.message ?? 'Check your email and password.');
      return;
    }

    if (mode === 'register' && password !== confirmPassword) {
      setFormError('Those passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const authRequest =
        mode === 'register'
          ? register(result.data.email, result.data.password)
          : login(result.data.email, result.data.password);
      const authResponse = await authRequest;
      await establishSession(Promise.resolve(authResponse));
      void requestNotificationPermissionAfterLogin(
        authResponse.accessToken,
        authResponse.user.id,
      ).catch((error: unknown) => {
        console.error(
          'Could not register this device for push notifications.',
          error,
        );
      });
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
      setPassword('');
      setConfirmPassword('');
      const returnRoute = consumePendingOrderLinkIntent(authResponse.user.id);
      setPendingOrderLink(null);
      if (returnRoute?.pathname === '/orders/[id]') {
        router.replace(returnRoute);
      }
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Could not sign in right now.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    setFormError(null);
    clearPendingOrderLinkIntent();
    setPendingOrderLink(null);
    uploadController.current?.abort();
    setBusy(true);
    try {
      await logoutSession();
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Could not sign out right now.',
      );
    } finally {
      setAccessToken(null);
      setProfileImage({ currentUri: null, selectedUri: null });
      setSelectedAsset(null);
      setImageError(null);
      setSettingsRequired(false);
      setRetryableUpload(false);
      queryClient.removeQueries({ queryKey: ['auth', 'me'] });
      queryClient.removeQueries({ queryKey: ['orders'] });
      setBusy(false);
    }
  }

  async function chooseProfileImage(source: ImageSource) {
    setImageError(null);
    setSettingsRequired(false);
    setImageSource(source);
    try {
      const result = await selectImage(source);
      if (result.success) {
        setSelectedAsset(result.asset);
        setRetryableUpload(false);
        setUploadProgress({ percentage: 0, bytesSent: 0, totalBytes: 0 });
        setProfileImage((current) =>
          stageProfileImage(current, result.asset.uri),
        );
        void uploadSelectedImage(result.asset);
      } else if (result.reason === 'permission-denied') {
        setImageError(result.message);
        setSettingsRequired(!result.canAskAgain);
      } else if (result.reason !== 'cancelled') {
        setImageError(result.message ?? 'Unable to select an image. Please try again.');
      }
    } catch {
      setImageError('Unable to select an image. Please try again.');
    } finally {
      setImageSource(null);
    }
  }

  async function openDeviceSettings() {
    try {
      await Linking.openSettings();
    } catch {
      setImageError('Could not open Settings. Please update this permission in your device settings.');
    }
  }

  function openAvatar() {
    setAvatarModal(
      profileImage.selectedUri || hasSavedAvatar ? 'viewer' : 'actions',
    );
  }

  function confirmDeleteAvatar() {
    setAvatarModal('confirm-delete');
  }

  async function deleteAvatar() {
    if (!accessToken || deletingAvatar) {
      return;
    }

    setAvatarModal(null);
    setDeletingAvatar(true);
    setImageError(null);
    try {
      await deleteProfileImage(accessToken);
      setProfileImage({ currentUri: null, selectedUri: null });
      setSelectedAsset(null);
      setRetryableUpload(false);
      if (profile.data) {
        queryClient.setQueryData(['auth', 'me'], {
          ...profile.data,
          avatarUrl: null,
        });
      }
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    } catch (error) {
      setImageError(
        error instanceof Error
          ? error.message
          : 'Could not delete the profile photo.',
      );
    } finally {
      setDeletingAvatar(false);
    }
  }

  async function uploadSelectedImage(asset: ImagePickerAsset) {
    if (uploadInFlight.current) {
      return;
    }

    uploadInFlight.current = true;
    const controller = new AbortController();
    uploadController.current = controller;
    setImageError(null);
    setRetryableUpload(false);

    try {
      setUploadStage('processing');
      const processedImage = await processProfileImage(
        asset.uri,
        asset.width,
        asset.height,
      );
      if (controller.signal.aborted) {
        throw new AvatarUploadCancelledError();
      }

      const apiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
      if (!apiUrl || !accessToken) {
        throw new AvatarUploadError(
          'Sign in and configure the API URL before uploading a profile photo.',
          null,
          false,
        );
      }

      setUploadStage('uploading');
      const uploaded = await uploadProfileImage({
        uri: processedImage.uri,
        accessToken,
        apiUrl,
        signal: controller.signal,
        onProgress: setUploadProgress,
      });

      setProfileImage({ currentUri: uploaded.url, selectedUri: null });
      setSelectedAsset(null);
      await queryClient.invalidateQueries({ queryKey: ['auth', 'me'] });
    } catch (error) {
      if (
        error instanceof AvatarUploadCancelledError ||
        controller.signal.aborted
      ) {
        setImageError(
          'Upload cancelled. The server may have received the image already; retrying is safe.',
        );
        setRetryableUpload(true);
      } else {
        setImageError(
          error instanceof Error
            ? error.message
            : 'Could not upload the profile photo.',
        );
        setRetryableUpload(
          error instanceof AvatarUploadError && error.retryable,
        );
      }
    } finally {
      if (uploadController.current === controller) {
        uploadController.current = null;
      }
      uploadInFlight.current = false;
      setUploadStage('idle');
    }
  }

  function cancelUpload() {
    uploadController.current?.abort();
  }

  if (protectionStatus !== 'protected') {
    return (
      <SensitiveScreenFallback
        status={protectionStatus}
        onExit={() => router.replace('/')}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      <KeyboardAvoidingView
        behavior={
          Platform.OS === 'ios'
            ? 'padding'
            : Platform.OS === 'android'
              ? 'height'
              : undefined
        }
        style={styles.keyboardAvoiding}
      >
        <ScrollView
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.content}
        >
        <View style={styles.topRow}>
          <View>
            <Text style={styles.eyebrow}>A LITTLE ABOUT YOU</Text>
            <Text style={styles.title}>Your account</Text>
          </View>
          <Text style={styles.brand}>S.</Text>
        </View>

        <View style={styles.welcomeCard}>
          <Text style={styles.welcomeTitle}>Keep the good things close.</Text>
          <Text style={styles.welcomeCopy}>
            Sign in to your account to place an order and view your order history.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/orders')}
            style={styles.ordersLink}
          >
            <Text style={styles.ordersLinkText}>View your orders  ↗</Text>
          </Pressable>
          {accessToken ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/notifications')}
              style={styles.ordersLink}
            >
              <Text style={styles.ordersLinkText}>View notifications  ↗</Text>
            </Pressable>
          ) : null}
        </View>

        {accessToken ? (
          profile.isLoading ? (
            <View style={styles.accountLoading}>
              <LoadingState label="Checking your account…" />
            </View>
          ) : profile.isError ? (
            <View style={styles.accountCard}>
              <ErrorState
                message={
                  profile.error instanceof Error
                    ? profile.error.message
                    : 'Your profile could not be loaded.'
                }
                onRetry={() => void profile.refetch()}
              />
              <Button
                title="Sign out"
                variant="secondary"
                onPress={() => void signOut()}
                loading={busy}
              />
            </View>
          ) : (
            <View style={styles.accountCard}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  hasSavedAvatar
                    ? 'View profile photo'
                    : 'Add a profile photo'
                }
                accessibilityHint={
                  hasSavedAvatar
                    ? 'Opens a larger view of your profile photo.'
                    : 'Opens photo options.'
                }
                onPress={openAvatar}
                style={styles.avatarTrigger}
              >
                <ImagePreview
                  uri={displayedAvatarUri}
                  placeholderText={profile.data?.email.charAt(0).toUpperCase() ?? 'M'}
                  accessibilityLabel={
                    profileImage.selectedUri
                      ? 'Selected profile image preview'
                      : 'Profile image'
                  }
                />
              </Pressable>
              <Text style={styles.imageHint}>
                {profileImage.selectedUri
                  ? 'Previewing your selected photo.'
                  : hasSavedAvatar
                    ? 'Tap your photo to view it.'
                    : 'Tap the avatar to take or choose a photo.'}
              </Text>
              <Button
                title="Edit photo"
                variant="secondary"
                onPress={() => setAvatarModal('actions')}
                disabled={
                  imageSource !== null ||
                  deletingAvatar
                }
                loading={deletingAvatar}
                style={styles.editPhotoButton}
              />
              {uploadStage === 'uploading' ? (
                <View style={styles.uploadProgress}>
                  <Text
                    accessibilityLiveRegion="polite"
                    style={styles.imageHint}
                  >
                    Uploading profile photo: {uploadProgress.percentage}%
                  </Text>
                  <View
                    accessibilityRole="progressbar"
                    accessibilityValue={{
                      min: 0,
                      max: 100,
                      now: uploadProgress.percentage,
                    }}
                    style={styles.progressTrack}
                  >
                    <View
                      style={[
                        styles.progressFill,
                        { width: `${uploadProgress.percentage}%` },
                      ]}
                    />
                  </View>
                </View>
              ) : null}
              {settingsRequired ? (
                <Button
                  title="Open device Settings"
                  variant="quiet"
                  onPress={() => void openDeviceSettings()}
                  style={styles.settingsButton}
                />
              ) : null}
            {/* <Text style={styles.imageDisclosure}>
              Your profile photo is saved to your account when the upload succeeds.
            </Text> */}
              {imageError ? (
                <Text accessibilityLiveRegion="polite" style={styles.error}>
                  {imageError}
                </Text>
              ) : null}
              <Text style={styles.accountEyebrow}>SIGNED IN AS</Text>
              <Text style={styles.accountEmail}>{profile.data?.email}</Text>
              <Text style={styles.accountNote}>
                Your account is ready for all the things you find here.
              </Text>
              {userRole === 'staff' ? (
                <Button
                  title="Manage customer orders"
                  variant="secondary"
                  onPress={() => router.push('/staff/orders')}
                  style={styles.staffOrdersButton}
                />
              ) : null}
              {formError ? <Text style={styles.error}>{formError}</Text> : null}
              <Button
                title="Sign out"
                variant="secondary"
                onPress={() => void signOut()}
                loading={busy}
                style={styles.signOut}
              />
            </View>
          )
        ) : (
          <View style={styles.formCard}>
            <View style={styles.modeTabs}>
              {(['login', 'register'] as const).map((authMode) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: mode === authMode }}
                  key={authMode}
                  onPress={() => {
                    setMode(authMode);
                    setFormError(null);
                  }}
                  style={[
                    styles.modeTab,
                    mode === authMode && styles.modeTabSelected,
                  ]}
                >
                  <Text
                    style={[
                      styles.modeLabel,
                      mode === authMode && styles.modeLabelSelected,
                    ]}
                  >
                    {authMode === 'login' ? 'Sign in' : 'Create account'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Text style={styles.formTitle}>
              {mode === 'login' ? 'Welcome back.' : 'Join the good list.'}
            </Text>
            <Text style={styles.formCopy}>
              {mode === 'login'
                ? 'Sign in to pick up where you left off.'
                : 'A few details and you’re all set.'}
            </Text>

            <Text style={styles.fieldLabel}>EMAIL</Text>
            <TextInput
              accessibilityLabel="Email address"
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              onChangeText={setEmail}
              placeholder="you@example.com"
              placeholderTextColor={theme.colors.muted}
              returnKeyType="next"
              style={styles.input}
              value={email}
            />

            <Text style={styles.fieldLabel}>PASSWORD</Text>
            <TextInput
              accessibilityLabel="Password"
              autoCapitalize="none"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              onChangeText={setPassword}
              onSubmitEditing={() => void submitAuth()}
              placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'}
              placeholderTextColor={theme.colors.muted}
              returnKeyType="done"
              secureTextEntry
              style={styles.input}
              value={password}
            />

            {mode === 'register' ? (
              <>
                <Text style={styles.fieldLabel}>CONFIRM PASSWORD</Text>
                <TextInput
                  accessibilityLabel="Confirm password"
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={setConfirmPassword}
                  onSubmitEditing={() => void submitAuth()}
                  placeholder="Type it once more"
                  placeholderTextColor={theme.colors.muted}
                  returnKeyType="done"
                  secureTextEntry
                  style={styles.input}
                  value={confirmPassword}
                />
              </>
            ) : null}

            {formError ? <Text style={styles.error}>{formError}</Text> : null}
            <Button
              title={mode === 'login' ? 'Sign in' : 'Create account'}
              loading={busy}
              disabled={busy}
              onPress={() => void submitAuth()}
              style={styles.submitButton}
            />
            <Text style={styles.privacy}>
              Your password is never saved on this device.
            </Text>
            {pendingOrderLink ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  clearPendingOrderLinkIntent();
                  setPendingOrderLink(null);
                }}
                style={styles.cancelOrderLink}
              >
                <Text style={styles.cancelOrderLinkText}>
                  Cancel opening this order
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}

        <Text style={styles.footerNote}>Thoughtfully chosen. Yours to enjoy.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
      <Modal
        visible={avatarModal !== null}
        transparent={avatarModal !== 'viewer'}
        animationType={avatarModal === 'viewer' ? 'fade' : 'slide'}
        onRequestClose={() => setAvatarModal(null)}
      >
        {avatarModal === 'viewer' ? (
          <View style={styles.photoViewer}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo"
              onPress={() => setAvatarModal(null)}
              style={styles.photoViewerClose}
            >
              <Text style={styles.photoViewerCloseText}>Close</Text>
            </Pressable>
            {displayedAvatarUri ? (
              <Image
                accessibilityLabel="Profile photo"
                resizeMode="contain"
                source={{ uri: displayedAvatarUri }}
                style={styles.photoViewerImage}
              />
            ) : null}
          </View>
        ) : (
          <View style={styles.actionSheetOverlay}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close photo options"
              onPress={() => setAvatarModal(null)}
              style={styles.actionSheetBackdrop}
            />
            <View style={styles.actionSheet}>
              <View style={styles.actionSheetHandle} />
              {avatarModal === 'confirm-delete' ? (
                <>
                  <Text style={styles.actionSheetTitle}>
                    Delete profile photo?
                  </Text>
                  <Text style={styles.deletePhotoConfirmation}>
                    This will remove your profile photo from your account.
                  </Text>
                  <View style={styles.imageActions}>
                    <Button
                      title="Cancel"
                      variant="secondary"
                      onPress={() => setAvatarModal(null)}
                      style={styles.imageAction}
                    />
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void deleteAvatar()}
                      style={styles.confirmDeleteButton}
                    >
                      <Text style={styles.confirmDeleteText}>Delete photo</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.actionSheetTitle}>
                    {hasSavedAvatar
                      ? 'Edit profile photo'
                      : 'Add a profile photo'}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={
                      imageSource !== null ||
                      uploadStage !== 'idle' ||
                      deletingAvatar
                    }
                    onPress={() => {
                      setAvatarModal(null);
                      void chooseProfileImage('camera');
                    }}
                    style={styles.actionSheetOption}
                  >
                    <Text style={styles.actionSheetOptionText}>Take photo</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    disabled={
                      imageSource !== null ||
                      uploadStage !== 'idle' ||
                      deletingAvatar
                    }
                    onPress={() => {
                      setAvatarModal(null);
                      void chooseProfileImage('library');
                    }}
                    style={styles.actionSheetOption}
                  >
                    <Text style={styles.actionSheetOptionText}>
                      Choose from gallery
                    </Text>
                  </Pressable>
                  {uploadStage !== 'idle' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setAvatarModal(null);
                        cancelUpload();
                      }}
                      style={styles.actionSheetOption}
                    >
                      <Text style={styles.deletePhotoText}>Cancel upload</Text>
                    </Pressable>
                  ) : null}
                  {selectedAsset && retryableUpload && uploadStage === 'idle' ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setAvatarModal(null);
                        void uploadSelectedImage(selectedAsset);
                      }}
                      style={styles.actionSheetOption}
                    >
                      <Text style={styles.actionSheetOptionText}>
                        Retry upload
                      </Text>
                    </Pressable>
                  ) : null}
                  {hasSavedAvatar && uploadStage === 'idle' ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={deletingAvatar}
                      onPress={confirmDeleteAvatar}
                      style={styles.actionSheetOption}
                    >
                      <Text style={styles.deletePhotoText}>Delete photo</Text>
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setAvatarModal(null)}
                    style={[styles.actionSheetOption, styles.actionSheetCancel]}
                  >
                    <Text style={styles.actionSheetOptionText}>Cancel</Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        )}
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  keyboardAvoiding: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 60,
  },
  eyebrow: { color: theme.colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.5 },
  title: { marginTop: 4, color: theme.colors.ink, fontSize: 27, fontWeight: '700', letterSpacing: -0.8 },
  brand: { color: theme.colors.primary, fontSize: 28, fontWeight: '800' },
  welcomeCard: {
    marginTop: 16,
    padding: 20,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.primary,
  },
  welcomeTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  welcomeCopy: { marginTop: 6, color: '#E1E9E0', fontSize: 13, lineHeight: 19 },
  ordersLink: { alignSelf: 'flex-start', marginTop: 15 },
  ordersLinkText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  formCard: {
    marginTop: 18,
    padding: 18,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
  },
  modeTabs: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.background,
  },
  modeTab: { flex: 1, paddingVertical: 10, borderRadius: theme.radius.pill, alignItems: 'center' },
  modeTabSelected: { backgroundColor: theme.colors.surface },
  modeLabel: { color: theme.colors.muted, fontSize: 12, fontWeight: '600' },
  modeLabelSelected: { color: theme.colors.ink },
  formTitle: { marginTop: 20, color: theme.colors.ink, fontSize: 22, fontWeight: '700' },
  formCopy: { marginTop: 4, marginBottom: 18, color: theme.colors.muted, fontSize: 13 },
  fieldLabel: { marginTop: 13, marginBottom: 7, color: theme.colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.2 },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.small,
    color: theme.colors.ink,
    backgroundColor: '#FDFDFC',
    fontSize: 14,
  },
  error: { marginTop: 12, color: theme.colors.danger, fontSize: 12, lineHeight: 18 },
  submitButton: { marginTop: 20 },
  privacy: { marginTop: 12, color: theme.colors.muted, fontSize: 11, textAlign: 'center' },
  cancelOrderLink: { alignSelf: 'center', marginTop: 14, padding: 8 },
  cancelOrderLinkText: {
    color: theme.colors.muted,
    fontSize: 12,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  accountLoading: { minHeight: 180, marginTop: 16 },
  accountCard: {
    marginTop: 18,
    padding: 22,
    alignItems: 'center',
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surface,
  },
  avatarTrigger: { borderRadius: theme.radius.pill },
  imageHint: { marginTop: 10, color: theme.colors.muted, fontSize: 12, textAlign: 'center' },
  editPhotoButton: { width: 180, marginTop: 12 },
  imageActions: {
    width: '100%',
    marginTop: 12,
    flexDirection: 'row',
    gap: 8,
  },
  imageAction: { flex: 1, minHeight: 44, paddingHorizontal: 10 },
  settingsButton: { width: '100%', marginTop: 10 },
  uploadProgress: { width: '100%', marginTop: 8 },
  progressTrack: {
    height: 7,
    overflow: 'hidden',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.line,
  },
  progressFill: {
    height: '100%',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.primary,
  },
  imageDisclosure: {
    marginTop: 10,
    color: theme.colors.muted,
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
  },
  actionSheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
  },
  actionSheetBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  actionSheet: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
    borderTopLeftRadius: theme.radius.large,
    borderTopRightRadius: theme.radius.large,
    backgroundColor: theme.colors.surface,
  },
  actionSheetHandle: {
    width: 38,
    height: 4,
    alignSelf: 'center',
    marginBottom: 16,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.line,
  },
  actionSheetTitle: {
    marginBottom: 8,
    color: theme.colors.ink,
    fontSize: 16,
    fontWeight: '700',
  },
  actionSheetOption: {
    minHeight: 52,
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.colors.line,
  },
  actionSheetOptionText: {
    color: theme.colors.ink,
    fontSize: 15,
    fontWeight: '600',
  },
  deletePhotoConfirmation: {
    marginBottom: 8,
    color: theme.colors.muted,
    fontSize: 13,
    lineHeight: 19,
  },
  deletePhotoText: {
    color: theme.colors.danger,
    fontSize: 15,
    fontWeight: '600',
  },
  confirmDeleteButton: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.danger,
  },
  confirmDeleteText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  actionSheetCancel: {
    alignItems: 'center',
    marginTop: 8,
    borderBottomWidth: 0,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surfaceMuted,
  },
  photoViewer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#000000',
  },
  photoViewerClose: {
    position: 'absolute',
    zIndex: 1,
    top: Platform.OS === 'ios' ? 54 : 26,
    right: 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: theme.radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
  },
  photoViewerCloseText: { color: '#FFFFFF', fontSize: 14, fontWeight: '600' },
  photoViewerImage: { width: '100%', height: '82%' },
  accountEyebrow: { marginTop: 16, color: theme.colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 1.3 },
  accountEmail: { marginTop: 5, color: theme.colors.ink, fontSize: 17, fontWeight: '700' },
  accountNote: { marginTop: 7, color: theme.colors.muted, fontSize: 12, textAlign: 'center', lineHeight: 18 },
  signOut: { width: '100%', marginTop: 19 },
  staffOrdersButton: { marginTop: 16 },
  footerNote: { marginTop: 25, color: theme.colors.muted, fontSize: 11, textAlign: 'center' },
});