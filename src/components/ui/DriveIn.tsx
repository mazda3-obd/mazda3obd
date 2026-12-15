import React, { useEffect } from 'react';
import { Image, ImageSourcePropType } from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing,
  SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/** Въезд машины: 1.6 с, задержка 0.2 с, плавное торможение без отскока. */
export const DRIVE = { delayMs: 200, durationMs: 1600, ease: Easing.bezier(0.22, 0.8, 0.3, 1) };
/** Плашки и свечение — после остановки: задержка 1.5 с, 0.5 с. */
const AFTER = { delayMs: 1500, durationMs: 500, ease: Easing.bezier(0.25, 0.1, 0.25, 1) };

/**
 * Прогресс въезда при каждом открытии вкладки: p 1 → 0 (1 — старт, 0 — на месте),
 * after 0 → 1 (появление деталей после остановки). С «Уменьшением движения» — сразу на месте.
 */
export function useDriveIn(active: boolean) {
  const reduce = useReducedMotion();
  const p = useSharedValue(reduce ? 0 : 1);
  const after = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    cancelAnimation(p);
    cancelAnimation(after);
    if (!active) {
      // Ушли с вкладки — сразу на старт, чтобы при возврате не мелькнул конечный кадр.
      p.value = reduce ? 0 : 1;
      after.value = reduce ? 1 : 0;
      return;
    }
    if (reduce) {
      p.value = 0;
      after.value = 1;
      return;
    }
    p.value = 1;
    after.value = 0;
    p.value = withDelay(DRIVE.delayMs, withTiming(0, { duration: DRIVE.durationMs, easing: DRIVE.ease }));
    after.value = withDelay(AFTER.delayMs, withTiming(1, { duration: AFTER.durationMs, easing: AFTER.ease }));
  }, [active, reduce, p, after]);
  return { p, after };
}

/** Сдвиг по X / Y от прогресса (from — стартовое смещение в pt). */
export function useShift(p: SharedValue<number>, axis: 'x' | 'y', from: number) {
  return useAnimatedStyle(() => ({ transform: axis === 'x' ? [{ translateX: from * p.value }] : [{ translateY: from * p.value }] }));
}

export function useFade(v: SharedValue<number>) {
  return useAnimatedStyle(() => ({ opacity: v.value }));
}

/**
 * Колесо поверх фото: поворот из того же прогресса, что и сдвиг (rotate = translateX / R),
 * поэтому останавливается вместе с машиной. spin — стартовый угол, градусы.
 */
export function SpinWheel({ p, source, left, top, size, spin }: { p: SharedValue<number>; source: ImageSourcePropType; left: number; top: number; size: number; spin: number }) {
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${spin * p.value}deg` }] }));
  return (
    <Reanimated.View pointerEvents="none" style={[{ position: 'absolute', left, top, width: size, height: size, borderRadius: size / 2 }, style]}>
      <Image source={source} style={{ width: size, height: size }} resizeMode="contain" />
    </Reanimated.View>
  );
}
