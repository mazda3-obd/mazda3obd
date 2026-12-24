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
export function useDriveIn(active: boolean, drive = DRIVE) {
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
    p.value = withDelay(drive.delayMs, withTiming(0, { duration: drive.durationMs, easing: drive.ease }));
    after.value = withDelay(AFTER.delayMs, withTiming(1, { duration: AFTER.durationMs, easing: AFTER.ease }));
  }, [active, reduce, drive, p, after]);
  return { p, after };
}

/** CSS ease-in-out. Константа: новая функция на каждом рендере перезапускала бы анимацию. */
const EASE_IN_OUT = Easing.bezier(0.42, 0, 0.58, 1);

/**
 * Переход по таймлайну при каждом открытии вкладки: v 0 → 1 после delay за duration.
 * С «Уменьшением движения» сразу 1; при уходе с вкладки — обратно на 0.
 */
export function useReveal(active: boolean, delayMs: number, durationMs: number, ease = EASE_IN_OUT) {
  const reduce = useReducedMotion();
  const v = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    cancelAnimation(v);
    if (!active) {
      v.value = reduce ? 1 : 0;
      return;
    }
    if (reduce) {
      v.value = 1;
      return;
    }
    v.value = 0;
    v.value = withDelay(delayMs, withTiming(1, { duration: durationMs, easing: ease }));
  }, [active, reduce, delayMs, durationMs, ease, v]);
  return v;
}

/** Слой, который растворяется по мере v: opacity 1 → to (по умолчанию до 0). */
export function useFadeOut(v: SharedValue<number>, to = 0) {
  return useAnimatedStyle(() => ({ opacity: 1 - (1 - to) * v.value }));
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
