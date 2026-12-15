import React, { useEffect, useMemo, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { colors, fmt, FONT, num } from '../theme';

/** Карточка бака: жидкость по уровню, две волны по кромке, пузырьки; литры крупно. */

const CARD_H = 168;
const MIN_LIQUID = 16;
const WAVE = { amp: 5, period: 44, h: 14 };

interface Palette {
  /** Жидкость сверху и передняя волна. */
  a: string;
  /** Задняя волна и значок колонки. */
  b: string;
  /** Низ градиента. */
  d: string;
  /** Свечение над жидкостью. */
  g: string;
}

export function fuelPalette(pct: number): Palette {
  if (pct > 20) return { a: '#6FCB57', b: '#8BE36F', d: '#2F7A25', g: 'rgba(139,227,111,0.30)' };
  if (pct >= 10) return { a: '#E8A33A', b: '#F5C46B', d: '#7A4E0C', g: 'rgba(245,165,36,0.32)' };
  return { a: '#D9314A', b: '#FF6B7A', d: '#6E1020', g: 'rgba(255,77,94,0.35)' };
}

/** Синусоида из квадратичных кривых (как в макете), снизу закрыта до высоты 14. */
function wavePath(width: number) {
  const { amp, period, h } = WAVE;
  const mid = h / 2;
  const half = period / 2;
  let d = `M0 ${mid} Q${half / 2} ${mid - amp} ${half} ${mid} T${period} ${mid}`;
  for (let x = period; x < width + period; x += period) {
    d += ` Q${x + half / 2} ${mid - amp} ${x + half} ${mid} T${x + period} ${mid}`;
  }
  return `${d} V${h} H0 Z`;
}

/** Слой волны: бесконечный сдвиг по X на целое число периодов — без рывка на стыке. */
function WaveLayer({ width, color, opacity, durationMs, reverse, still }: { width: number; color: string; opacity: number; durationMs: number; reverse?: boolean; still: boolean }) {
  // Сдвиг кратен периоду и не меньше ширины карточки, слой — шире на сдвиг.
  const shift = Math.ceil(width / WAVE.period) * WAVE.period;
  const layerW = shift + width + WAVE.period;
  const x = useSharedValue(reverse ? -shift : 0);
  const d = useMemo(() => wavePath(layerW), [layerW]);

  useEffect(() => {
    cancelAnimation(x);
    x.value = reverse ? -shift : 0;
    if (still) return;
    x.value = withRepeat(withTiming(reverse ? 0 : -shift, { duration: durationMs, easing: Easing.linear }), -1, false);
    return () => cancelAnimation(x);
  }, [shift, durationMs, reverse, still, x]);

  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));
  return (
    <Animated.View pointerEvents="none" style={[styles.wave, { width: layerW, opacity }, style]}>
      <Svg width={layerW} height={WAVE.h}>
        <Path d={d} fill={color} />
      </Svg>
    </Animated.View>
  );
}

const BUBBLES = [
  { x: 46, size: 6, dur: 4600, delay: 0 },
  { x: 110, size: 4, dur: 5400, delay: 1800 },
  { x: 178, size: 7, dur: 5000, delay: 900 },
  { x: 236, size: 5, dur: 5800, delay: 2700 },
  { x: 300, size: 4, dur: 4800, delay: 1400 },
];
const EASE_IN = Easing.bezier(0.42, 0, 1, 1);

/** Пузырёк: поднимается на 70 pt, растёт 0.6 → 1, появляется к 15% пути и гаснет к концу. */
function Bubble({ left, size, dur, delay }: { left: number; size: number; dur: number; delay: number }) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.value = withDelay(delay, withRepeat(withTiming(1, { duration: dur, easing: EASE_IN }), -1, false));
    return () => cancelAnimation(p);
  }, [dur, delay, p]);
  const style = useAnimatedStyle(() => {
    const t = p.value;
    return {
      opacity: t < 0.15 ? (t / 0.15) * 0.9 : 0.9 * (1 - (t - 0.15) / 0.85),
      transform: [{ translateY: -70 * t }, { scale: 0.6 + 0.4 * t }],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.bubble, { left, width: size, height: size, borderRadius: size / 2 }, style]} />;
}

