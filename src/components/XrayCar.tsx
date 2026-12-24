import React from 'react';
import { Image, ImageSourcePropType, StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated, { Easing, SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { images } from '../assets/images';
import { SpinWheel, useDriveIn, useFadeOut, useReveal } from './ui/DriveIn';
import { Glow } from './ui/Screen';

/** Откуда едет машина (pt макета): вдоль своей оси — справа, выше и чуть дальше от зрителя. */
const FROM = { x: 360, y: -88, scale: 0.72 };
/** Подъезд спокойнее, чем на «Езде»: 2.4 с и мягче старт. */
const DRIVE_SLOW = { delayMs: 200, durationMs: 2400, ease: Easing.bezier(0.3, 0.6, 0.35, 1) };
/** Поворот колёс за подъезд, градусы: меньше настоящего (~1080), иначе спицы мельтешат. */
const SPIN = 540;

/** Диск на carSolid (1200×641): центр и полуоси — горизонтальная (ux, uy) вдоль кузова, вертикальная vy. */
const WHEELS = [
  { source: images.wheel34Front, cx: 530.25, cy: 481.4, ux: 68.25, uy: -17.7, vy: 87.6 },
  { source: images.wheel34Rear, cx: 1109.9, cy: 341.5, ux: 42.5, uy: -14.5, vy: 69.4 },
];

/** Крутящийся диск в перспективе: круг вращается, внешний слой сжимает его в эллипс с фото. */
function Wheel34({ p, w, scale }: { p: SharedValue<number>; w: (typeof WHEELS)[number]; scale: number }) {
  const r = w.vy * scale;
  return (
    <View
      style={{ position: 'absolute', left: w.cx * scale - r, top: w.cy * scale - r, width: r * 2, height: r * 2, transform: [{ matrix: [w.ux / w.vy, w.uy / w.vy, 0, 1, 0, 0] }] }}
    >
      <SpinWheel p={p} source={w.source} left={0} top={0} size={r * 2} spin={SPIN} />
    </View>
  );
}

/**
 * Машина 3/4 под шапкой «Ухода» и «Диагностики»: при каждом открытии вкладки машина подъезжает
 * своим ходом, а после остановки обычный кузов растворяется и открывает совмещённую картинку
 * под ним (в разрезе / с проводкой).
 * Пара лежит в одном контейнере одного размера (contain) — при переходе ничего не сдвигается.
 */
export function XrayCar({
  active,
  under,
  glow,
  a11y,
}: {
  active: boolean;
  under: ImageSourcePropType;
  glow: { color: string; opacity: number };
  a11y: string;
}) {
  const { width } = useWindowDimensions();
  const k = Math.min(1.15, width / 390);
  const { p } = useDriveIn(active, DRIVE_SLOW);
  const drive = useAnimatedStyle(() => ({
    transform: [{ translateX: FROM.x * k * p.value }, { translateY: FROM.y * k * p.value }, { scale: 1 - (1 - FROM.scale) * p.value }],
  }));
  // Прозрачность — только после остановки (въезд 0.2 + 2.4 с).
  const v = useReveal(active, 2650, 1400);
  const solid = useFadeOut(v);
  const imgW = 390 * k;
  const imgH = 208 * k;
  return (
    <View style={[styles.block, { height: 172 * k }]} pointerEvents="none">
      <Glow left={-40 * k} top={-20 * k} width={470 * k} height={260 * k} color={glow.color} opacity={glow.opacity} />
      <Reanimated.View style={[{ position: 'absolute', left: (width - imgW) / 2, top: 0, width: imgW, height: imgH }, drive]} accessible accessibilityRole="image" accessibilityLabel={a11y}>
        {/* Обе картинки одного явного размера (в вебе Image без размера берёт исходный). */}
        <Image source={under} style={{ position: 'absolute', left: 0, top: 0, width: imgW, height: imgH }} resizeMode="contain" />
        <Reanimated.View style={[StyleSheet.absoluteFill, solid]}>
          <Image source={images.carSolid} style={{ width: imgW, height: imgH }} resizeMode="contain" />
          {WHEELS.map((w) => (
            <Wheel34 key={w.cx} p={p} w={w} scale={imgW / 1200} />
          ))}
        </Reanimated.View>
      </Reanimated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  // На всю ширину экрана: Screen даёт поля 16 по бокам.
  block: { marginHorizontal: -16, zIndex: -1 },
});
