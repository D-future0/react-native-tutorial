import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Button from '../../src/components/Button';
import EmptyState from '../../src/components/EmptyState';
import { theme } from '../../src/theme';

export default function PromotionDetailScreen() {
  return (
    <SafeAreaView
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      edges={['top']}
    >
      <EmptyState
        title="Promotion unavailable"
        description="Promotion details cannot be verified right now."
        action={
          <Button title="Back to shop" onPress={() => router.replace('/')} />
        }
      />
    </SafeAreaView>
  );
}
