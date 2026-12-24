import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { images } from '../assets/images';
import { DashHeader, LinkProps } from '../components/DashHeader';
import { useDriveIn, useFadeOut, useReveal, useShift } from '../components/ui/DriveIn';
import { FrontLights } from '../components/ui/Headlight';
import { Bar, BigNumber, FadedImage, Glow, Screen, SubLine, Tile, Tiles, useNavInsets } from '../components/ui/Screen';
import { LIMITS } from '../config/mazdaPids';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, fmt, num, UI_LIMITS } from '../theme';
import { fmtNum, fmtRuntime } from '../utils/format';

function oilStatus(t?: number) {
  if (t === undefined) return 'нет данных';
  if (t < LIMITS.engineOil.coldBelow) return 'холодное';
  if (t > LIMITS.engineOil.hotAbove) return 'перегрев';
  return 'норма';
}

/** Значение 011F свежее этого — двигатель работает, таймер тикает между опросами. */
const RUNTIME_FRESH_MS = 15_000;

/** Время работы ДВС: между опросами 011F досчитывается по часам, чтобы секунды шли ровно. */
function useRuntime(sec: number | undefined, at: number | undefined, running: boolean): number | undefined {
  const [now, setNow] = useState(() => Date.now());
  const live = sec !== undefined && at !== undefined && running && now - at < RUNTIME_FRESH_MS;
  useEffect(() => {
    if (sec === undefined || at === undefined || !running) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [sec, at, running]);
  if (sec === undefined) return undefined;
  return live ? sec + Math.max(0, (now - (at ?? now)) / 1000) : sec;
}

const hot = (v: number | undefined, above: number) => (v !== undefined && v > above ? colors.accentText : undefined);

/** Приборка · Двигатель: фото моторного отсека, температура масла ДВС, АКПП, антифриз, впуск. */
export function EngineScreen({ snapshot, active = true, ...link }: LinkProps & { snapshot: ObdSnapshot; active?: boolean }) {
  const { width } = useWindowDimensions();
  const nav = useNavInsets();
  const v = snapshot.values;
  const oil = v.oilTemp;
  const max = UI_LIMITS.tempScaleMaxC;
  // Машина сверху 390×356 (макет), сразу под верхом шапки — капсулы лежат поверх.
  const k = Math.min(1.15, width / 390);
  const imgW = 390 * k;
  const imgH = 356 * k;
  const overheat = oil !== undefined && oil > LIMITS.engineOil.hotAbove;
  // Подъезжает сверху капотом вниз с включёнными фарами; после остановки фары гаснут, затем капот просвечивает на 50 %.
  const { p } = useDriveIn(active);
  const drive = useShift(p, 'y', -420 * k);
  const hood = useFadeOut(useReveal(active, 2100, 1400), 0.5);
  const runtime = useRuntime(v.runtime, snapshot.runtimeAt, (v.rpm ?? 0) > 0 && active);
  const ltftWarn = v.ltft !== undefined && Math.abs(v.ltft) > LIMITS.ltftWarnPct;
  return (
    <Screen dash>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: nav.top + 2 + imgH, zIndex: -1 }} pointerEvents="none">
        <Glow left={-85 * k} top={nav.top + 6 * k} width={560 * k} height={360 * k} color="#3A3A44" opacity={0.55} />
        {/* Пара совмещена пиксель в пиксель: обе картинки в одном контейнере, одного размера. */}
        <Reanimated.View style={[{ position: 'absolute', left: (width - imgW) / 2, top: nav.top + 2, width: imgW, height: imgH }, drive]}>
          <FadedImage source={images.engineOpen} width={imgW} height={imgH} mask="vertical" stops={[0.16, 0.88]} a11y="Моторный отсек Mazda 3, вид сверху" />
          <Reanimated.View style={[StyleSheet.absoluteFill, hood]}>
            <FadedImage source={images.engineClosed} width={imgW} height={imgH} mask="vertical" stops={[0.16, 0.88]} />
          </Reanimated.View>
          <FrontLights active={active} scale={imgW / 900} />
        </Reanimated.View>
      </View>
      <DashHeader {...link} />
      {/* Отступ до «102 °C» под новое фото: 262 pt от низа шапки в макете (минус два зазора по 12). */}
      <View style={{ height: imgH - 118 }} />
      <BigNumber value={fmt(oil)} unit="°C" color={overheat ? colors.accentText : undefined} style={{ marginTop: 0 }} a11y={`Масло двигателя ${fmt(oil)} градусов, ${oilStatus(oil)}`} />
      <SubLine left={`Масло двигателя · ${oilStatus(oil)}`} right={`до ${LIMITS.engineOil.normalMax}°`} />
      <Bar
        pct={oil !== undefined ? oil / max : undefined}
        color={overheat ? colors.accentText : colors.text}
        red={LIMITS.engineOil.normalMax / max}
        a11y={`Масло двигателя ${fmt(oil)} из ${max} градусов`}
      />
      <View style={styles.line} accessible accessibilityLabel={`Работа двигателя с момента запуска: ${runtime !== undefined ? fmtRuntime(runtime) : 'нет данных'}`}>
        <Text style={styles.title}>РАБОТА ДВС</Text>
        <Text style={[styles.val, num]}>{runtime !== undefined ? fmtRuntime(runtime) : '—'}</Text>
      </View>
      <Tiles>
        <Tile label="Масло АКПП" value={v.atfTemp !== undefined ? fmt(v.atfTemp) : undefined} unit="°C" color={hot(v.atfTemp, LIMITS.atf.hotAbove)} />
        <Tile label="Антифриз" value={v.coolant !== undefined ? fmt(v.coolant) : undefined} unit="°C" color={hot(v.coolant, LIMITS.coolant.hotAbove)} />
        <Tile label="Впуск" value={v.iat !== undefined ? fmt(v.iat) : undefined} unit="°C" />
      </Tiles>
      <View
        style={styles.line}
        accessible
        accessibilityLabel={`Топливная рампа ${fmt(v.railPressure)} бар, коррекция LTFT ${fmtNum(v.ltft, 1)} процента${ltftWarn ? ', вне нормы' : ''}`}
      >
        <Text style={styles.meta} numberOfLines={1}>
          Топливная рампа <Text style={[styles.val, num]}>{v.railPressure !== undefined ? `${fmt(v.railPressure)} бар` : '—'}</Text>
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          Коррекция LTFT{' '}
          <Text style={[styles.val, num, ltftWarn && { color: colors.warningText }]}>
            {v.ltft !== undefined ? `${v.ltft > 0 ? '+' : ''}${fmtNum(v.ltft, 1)}%` : '—'}
          </Text>
        </Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // Как строка «I-ACTIV AWD» на «Езде»: тихая, в одну линию, значения ярче.
  line: { marginTop: 6, marginHorizontal: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  title: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, color: colors.textMuted },
  meta: { fontSize: 12, color: colors.textMuted, flexShrink: 1 },
  val: { fontSize: 12, fontWeight: '700', color: colors.text },
});
