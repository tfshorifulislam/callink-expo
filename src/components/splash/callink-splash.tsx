import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef } from 'react';
import { Platform, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { CallinkMark } from '@/components/brand/callink-logo';
import { Brand } from '@/constants/brand';

const MIN_VISIBLE_MS = 900;
const EXIT_DURATION_MS = 380;

type CallinkSplashProps = {
  ready: boolean;
  onFinish: () => void;
};

export function CallinkSplash({ ready, onFinish }: CallinkSplashProps) {
  const mountedAt = useRef(0);
  const nativeSplashHidden = useRef(false);
  const exitStarted = useRef(false);

  const overlayOpacity = useSharedValue(1);
  const wordmarkOpacity = useSharedValue(0);
  const wordmarkTranslate = useSharedValue(10);
  const taglineOpacity = useSharedValue(0);
  const taglineTranslate = useSharedValue(10);
  const glowOpacity = useSharedValue(0.14);

  useEffect(() => {
    mountedAt.current = Date.now();
    wordmarkOpacity.value = withDelay(
      140,
      withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }),
    );
    wordmarkTranslate.value = withDelay(
      140,
      withTiming(0, { duration: 520, easing: Easing.out(Easing.cubic) }),
    );
    taglineOpacity.value = withDelay(
      260,
      withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) }),
    );
    taglineTranslate.value = withDelay(
      260,
      withTiming(0, { duration: 520, easing: Easing.out(Easing.cubic) }),
    );
    glowOpacity.value = withDelay(
      80,
      withTiming(0.26, { duration: 760, easing: Easing.out(Easing.cubic) }),
    );
  }, [glowOpacity, taglineOpacity, taglineTranslate, wordmarkOpacity, wordmarkTranslate]);

  useEffect(() => {
    if (!ready || exitStarted.current) {
      return;
    }

    const elapsed = Date.now() - mountedAt.current;
    const delay = Math.max(0, MIN_VISIBLE_MS - elapsed);

    const timeout = setTimeout(() => {
      if (exitStarted.current) {
        return;
      }

      exitStarted.current = true;
      overlayOpacity.value = withTiming(
        0,
        { duration: EXIT_DURATION_MS, easing: Easing.inOut(Easing.cubic) },
        (finished) => {
          if (finished) {
            runOnJS(onFinish)();
          }
        },
      );
    }, delay);

    return () => clearTimeout(timeout);
  }, [onFinish, overlayOpacity, ready]);

  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const wordmarkStyle = useAnimatedStyle(() => ({
    opacity: wordmarkOpacity.value,
    transform: [{ translateY: wordmarkTranslate.value }],
  }));

  const taglineStyle = useAnimatedStyle(() => ({
    opacity: taglineOpacity.value,
    transform: [{ translateY: taglineTranslate.value }],
  }));

  const glowStyle = useAnimatedStyle(() => ({
    opacity: glowOpacity.value,
  }));

  return (
    <Animated.View
      style={[styles.overlay, overlayStyle]}
      onLayout={() => {
        if (Platform.OS !== 'web' && !nativeSplashHidden.current) {
          nativeSplashHidden.current = true;
          SplashScreen.hideAsync().catch(() => {});
        }
      }}>
      <Animated.View style={[styles.glow, glowStyle]} pointerEvents="none" />
      <CallinkMark size={112} />
      <Animated.Text style={[styles.wordmark, wordmarkStyle]}>Callink</Animated.Text>
      <Animated.Text style={[styles.tagline, taglineStyle]}>{Brand.splashTagline}</Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    alignItems: 'center',
    bottom: 0,
    left: 0,
    overflow: 'hidden',
    position: 'absolute',
    right: 0,
    top: 0,
    backgroundColor: Brand.colors.splashBackground,
    elevation: 1000,
    justifyContent: 'center',
    zIndex: 1000,
  },
  glow: {
    backgroundColor: Brand.colors.primaryDark,
    borderRadius: 170,
    height: 340,
    left: '50%',
    marginLeft: -170,
    marginTop: -170,
    position: 'absolute',
    top: '50%',
    width: 340,
  },
  wordmark: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '700',
    left: 0,
    letterSpacing: -0.8,
    marginTop: 76,
    position: 'absolute',
    right: 0,
    textAlign: 'center',
    top: '50%',
  },
  tagline: {
    color: 'rgba(255, 255, 255, 0.62)',
    fontSize: 13,
    fontWeight: '500',
    left: 0,
    letterSpacing: 0.4,
    marginTop: 122,
    position: 'absolute',
    right: 0,
    textAlign: 'center',
    top: '50%',
  },
});
