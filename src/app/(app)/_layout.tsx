import { Stack } from 'expo-router';

import { CallGate } from '@/components/calls/CallGate';
import { PushNotificationsGate } from '@/components/notifications/PushNotificationsGate';

export default function AppLayout() {
  return (
    <>
      <PushNotificationsGate />
      <Stack screenOptions={{ headerShown: false }} />
      <CallGate />
    </>
  );
}