function PumpIcon({ color }: { color: string }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" />
      <Path d="M3 21h12" />
      <Path d="M7 8h4" />
      <Path d="M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3" />
    </Svg>
  );
}

export function FuelTank({ pct, liters }: { pct?: number; liters?: number }) {
  const reduce = useReducedMotion();
  const [w, setW] = useState(0);
  const has = pct !== undefined;
  const p = has ? Math.max(0, Math.min(100, pct)) : 0;
  const pal = fuelPalette(p);
  const target = has ? Math.max(MIN_LIQUID, (p / 100) * CARD_H) : 0;

  const h = useSharedValue(target);
  useEffect(() => {
    h.value = reduce ? target : withTiming(target, { duration: 600, easing: Easing.inOut(Easing.ease) });
  }, [target, reduce, h]);
  const liquidStyle = useAnimatedStyle(() => ({ height: h.value }));

  const onLayout = (e: LayoutChangeEvent) => setW(Math.round(e.nativeEvent.layout.width));
  const value = fmt(liters, 1);
  const empty = value === '—';

  return (
    <View
      style={styles.card}
      onLayout={onLayout}
      accessible
      accessibilityRole="image"
      accessibilityLabel={has ? `В баке ${value} литра, ${Math.round(p)} процентов` : 'Уровень топлива: нет данных'}
    >
      {has && w > 0 ? (
        <Animated.View pointerEvents="none" style={[styles.liquid, { boxShadow: `0 -14px 40px ${pal.g}` } as object, liquidStyle]}>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="fuelLiquid" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={pal.a} />
                <Stop offset="1" stopColor={pal.d} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#fuelLiquid)" />
          </Svg>
          <WaveLayer width={w} color={pal.b} opacity={0.45} durationMs={12_000} reverse still={reduce} />
          <WaveLayer width={w} color={pal.a} opacity={1} durationMs={8_000} still={reduce} />
          {reduce
            ? null
            : BUBBLES.map((b, i) => <Bubble key={i} left={(b.x * w) / 342} size={b.size} dur={b.dur} delay={b.delay} />)}
        </Animated.View>
      ) : null}

      <View style={styles.pctRow} accessible={false}>
        <PumpIcon color={has ? pal.b : colors.textDim} />
        <Text style={[styles.pctText, num]}>{has ? `${Math.round(p)}%` : '—%'}</Text>
      </View>

      <View style={styles.valueRow} pointerEvents="none">
        <Text style={[styles.value, num, empty && { color: colors.textDim }]} numberOfLines={1}>
          {value}
        </Text>
        <Text style={styles.unit}>л</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 8,
    height: CARD_H,
    borderRadius: 28,
    backgroundColor: colors.sheet,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  liquid: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  wave: { position: 'absolute', left: 0, top: -10, height: WAVE.h },
  bubble: { position: 'absolute', bottom: 6, backgroundColor: 'rgba(255,255,255,0.55)' },
  pctRow: { position: 'absolute', right: 18, top: 16, flexDirection: 'row', alignItems: 'center', gap: 6 },
  pctText: { fontFamily: FONT, fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  valueRow: { position: 'absolute', left: 18, top: 20, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  value: {
    fontFamily: FONT,
    fontSize: 132,
    lineHeight: 124,
    fontWeight: '200',
    letterSpacing: -7,
    marginLeft: -4,
    color: colors.text,
    textShadowColor: 'rgba(0,0,0,0.45)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 18,
  },
  unit: {
    fontFamily: FONT,
    fontSize: 28,
    fontWeight: '300',
    color: 'rgba(242,242,244,0.72)',
    textShadowColor: 'rgba(0,0,0,0.4)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 10,
  },
});
