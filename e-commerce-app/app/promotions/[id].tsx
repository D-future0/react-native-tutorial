import { router, useLocalSearchParams } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import EmptyState from '../../src/components/EmptyState';
import { theme } from '../../src/theme';

const PROMOTION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default function PromotionDetailScreen() {
  const params = useLocalSearchParams<{
    id?: string | string[];
    title?: string | string[];
    message?: string | string[];
    promoCode?: string | string[];
  }>();
  const id = firstParam(params.id);
  const title = firstParam(params.title);
  const message = firstParam(params.message);
  const promoCode = firstParam(params.promoCode);

  if (!id || !PROMOTION_ID_PATTERN.test(id)) {
    return (
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <EmptyState
          title="Promotion unavailable"
          description="This promotion link is not valid."
          action={<Button title="Back to shop" onPress={() => router.replace('/')} />}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} accessibilityRole="button">
          <Text style={styles.back}>‹  Back</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>A SHOPPI OFFER</Text>
        <Text style={styles.title}>{title || 'Promotion'}</Text>
        <Text style={styles.message}>
          {message || 'There are no additional details for this promotion.'}
        </Text>
        {promoCode ? (
          <View style={styles.codeCard}>
            <Text style={styles.codeLabel}>PROMO CODE</Text>
            <Text style={styles.code}>{promoCode}</Text>
          </View>
        ) : null}
        <Text style={styles.note}>
          Promotion details are provided by the notification. Availability and
          redemption are not verified in the app.
        </Text>
        <Button title="Continue shopping" onPress={() => router.replace('/')} />
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  header: {
    minHeight: 56,
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  back: { color: theme.colors.ink, fontSize: 14, fontWeight: '600' },
  content: { flexGrow: 1, padding: 24, paddingTop: 34, justifyContent: 'center' },
  eyebrow: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.5,
  },
  title: { color: theme.colors.ink, fontSize: 30, fontWeight: '800', marginTop: 10 },
  message: { color: theme.colors.muted, fontSize: 16, lineHeight: 24, marginTop: 12 },
  codeCard: {
    marginTop: 26,
    padding: 18,
    borderRadius: theme.radius.medium,
    backgroundColor: theme.colors.surfaceMuted,
    alignItems: 'center',
  },
  codeLabel: {
    color: theme.colors.muted,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
  },
  code: { color: theme.colors.primary, fontSize: 22, fontWeight: '800', marginTop: 8 },
  note: { color: theme.colors.muted, fontSize: 12, lineHeight: 18, marginVertical: 22 },
});
