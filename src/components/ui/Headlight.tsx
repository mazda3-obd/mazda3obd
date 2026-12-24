import React, { useEffect } from 'react';
import { Image, ImageSourcePropType, StyleSheet } from 'react-native';
import Reanimated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Stop } from 'react-native-svg';
import { images } from '../../assets/images';
import { useFadeOut, useReveal } from './DriveIn';
import { Glow } from './Screen';

/** Фара загорается, когда машина почти остановилась (въезд — 0.2 + 1.6 с). */
const ON_DELAY_MS = 1450;
/** «Двигатель»: машина почти встала (въезд — 0.2 + 1.6 с) — фары гаснут. */
const LIGHTS_OFF_DELAY_MS = 1700;
const LIGHTS_OFF_MS = 350;
const EASE = Easing.out(Easing.quad);

/**
 * Включение света при каждом открытии вкладки: двойная вспышка, затем ровный свет.
 * С «Уменьшением движения» горит сразу.
 */
function useLightsOn(active: boolean) {
  const reduce = useReducedMotion();
  const light = useSharedValue(reduce ? 1 : 0);
  useEffect(() => {
    cancelAnimation(light);
    if (reduce) {
      light.value = 1;
      return;
    }
    light.value = 0;
    if (!active) return;
    light.value = withDelay(
      ON_DELAY_MS,
      withSequence(
        withTiming(0.7, { duration: 90, easing: EASE }),
        withTiming(0.12, { duration: 130, easing: EASE }),
        withTiming(1, { duration: 480, easing: EASE }),
      ),
    );
  }, [active, reduce, light]);
  return useAnimatedStyle(() => ({ opacity: light.value }));
}

/**
 * Свет поверх фото сбоку: слой с настоящей включённой лампой (box — его место на фото 1400×508)
 * и слабый ореол в воздухе вокруг. scale — pt на пиксель фото.
 */
function PhotoLight({ active, scale, source, box, glow, color }: { active: boolean; scale: number; source: ImageSourcePropType; box: Box; glow: Box; color: string }) {
  const style = useLightsOn(active);
  const place = (b: Box) => ({ left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale });
  return (
    <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <Glow {...place(glow)} color={color} opacity={0.22} />
      <Image source={source} style={[{ position: 'absolute' }, place(box)]} resizeMode="stretch" />
    </Reanimated.View>
  );
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const HEAD_BOX: Box = { x: 20, y: 190, w: 260, h: 140 };
const HEAD_GLOW: Box = { x: -110, y: 122, w: 420, h: 260 };
const TAIL_BOX: Box = { x: 1220, y: 120, w: 180, h: 120 };
const TAIL_GLOW: Box = { x: 1150, y: 65, w: 360, h: 220 };

/** Передняя фара, вид сбоку. */
export function Headlight(p: { active: boolean; scale: number }) {
  return <PhotoLight {...p} source={images.headlightOn} box={HEAD_BOX} glow={HEAD_GLOW} color="#CFE0FF" />;
}

/** Задний фонарь, вид сбоку. */
export function TailLight(p: { active: boolean; scale: number }) {
  return <PhotoLight {...p} source={images.tailLightOn} box={TAIL_BOX} glow={TAIL_GLOW} color="#FF1F30" />;
}

/** Машина сверху носом вниз (EngineClosed, 900×821): область со светом перед ней. */
const FRONT_BOX = { x: -250, y: 380, w: 1400, h: 1120 };
/** Левая фара на фото: ходовые огни сбоку и стекло спереди. Правая — зеркально (x → 900 − x). */
const FRONT_DRL = 'M44 468 L51 508 L64 562 L88 598';
const FRONT_LENS = 'M80 640 L104 646 L132 660 L164 676 L178 690 L180 710 L166 702 L130 678 L98 657 Z';
/** Вложенные конусы света, от узкого к широкому: много слабых слоёв дают мягкий край без размытия. */
const BEAM_LAYERS = 18;
const BEAMS = Array.from({ length: BEAM_LAYERS }, (_, i) => {
  const t = i / (BEAM_LAYERS - 1);
  const mix = (from: number, to: number) => Math.round(from + (to - from) * t);
  return `M${mix(134, 88)} ${mix(684, 656)} L${mix(150, 184)} ${mix(692, 712)} L${mix(165, 470)} 1480 L${mix(125, -210)} 1480 Z`;
});

/**
 * Фары на виде сверху: машина подъезжает со светом, после остановки он гаснет.
 * С «Уменьшением движения» свет не показывается. scale — pt на пиксель фото.
 */
export function FrontLights({ active, scale }: { active: boolean; scale: number }) {
  const off = useReveal(active, LIGHTS_OFF_DELAY_MS, LIGHTS_OFF_MS);
  const style = useFadeOut(off);
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: FRONT_BOX.x * scale, top: FRONT_BOX.y * scale, width: FRONT_BOX.w * scale, height: FRONT_BOX.h * scale }, style]}
    >
      <Svg width="100%" height="100%" viewBox={`${FRONT_BOX.x} ${FRONT_BOX.y} ${FRONT_BOX.w} ${FRONT_BOX.h}`}>
        <Defs>
          <LinearGradient id="flBeam" gradientUnits="userSpaceOnUse" x1={0} y1={670} x2={0} y2={1480}>
            <Stop offset="0" stopColor="#EAF2FF" stopOpacity={0.075} />
            <Stop offset="0.35" stopColor="#D5E4FF" stopOpacity={0.026} />
            <Stop offset="0.7" stopColor="#CBDDFF" stopOpacity={0.006} />
            <Stop offset="0.9" stopColor="#C6DAFF" stopOpacity={0} />
          </LinearGradient>
          <RadialGradient id="flHalo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.9} />
            <Stop offset="0.25" stopColor="#E4EEFF" stopOpacity={0.4} />
            <Stop offset="1" stopColor="#BCD2FF" stopOpacity={0} />
          </RadialGradient>
        </Defs>
        {['', 'translate(900 0) scale(-1 1)'].map((transform) => (
          <G key={transform || 'left'} transform={transform || undefined}>
            {BEAMS.map((d) => (
              <Path key={d} d={d} fill="url(#flBeam)" />
            ))}
            <Path d={FRONT_LENS} fill="#F6FAFF" opacity={0.9} />
            <Path d={FRONT_DRL} fill="none" stroke="#FFFFFF" strokeWidth={5} strokeLinecap="round" strokeLinejoin="round" />
            <Ellipse cx={140} cy={684} rx={120} ry={90} fill="url(#flHalo)" />
          </G>
        ))}
      </Svg>
    </Reanimated.View>
  );
}
