import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { StyleProp, ViewStyle } from 'react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useCartStore } from '../features/cart/store';
import { theme } from '../theme';

interface CartButtonProps {
  style?: StyleProp<ViewStyle>;
}

export default function CartButton({ style }: CartButtonProps) {
  const cartCount = useCartStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0),
  );

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={
        cartCount > 0
          ? `Open your bag, ${cartCount} ${cartCount === 1 ? 'item' : 'items'}`
          : 'Open your bag'
      }
      onPress={() => router.push('/(tabs)/cart')}
      style={[style, styles.button]}
    >
      <Feather
        name="shopping-bag"
        size={20}
        color={theme.colors.ink}
        accessible={false}
      />
      {cartCount > 0 ? (
        <View style={styles.badge} accessible={false}>
          <Text style={styles.badgeText}>
            {cartCount > 99 ? '99+' : cartCount}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { position: 'relative' },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.surface,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: theme.colors.ink,
    fontSize: 10,
    fontWeight: '800',
  },
});
