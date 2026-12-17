/**
 * Общий каркас вкладок (редизайн): шапка, главная цифра, строка под ней, полоса, 3 плитки,
 * картинка, плавающие капсулы снизу. Размеры — по DESIGN.md (эталон 390×844).
 */
import React, { useState } from 'react';
import { Image, ImageSourcePropType, Pressable, ScrollView, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, Ellipse, Image as SvgImage, LinearGradient, Mask, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors, NAV, num, space } from '../../theme';
import { Icon, IconName } from './Icon';

// ───────────── Отступы под плавающие капсулы ─────────────

/** Верх контента и нижние отступы с учётом safe area и капсул навигации. */
export function useNavInsets() {
  const insets = useSafeAreaInsets();
  /** Нижний край таб-бара от низа экрана. */
  const tabBottom = insets.bottom + 8;
  /** Нижний край переключателя «Езда / Шины / Двигатель». */
  const dashBottom = tabBottom + NAV.tabH + NAV.gap;
  return {
    top: insets.top + 8,
    tabBottom,
    dashBottom,
    /** Отступ снизу контента: под таб-бар (+ переключатель приборки), не меньше 140. */
    contentBottom: (dash = false) => Math.max(140, (dash ? dashBottom + NAV.dashH : tabBottom + NAV.tabH) + 24),
  };
}

/** Размытие под стеклянными капсулами (только web; в RN-стилях этого свойства нет в типах). */
export const blur = (px: number) => ({ backdropFilter: `blur(${px}px)`, WebkitBackdropFilter: `blur(${px}px)` }) as unknown as ViewStyle;

// ───────────── Экран ─────────────

/**
 * Прокручиваемый экран. Контент растягивается на всю высоту, поэтому картинка с marginTop: 'auto'
 * прижимается к капсулам снизу, а на низком экране всё просто прокручивается.
 */
export function Screen({ children, dash, bottom, style }: { children: React.ReactNode; dash?: boolean; bottom?: number; style?: ViewStyle }) {
  const nav = useNavInsets();
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingTop: nav.top, paddingBottom: bottom ?? nav.contentBottom(dash) }, style]}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

/** Шапка вкладки: заголовок 17 / 700 слева, капсула справа. */
export function TopBar({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.topBar}>
      <Text style={styles.topTitle} accessibilityRole="header">{title}</Text>
      {right}
    </View>
  );
}

// ───────────── Главная цифра ─────────────

/**
 * 136 pt / 200, трекинг −7; единица 28 / 300. Длинные значения (пробег 41 250) уменьшаются,
 * чтобы влезть в ширину экрана.
 */
