import { StyleSheet, Text, View } from 'react-native';
import Svg, { Polygon, Rect } from 'react-native-svg';

import { DIE_SHAPES } from '../theme/themes.generated';
import { useAppearance } from './appearance';

/** The desktop's silhouette for this many sides, with the number on it. */
export function Die({
  sides,
  value,
  size,
  rim = false,
  turn = 0,
}: {
  sides: number;
  value: number;
  size: number;
  /** The accent outline of the die that counts. */
  rim?: boolean;
  /** Degrees off upright, while it tumbles. */
  turn?: number;
}) {
  const { palette } = useAppearance();
  let points = DIE_SHAPES.other;
  if (`d${sides}` in DIE_SHAPES) points = DIE_SHAPES[`d${sides}` as keyof typeof DIE_SHAPES];
  let stroke = 'transparent';
  if (rim) stroke = palette.primary;
  const paint = { fill: palette.primaryContainer, stroke, strokeWidth: 5 };
  return (
    <View style={[{ width: size, height: size }, { transform: [{ rotate: `${turn}deg` }] }]}>
      <Svg width={size} height={size} viewBox="-3 -3 106 106">
        {points === null && <Rect width={100} height={100} rx={12} {...paint} />}
        {points !== null && <Polygon points={points} {...paint} />}
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.face, sides === 4 && styles.low]}>
        <Text
          allowFontScaling={false}
          style={[styles.value, { color: palette.onPrimaryContainer, fontSize: size * 0.34 }]}
        >
          {value}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  face: { alignItems: 'center', justifyContent: 'center' },
  low: { paddingTop: 12 },
  value: { fontVariant: ['tabular-nums'] },
});
