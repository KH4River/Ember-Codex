import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { useAppearance } from './appearance';
import { useReducedMotion } from './useReducedMotion';

/** Nothing for the first 300 ms, then a bar under the top of the content. */
export function LoadingBar() {
  const { palette } = useAppearance();
  const [due, setDue] = useState(false);
  const reduced = useReducedMotion();
  const [slide] = useState(() => new Animated.Value(0));
  const [width, setWidth] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDue(true), 300);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (reduced) {
      return;
    }
    const loop = Animated.loop(
      Animated.timing(slide, {
        toValue: 1,
        duration: 1200,
        useNativeDriver: true,
      })
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, slide]);

  if (!due) {
    return null;
  }
  const translateX = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [-width / 3, width],
  });
  return (
    <View
      accessibilityRole="progressbar"
      style={[styles.track, { backgroundColor: palette.raised }]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <Animated.View
        style={[styles.bar, { backgroundColor: palette.primary, transform: [{ translateX }] }]}
      />
    </View>
  );
}

/** How far a job of known length has got. */
export function ProgressBar({ percent }: { percent: number }) {
  const { palette } = useAppearance();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: percent }}
      style={[styles.track, { backgroundColor: palette.raised }]}
    >
      <View style={[styles.fill, { backgroundColor: palette.primary, width: `${percent}%` }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 4, overflow: 'hidden' },
  bar: { height: 4, width: '33%' },
  fill: { height: 4 },
});
