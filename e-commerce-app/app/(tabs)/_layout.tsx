import { Tabs } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCartStore } from '../../src/features/cart/store';
import { theme } from '../../src/theme';

export default function TabLayout() {
  const insets = useSafeAreaInsets();
  const cartCount = useCartStore((state) =>
    state.items.reduce((total, item) => total + item.quantity, 0),
  );

  return (
    <Tabs
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.muted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600', marginBottom: 3 },
        tabBarStyle: {
          height: 66 + insets.bottom,
          paddingTop: 7,
          paddingBottom: insets.bottom,
          borderTopColor: theme.colors.line,
          backgroundColor: theme.colors.surface,
        },
        tabBarIcon: ({ focused, size }) => (
          <Feather
            name={
              route.name === 'cart'
                ? 'shopping-bag'
                : route.name === 'profile'
                  ? 'user'
                  : 'home'
            }
            color={focused ? theme.colors.primary : theme.colors.muted}
            size={size}
          />
        ),
      })}
    >
      <Tabs.Screen name="index" options={{ title: 'Discover' }} />
      <Tabs.Screen
        name="cart"
        options={{
          title: 'Bag',
          tabBarBadge: cartCount > 0 ? cartCount : undefined,
          tabBarBadgeStyle: { backgroundColor: theme.colors.accent, color: theme.colors.ink },
        }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Account' }} />
    </Tabs>
  );
}
