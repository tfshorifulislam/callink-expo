import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { useAuth } from '@/providers/auth-provider';
import {
  getNotificationConversationId,
  registerForPushNotificationsAsync,
} from '@/services/notifications/push';

export function PushNotificationsGate() {
  const { session } = useAuth();
  const userId = session?.user.id;
  const router = useRouter();
  const handledNotificationIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!userId || Platform.OS === 'web') {
      return;
    }

    let isMounted = true;

    void registerForPushNotificationsAsync(userId);

    const openConversation = (response: Notifications.NotificationResponse) => {
      if (!isMounted) {
        return;
      }

      const notificationId = response.notification.request.identifier;
      if (handledNotificationIdsRef.current.has(notificationId)) {
        return;
      }

      const conversationId = getNotificationConversationId(response);
      if (!conversationId) {
        return;
      }

      handledNotificationIdsRef.current.add(notificationId);
      Notifications.clearLastNotificationResponse();
      router.push({
        pathname: '/(app)/chat/[id]',
        params: { id: conversationId },
      });
    };

    const lastResponse = Notifications.getLastNotificationResponse();
    if (lastResponse) {
      openConversation(lastResponse);
    }

    const subscription =
      Notifications.addNotificationResponseReceivedListener(openConversation);

    return () => {
      isMounted = false;
      subscription.remove();
    };
  }, [router, userId]);

  return null;
}
