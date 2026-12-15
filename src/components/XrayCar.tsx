import React from 'react';
import { Image, ImageSourcePropType, StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { images } from '../assets/images';
import { useFadeOut, useReveal } from './ui/DriveIn';
import { Glow } from './ui/Screen';

/**
 * Машина 3/4 под шапкой «Ухода» и «Диагностики»: при каждом открытии вкладки обычный кузов
 * растворяется и открывает совмещённую картинку под ним (в разрезе / с проводкой). Машина не едет.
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
  const v = useReveal(active, 600, 1600);
  const solid = useFadeOut(v);
  const imgW = 390 * k;
  const imgH = 208 * k;
  return (
    <View style={[styles.block, { height: 172 * k }]} pointerEvents="none">
      <Glow left={-40 * k} top={-20 * k} width={470 * k} height={260 * k} color={glow.color} opacity={glow.opacity} />
      <View style={{ position: 'absolute', left: (width - imgW) / 2, top: 0, width: imgW, height: imgH }} accessible accessibilityRole="image" accessibilityLabel={a11y}>
        {/* Обе картинки одного явного размера (в вебе Image без размера берёт исходный). */}
        <Image source={under} style={{ position: 'absolute', left: 0, top: 0, width: imgW, height: imgH }} resizeMode="contain" />
        <Reanimated.View style={[StyleSheet.absoluteFill, solid]}>
          <Image source={images.carSolid} style={{ width: imgW, height: imgH }} resizeMode="contain" />
        </Reanimated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // На всю ширину экрана: Screen даёт поля 16 по бокам.
  block: { marginHorizontal: -16, zIndex: -1 },
});
