/** The longest stretch between two ticks: ticked once a frame, it is the
 *  longest time the JavaScript thread did not draw. */
export function createGapMeter(now: () => number): { tick(): void; worst(): number } {
  let last: number | undefined;
  let worst = 0;
  return {
    tick() {
      const time = now();
      if (last !== undefined) {
        worst = Math.max(worst, time - last);
      }
      last = time;
    },
    worst: () => worst,
  };
}
