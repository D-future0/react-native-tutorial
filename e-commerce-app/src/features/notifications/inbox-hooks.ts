import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useAuthStore } from '../auth/store';
import {
  fetchNotificationInbox,
  markAllNotificationsRead,
  markNotificationRead,
} from './api';

export const notificationInboxQueryKey = (userId: string | null) => [
  'notifications',
  userId ?? 'signed-out',
  'inbox',
];

export function useNotificationInbox() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  return useInfiniteQuery({
    queryKey: notificationInboxQueryKey(userId),
    queryFn: ({ pageParam }) => {
      if (!accessToken) throw new Error('Sign in to view notifications.');
      return fetchNotificationInbox(accessToken, pageParam ?? undefined);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(accessToken && userId),
  });
}

export function useMarkNotificationRead() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => {
      if (!accessToken) throw new Error('Sign in to update notifications.');
      return markNotificationRead(accessToken, id);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: notificationInboxQueryKey(userId),
      }),
  });
}

export function useMarkAllNotificationsRead() {
  const accessToken = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.userId);
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => {
      if (!accessToken) throw new Error('Sign in to update notifications.');
      return markAllNotificationsRead(accessToken);
    },
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: notificationInboxQueryKey(userId),
      }),
  });
}
