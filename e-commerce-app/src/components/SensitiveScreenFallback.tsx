import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from './Button';
import type { ScreenProtectionStatus } from '../features/lib/sensitive-screen-protection';
import { theme } from '../theme';

interface SensitiveScreenFallbackProps {
  status: Exclude<ScreenProtectionStatus, 'protected'>;
  onExit: () => void;
}

export default function SensitiveScreenFallback({
  status,
  onExit,
}: SensitiveScreenFallbackProps) {
  const isPending = status === 'pending';

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <View style={styles.content}>
        {isPending ? (
          <ActivityIndicator color={theme.colors.primary} />
        ) : null}
        <Text style={styles.title}>
          {isPending ? 'Securing this screen…' : 'Sensitive content is hidden'}
        </Text>
        <Text style={styles.copy}>
          {isPending
            ? 'Private information will appear once screen protection is ready.'
            : 'This device could not enable screen-capture protection. Sensitive information stays hidden. Restart the app before trying again.'}
        </Text>
        {!isPending ? (
          <Button title="Go back" onPress={onExit} style={styles.button} />
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  title: {
    marginTop: 16,
    color: theme.colors.ink,
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
  },
  copy: {
    marginTop: 8,
    color: theme.colors.muted,
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  button: {
    marginTop: 20,
    minWidth: 140,
  },
});
