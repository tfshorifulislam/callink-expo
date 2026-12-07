import { Image } from 'expo-image';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

type CallinkMarkProps = {
  size?: number;
  style?: StyleProp<ViewStyle>;
};

export function CallinkMark({ size = 96, style }: CallinkMarkProps) {
  return (
    <View style={[{ width: size, height: size }, style]}>
      <Image
        source={require('@/assets/images/callink-logo.png')}
        style={{ width: size, height: size }}
        contentFit="contain"
        accessibilityLabel="Callink logo"
      />
    </View>
  );
}

type CallinkLogoProps = CallinkMarkProps & {
  showWordmark?: boolean;
  wordmarkColor?: string;
  wordmarkSize?: number;
  layout?: 'row' | 'column';
};

export function CallinkLogo({
  size = 96,
  showWordmark = false,
  wordmarkColor = '#FFFFFF',
  wordmarkSize,
  layout = 'row',
  style,
}: CallinkLogoProps) {
  return (
    <View style={[styles.container, layout === 'column' ? styles.column : styles.row, style]}>
      <CallinkMark size={size} />
      {showWordmark ? (
        <Text
          style={[
            styles.wordmark,
            {
              color: wordmarkColor,
              fontSize: wordmarkSize ?? size * 0.38,
            },
          ]}>
          Callink
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  column: {
    gap: 20,
  },
  wordmark: {
    fontWeight: '700',
    letterSpacing: -0.8,
  },
});
