import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Animated, PanResponder, ScrollView, StyleSheet, View } from 'react-native';

import { pageOffset, type PageIndex } from '../../../shared/characters/sheetSections';
import { useReducedMotion } from '../ui/useReducedMotion';
import { swipeStep } from './swipeStep';

/** Three pages side by side that go round. Every view stays mounted, so each
 *  keeps its scroll and open dropdowns; a null page hides it. */
export function SwipePages({
  current,
  turn,
  views,
}: {
  current: PageIndex;
  turn: (step: -1 | 1) => void;
  views: { key: string; page: PageIndex | null; node: ReactNode }[];
}) {
  const [width, setWidth] = useState(0);
  const reduced = useReducedMotion();
  const [swipe] = useState(createSwipe);
  swipe.set({ width, reduced, turn });

  // A swiped page starts where the finger left it and slides the rest of the way.
  useLayoutEffect(() => swipe.settle(), [current, swipe]);

  return (
    <View
      style={styles.pages}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      {...swipe.handlers}
    >
      {views.map((view) => {
        let offset: -1 | 0 | 1 = 0;
        if (view.page !== null) {
          offset = pageOffset(view.page, current);
        }
        const shown = view.page !== null && offset === 0;
        let hiding: 'auto' | 'no-hide-descendants' = 'auto';
        if (!shown) {
          hiding = 'no-hide-descendants';
        }
        return (
          <Animated.View
            key={view.key}
            importantForAccessibility={hiding}
            accessibilityElementsHidden={!shown}
            style={[
              StyleSheet.absoluteFill,
              { transform: [{ translateX: Animated.add(swipe.drag, offset * width) }] },
              view.page === null && styles.hidden,
            ]}
          >
            <ScrollView>{view.node}</ScrollView>
          </Animated.View>
        );
      })}
    </View>
  );
}

interface SwipeInput {
  width: number;
  reduced: boolean;
  turn: (step: -1 | 1) => void;
}

/** The drag across the pages and what a release does with it. */
function createSwipe() {
  const drag = new Animated.Value(0);
  let input: SwipeInput = { width: 0, reduced: false, turn: () => {} };
  /** Where the arriving page starts, between a release and its render. */
  let arriving: number | null = null;

  function slideHome() {
    if (input.reduced) {
      drag.setValue(0);
      return;
    }
    Animated.timing(drag, { toValue: 0, duration: 200, useNativeDriver: false }).start();
  }

  function release(dx: number, vx: number) {
    const step = swipeStep(dx, vx, input.width);
    if (step === 0) {
      slideHome();
      return;
    }
    arriving = dx + step * input.width;
    input.turn(step);
  }

  // Sideways enough to be meant: a scroll that drifts stays a scroll.
  const responder = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, gesture) =>
      Math.abs(gesture.dx) > 16 && Math.abs(gesture.dx) > 2 * Math.abs(gesture.dy),
    onPanResponderMove: (_, gesture) => drag.setValue(gesture.dx),
    onPanResponderRelease: (_, gesture) => release(gesture.dx, gesture.vx),
    onPanResponderTerminate: slideHome,
    onPanResponderTerminationRequest: () => false,
  });

  return {
    drag,
    handlers: responder.panHandlers,
    set(next: SwipeInput) {
      input = next;
    },
    settle() {
      if (arriving === null) return;
      drag.setValue(arriving);
      arriving = null;
      slideHome();
    },
  };
}

const styles = StyleSheet.create({
  pages: { flex: 1, overflow: 'hidden' },
  hidden: { display: 'none' },
});
