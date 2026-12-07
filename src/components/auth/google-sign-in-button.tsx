import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { GoogleIcon } from '@/components/brand/google-icon';
import { Brand } from '@/constants/brand';

type GoogleSignInButtonProps = {
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
};

export function GoogleSignInButton({
  onPress,
  loading = false,
  disabled = false,
}: GoogleSignInButtonProps) {
  const isDisabled = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      android_ripple={{ color: '#E8EAED' }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isDisabled && styles.disabled,
        pressed && !isDisabled && styles.pressed,
      ]}>
      {loading ? (
        <ActivityIndicator color={Brand.colors.googleBlue} size="small" />
      ) : (
        <GoogleIcon size={20} />
      )}
      <Text style={styles.label}>{loading ? 'Connecting…' : 'Continue with Google'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    backgroundColor: Brand.colors.googleSurface,
    borderColor: Brand.colors.googleBorder,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    elevation: 2,
    flexDirection: 'row',
    gap: 12,
    height: 56,
    justifyContent: 'center',
    overflow: 'hidden',
    paddingHorizontal: 20,
    shadowColor: Brand.colors.splashBackground,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
  },
  label: {
    color: Brand.colors.googleText,
    fontSize: 16,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
  disabled: {
    opacity: 0.7,
  },
  pressed: {
    opacity: 0.9,
  },
});
