import React, { useEffect } from 'react';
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
import Svg, { ClipPath, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useFadeOut, useReveal } from './DriveIn';

/** Фара загорается, когда машина почти остановилась (въезд — 0.2 + 1.6 с). */
const ON_DELAY_MS = 1450;
/** «Двигатель»: машина почти встала (въезд — 0.2 + 1.6 с) — фары гаснут. */
const LIGHTS_OFF_DELAY_MS = 1700;
const LIGHTS_OFF_MS = 350;
const EASE = Easing.out(Easing.quad);

/** Область вокруг фары в пикселях фото CarSideDark (1400×508). */
const BOX = { x: -170, y: 40, w: 560, h: 420 };
/** Контур стекла фары и нить ходовых огней на том же фото. */
const LENS = 'M58 254 L83 238 L120 232 L171 231 L160 240 L133 253 L100 262 L66 268 Z';
const DRL = 'M62 255 L85 240.5 L121 234.5 L164 233';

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
 * Свет фары поверх фото сбоку: стекло, линза, ходовые огни и ореол. scale — pt на пиксель фото.
 */
export function Headlight({ active, scale }: { active: boolean; scale: number }) {
  const style = useLightsOn(active);
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: BOX.x * scale, top: BOX.y * scale, width: BOX.w * scale, height: BOX.h * scale }, style]}
    >
      <Svg width="100%" height="100%" viewBox={`${BOX.x} ${BOX.y} ${BOX.w} ${BOX.h}`}>
        <Defs>
          <RadialGradient id="hlHalo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor="#E4EEFF" stopOpacity={0.6} />
            <Stop offset="0.25" stopColor="#CFE0FF" stopOpacity={0.24} />
            <Stop offset="0.6" stopColor="#BCD2FF" stopOpacity={0.06} />
            <Stop offset="1" stopColor="#BCD2FF" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="hlLens" cx="34%" cy="45%" rx="66%" ry="110%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0.95} />
            <Stop offset="0.45" stopColor="#E6EFFF" stopOpacity={0.6} />
            <Stop offset="1" stopColor="#CFE0FF" stopOpacity={0.2} />
          </RadialGradient>
          <RadialGradient id="hlCore" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
            <Stop offset="0.4" stopColor="#F4F8FF" stopOpacity={0.75} />
            <Stop offset="1" stopColor="#DCE8FF" stopOpacity={0} />
          </RadialGradient>
          <ClipPath id="hlClip">
            <Path d={LENS} />
          </ClipPath>
        </Defs>
        <Ellipse cx={90} cy={248} rx={230} ry={150} fill="url(#hlHalo)" />
        <G clipPath="url(#hlClip)">
          <Rect x={54} y={226} width={122} height={46} fill="url(#hlLens)" />
        </G>
        <Path d={DRL} fill="none" stroke="#FFFFFF" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        <Ellipse cx={92} cy={248} rx={26} ry={20} fill="url(#hlCore)" />
        <Ellipse cx={84} cy={248} rx={150} ry={5} fill="url(#hlCore)" opacity={0.45} />
      </Svg>
    </Reanimated.View>
  );
}

/** Область и контур заднего фонаря на том же фото сбоку. */
const TAIL_BOX = { x: 1080, y: -20, w: 460, h: 400 };
const TAIL_LENS = 'M1272 162 L1290 158 L1340 157.5 L1355 161 L1355 182 L1350 195 L1341 192 L1302 180 L1285 173 Z';

/** Задний фонарь поверх фото сбоку: красное стекло, полоса габарита и ореол. */
export function TailLight({ active, scale }: { active: boolean; scale: number }) {
  const style = useLightsOn(active);
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[{ position: 'absolute', left: TAIL_BOX.x * scale, top: TAIL_BOX.y * scale, width: TAIL_BOX.w * scale, height: TAIL_BOX.h * scale }, style]}
    >
      <Svg width="100%" height="100%" viewBox={`${TAIL_BOX.x} ${TAIL_BOX.y} ${TAIL_BOX.w} ${TAIL_BOX.h}`}>
        <Defs>
          <RadialGradient id="tlHalo" cx="50%" cy="50%" rx="50%" ry="50%">
            <Stop offset="0" stopColor="#FF2A38" stopOpacity={0.55} />
            <Stop offset="0.3" stopColor="#FF1F30" stopOpacity={0.2} />
            <Stop offset="0.65" stopColor="#FF1F30" stopOpacity={0.05} />
            <Stop offset="1" stopColor="#FF1F30" stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="tlLens" cx="72%" cy="45%" rx="75%" ry="120%">
            <Stop offset="0" stopColor="#FF6A6A" stopOpacity={0.95} />
            <Stop offset="0.45" stopColor="#FF2436" stopOpacity={0.8} />
            <Stop offset="1" stopColor="#E0142A" stopOpacity={0.35} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={1322} cy={174} rx={200} ry={140} fill="url(#tlHalo)" />
        <Path d={TAIL_LENS} fill="url(#tlLens)" />
        <Path d="M1286 164 L1312 162.5 L1346 163 L1349 184" fill="none" stroke="#FFD5D0" strokeWidth={2.8} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
    </Reanimated.View>
  );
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
