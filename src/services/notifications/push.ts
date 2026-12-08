import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import {
  AndroidImportance,
  IosAuthorizationStatus,
} from 'expo-notifications';
import { Platform } from 'react-native';

import {
  registerPushToken,
  unregisterPushToken,
  type PushPlatform,
} from '@/services/api/users.api';
import {
  clearStoredPushToken,
  getStoredPushToken,
  saveStoredPushToken,
} from './push-storage';

const MESSAGES_CHANNEL_ID = 'messages';
const CALLS_CHANNEL_ID = 'calls';

let registeredForUserId: string | null = null;
let registrationPromise: Promise<string | null> | null = null;

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function currentPlatform(): PushPlatform {
  if (Platform.OS === 'ios') {
    return 'ios';
  }
  if (Platform.OS === 'android') {
    return 'android';
  }
  return 'web';
}

function isPermissionGranted(
  permissions: Notifications.NotificationPermissionsStatus
): boolean {
  if (permissions.granted) {
    return true;
  }

  const iosStatus = permissions.ios?.status;
  return (
    iosStatus === IosAuthorizationStatus.PROVISIONAL ||
    iosStatus === IosAuthorizationStatus.EPHEMERAL
  );
}

async function ensureAndroidChannels(): Promise<void> {
  if (Platform.OS !== 'android') {
    return;
  }

  await Notifications.setNotificationChannelAsync(MESSAGES_CHANNEL_ID, {
    name: 'Messages',
    description: 'New message notifications',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#BFD535',
  });

  await Notifications.setNotificationChannelAsync(CALLS_CHANNEL_ID, {
    name: 'Calls',
    description: 'Incoming and missed call notifications',
    importance: AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500],
    lightColor: '#BFD535',
    sound: 'default',
  });
}

export async function registerForPushNotificationsAsync(
  userId: string
): Promise<string | null> {
  if (Platform.OS === 'web') {
    return null;
  }

  if (registeredForUserId === userId) {
    return getStoredPushToken();
  }

  if (registrationPromise) {
    return registrationPromise;
  }

  registrationPromise = (async () => {
    try {
      await ensureAndroidChannels();

      const existing = await Notifications.getPermissionsAsync();
      let permission = existing;

      if (!isPermissionGranted(existing) && existing.canAskAgain) {
        permission = await Notifications.requestPermissionsAsync({
          ios: {
            allowAlert: true,
            allowBadge: false,
            allowSound: true,
          },
        });
      }

      if (!isPermissionGranted(permission)) {
        return null;
      }

      const projectId =
        Constants.expoConfig?.extra?.eas?.projectId ??
        Constants.easConfig?.projectId;

      if (!projectId) {
        console.warn('[push] Expo project ID is not configured');
        return null;
      }

      const { data: token } = await Notifications.getExpoPushTokenAsync({
        projectId,
      });

      const previousToken = await getStoredPushToken();
      await registerPushToken(token, currentPlatform());

      if (previousToken && previousToken !== token) {
        await unregisterPushToken(previousToken).catch(() => {});
      }

      await saveStoredPushToken(token);
      registeredForUserId = userId;

      return token;
    } catch (error) {
      console.warn('[push] Failed to register for push notifications', error);
      return null;
    } finally {
      registrationPromise = null;
    }
  })();

  return registrationPromise;
}

export async function unregisterForPushNotificationsAsync(): Promise<void> {
  registeredForUserId = null;

  if (Platform.OS === 'web') {
    return;
  }

  const token = await getStoredPushToken();
  await clearStoredPushToken();

  if (!token) {
    return;
  }

  try {
    await unregisterPushToken(token);
  } catch (error) {
    console.warn('[push] Failed to remove push token from server', error);
  }
}

export async function forgetPushNotificationsAsync(): Promise<void> {
  registeredForUserId = null;
  await clearStoredPushToken();
}

export function getNotificationConversationId(
  response: Notifications.NotificationResponse
): string | null {
  if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) {
    return null;
  }

  const data = response.notification.request.content.data;
  if (!data) {
    return null;
  }

  if (
    data.type !== 'message' &&
    data.type !== 'missed_call' &&
    data.type !== 'incoming_call'
  ) {
    return null;
  }

  return typeof data.conversationId === 'string' && data.conversationId.length > 0
    ? data.conversationId
    : null;
}