export function BigNumber({ value, unit, color, a11y, style }: { value: string; unit?: string; color?: string; a11y?: string; style?: ViewStyle }) {
  const [width, setWidth] = useState(342);
  const unitW = unit ? unit.length * 17 + 16 : 0;
  // Ширина знака ≈ 0.53 кегля (цифры) с учётом трекинга −7.
  const fit = Math.floor((width - unitW) / Math.max(1, value.length * 0.53 - 0.02));
  const size = Math.max(56, Math.min(136, fit));
  const k = size / 136;
  const dim = value === '—';
  return (
    <View
      style={[styles.bigRow, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="header"
      accessibilityLabel={a11y ?? `${value} ${unit ?? ''}`}
    >
      <Text
        style={[
          styles.big,
          num,
          { fontSize: size, lineHeight: Math.round(124 * k), letterSpacing: -7 * k, color: color ?? (dim ? colors.textDim : colors.text) },
        ]}
        numberOfLines={1}
      >
        {value}
      </Text>
      {unit ? <Text style={styles.bigUnit}>{unit}</Text> : null}
    </View>
  );
}

/** Строка под цифрой: 18 / 400 слева, справа подпись textDim или контрол. */
export function SubLine({ left, right, leftColor }: { left: React.ReactNode; right?: React.ReactNode; leftColor?: string }) {
  return (
    <View style={styles.subLine}>
      <Text style={[styles.subText, leftColor ? { color: leftColor } : null, { flexShrink: 1 }]} numberOfLines={2}>
        {left}
      </Text>
      {typeof right === 'string' ? <Text style={[styles.subText, num, { color: colors.textDim }]}>{right}</Text> : right}
    </View>
  );
}

// ───────────── Полоса ─────────────

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/**
 * Полоса 6 pt: заполнение pct (0–1), опционально зона нормы, красная зона и маркер-точка.
 */
export function Bar({
  pct,
  color,
  zone,
  red,
  marker,
  a11y,
  style,
}: {
  pct?: number;
  color: string;
  zone?: [number, number];
  red?: number;
  marker?: boolean;
  a11y?: string;
  style?: ViewStyle;
}) {
  const p = pct === undefined || !Number.isFinite(pct) ? undefined : clamp01(pct);
  return (
    <View
      style={[styles.track, !marker && { overflow: 'hidden' }, style]}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={a11y}
      accessibilityValue={{ min: 0, max: 100, now: Math.round((p ?? 0) * 100) }}
    >
      {zone ? <View style={[styles.zone, { left: `${zone[0] * 100}%`, width: `${(zone[1] - zone[0]) * 100}%` }]} /> : null}
      {red !== undefined ? <View style={[styles.zone, { left: `${red * 100}%`, right: 0, backgroundColor: colors.accent }]} /> : null}
      {p !== undefined ? <View style={[styles.fill, { width: `${p * 100}%`, backgroundColor: color }]} /> : null}
      {marker && p !== undefined ? (
        <View style={[styles.marker, { left: `${p * 100}%`, backgroundColor: color, boxShadow: `0 0 0 4px ${haloOf(color)}` } as ViewStyle]} />
      ) : null}
    </View>
  );
}

/** Ореол точки: тот же цвет с прозрачностью. */
export function haloOf(color: string, alpha = 0.25) {
  const m = color.match(/^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return color;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}

// ───────────── Плитки ─────────────

export function Tiles({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.tiles, style]}>{children}</View>;
}

/** Плитка 64 pt: подпись 11 / 600, значение 16 / 600; без значения — «—» textDim. */
export function Tile({
  label,
  value,
  unit,
  color,
  a11y,
  meter,
}: {
  label: string;
  value?: React.ReactNode;
  unit?: string;
  color?: string;
  a11y?: string;
  /** Тонкая полоска внизу плитки (0…1), например заряд аккумулятора. */
  meter?: { pct: number; color: string };
}) {
  const empty = value === undefined || value === '—';
  return (
    <View style={styles.tile} accessible accessibilityLabel={a11y ?? `${label}: ${empty ? 'нет данных' : `${typeof value === 'string' ? value : ''} ${unit ?? ''}`}`}>
      {meter && !empty ? (
        <View style={styles.tileHead}>
          <Text style={[styles.tileLabel, { flexShrink: 1 }]} numberOfLines={1}>{label}</Text>
          <View style={styles.meterTrack} pointerEvents="none">
            <View style={[styles.meterFill, { width: `${Math.round(clamp01(meter.pct) * 100)}%`, backgroundColor: meter.color, shadowColor: meter.color }]} />
          </View>
        </View>
      ) : (
        <Text style={styles.tileLabel} numberOfLines={1}>{label}</Text>
      )}
      <Text style={[styles.tileValue, num, { color: empty ? colors.textDim : color ?? colors.text }]} numberOfLines={1}>
        {empty ? '—' : value}
        {!empty && unit ? <Text style={styles.tileUnit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

// ───────────── Капсулы ─────────────

/** Капсула-кнопка 40 pt (шапка, «Указать», «+ Расходник»). */
export function Capsule({
  label,
  icon,
  onPress,
  a11y,
  disabled,
  style,
  textStyle,
}: {
  label?: string;
  icon?: IconName;
  onPress?: () => void;
  a11y?: string;
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
}) {
  const content = (
    <>
      {icon ? <Icon name={icon} size={16} color={colors.text} strokeWidth={2.2} /> : null}
      {label ? <Text style={[styles.capsuleText, textStyle]}>{label}</Text> : null}
    </>
  );
  if (!onPress) return <View style={[styles.capsule, style]}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      style={({ pressed }) => [styles.capsule, pressed && { opacity: 0.75 }, disabled && { opacity: 0.5 }, style]}
    >
      {content}
    </Pressable>
  );
}

/** Карточка редизайна: радиус 24, padding 16×18, gap 12. */
export function Panel({ children, style, a11y }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[]; a11y?: string }) {
  return (
    <View style={[styles.panel, style]} accessibilityLabel={a11y}>
      {children}
    </View>
  );
}

export function SectionTitle({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  return (
    <Text style={[styles.section, style]} accessibilityRole="header">
      {children}
    </Text>
  );
}

// ───────────── Фон: свечение и картинки с растворёнными краями ─────────────

let gradSeq = 0;
const useId = (p: string) => useState(() => `${p}${++gradSeq}`)[0];

/** Мягкое радиальное свечение (как radial-gradient closest-side): цвет в центре → прозрачный. */
export function Glow({ left, top, width, height, color, opacity }: { left: number; top: number; width: number; height: number; color: string; opacity: number }) {
  const id = useId('glow');
  return (
    <Svg pointerEvents="none" style={{ position: 'absolute', left, top }} width={width} height={height}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" rx="50%" ry="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Ellipse cx={width / 2} cy={height / 2} rx={width / 2} ry={height / 2} fill={`url(#${id})`} />
    </Svg>
  );
}

function uriOf(src: ImageSourcePropType): string | undefined {
  if (typeof src === 'string') return src;
  const s = src as { uri?: string; default?: string };
  if (s && typeof s === 'object' && s.uri) return s.uri;
  if (s && typeof s === 'object' && typeof s.default === 'string') return s.default;
  return Image.resolveAssetSource?.(src)?.uri;
}

/**
 * Картинка с растворёнными краями (маска SVG):
 * radial — эллипс 52 % × 50 %, плотный до 72 %; vertical — верх 0→stops[0] и низ stops[1]→100 %
 * (по умолчанию 18 % / 72 %).
 */
export function FadedImage({
  source,
  width,
  height,
  mask,
  style,
  a11y,
  stops = [0.18, 0.72],
}: {
  source: ImageSourcePropType;
  width: number;
  height: number;
  mask: 'radial' | 'vertical';
  stops?: [number, number];
  style?: ViewStyle;
  a11y?: string;
}) {
  const id = useId('fade');
  const href = uriOf(source);
  return (
    <View style={[{ position: 'absolute', width, height }, style]} pointerEvents="none" accessible={!!a11y} accessibilityRole="image" accessibilityLabel={a11y}>
      <Svg width={width} height={height}>
        <Defs>
          {mask === 'radial' ? (
            <RadialGradient id={`${id}g`} cx="50%" cy="50%" rx="52%" ry="50%">
              <Stop offset="0.72" stopColor="#fff" stopOpacity={1} />
              <Stop offset="1" stopColor="#fff" stopOpacity={0} />
            </RadialGradient>
          ) : (
            <LinearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor="#fff" stopOpacity={0} />
              <Stop offset={stops[0]} stopColor="#fff" stopOpacity={1} />
              <Stop offset={stops[1]} stopColor="#fff" stopOpacity={1} />
              <Stop offset="1" stopColor="#fff" stopOpacity={0} />
            </LinearGradient>
          )}
          <Mask id={`${id}m`} x="0" y="0" width={width} height={height} maskUnits="userSpaceOnUse">
            <Rect x="0" y="0" width={width} height={height} fill={`url(#${id}g)`} />
          </Mask>
        </Defs>
        {href ? (
          <SvgImage href={href} x="0" y="0" width={width} height={height} preserveAspectRatio={mask === 'radial' ? 'xMidYMid slice' : 'xMidYMid meet'} mask={`url(#${id}m)`} />
        ) : null}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: space.screen, gap: 12 },

  topBar: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  topTitle: { fontSize: 17, fontWeight: '700', color: colors.text, paddingLeft: 8 },

  bigRow: { marginTop: 28, marginHorizontal: 8, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  big: { fontWeight: '200', marginLeft: -6, flexShrink: 1 },
  bigUnit: { fontSize: 28, fontWeight: '300', color: colors.textMuted },

  subLine: { marginTop: 2, marginHorizontal: 8, minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  subText: { fontSize: 18, lineHeight: 24, fontWeight: '400', color: colors.text },

  track: { marginTop: 10, marginHorizontal: 8, height: 6, borderRadius: 3, backgroundColor: colors.track },
  zone: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.normZone },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3 },
  marker: { position: 'absolute', top: -4, width: 14, height: 14, marginLeft: -7, borderRadius: 7 },

  tiles: { marginTop: 4, marginHorizontal: 8, flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    minWidth: 0,
    height: 64,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'space-between',
  },
  tileLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  tileValue: { fontSize: 16, fontWeight: '600' },
  tileUnit: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  tileHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meterTrack: { flex: 1, maxWidth: 44, marginLeft: 'auto', height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)' },
  meterFill: { height: 5, borderRadius: 3, shadowOpacity: 0.8, shadowRadius: 4, shadowOffset: { width: 0, height: 0 } },

  capsule: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    flexShrink: 0,
  },
  capsuleText: { fontSize: 13, fontWeight: '700', color: colors.text },

  panel: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 16, paddingHorizontal: 18, gap: 12 },
  section: { fontSize: 12, fontWeight: '700', letterSpacing: 1.4, color: colors.textMuted, textTransform: 'uppercase' },
});
