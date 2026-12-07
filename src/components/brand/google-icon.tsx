import { Image } from 'expo-image';
import { StyleSheet } from 'react-native';

type GoogleIconProps = {
  size?: number;
};

export function GoogleIcon({ size = 20 }: GoogleIconProps) {
  return (
    <Image
      source={require('@/assets/images/google-g.png')}
      style={[styles.icon, { width: size, height: size * 1.02 }]}
      contentFit="contain"
      accessibilityLabel="Google"
    />
  );
}

const styles = StyleSheet.create({
  icon: {
    flexShrink: 0,
  },
});
