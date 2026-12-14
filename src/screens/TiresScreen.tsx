import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { images } from '../assets/images';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { LIMITS } from '../config/mazdaPids';
import { ObdSnapshot, WheelData } from '../services/obdPoller';
import { BAR_TO_PSI, colors, fmt, num, space, UI_LIMITS } from '../theme';

type Unit = 'bar' | 'psi';
type WheelKey = 'FL' | 'FR' | 'RL' | 'RR';
const UNIT_KEY = 'mazda3obd.pressureUnit';

const WHEELS: { key: WheelKey; short: string; name: string }[] = [
  { key: 'FL', short: 'ПЛ', name: 'Передняя левая' },
  { key: 'FR', short: 'ПП', name: 'Передняя правая' },
  { key: 'RL', short: 'ЗЛ', name: 'Задняя левая' },
  { key: 'RR', short: 'ЗП', name: 'Задняя правая' },
];

// Геометрия схемы из html/Tires.dc.html (карточка 358 pt; фото и точки — от центра).
const BAY_H = 340;
const CAR_W = 170;
const CAR_H = 302;
const CAR_TOP = 19;
const DOT_DX = 58;
const DOT_Y = { front: 79, rear: 255 };
const TILE = { w: 96, h: 92, side: 10, front: 33, rear: 209 };

const conv = (bar: number | undefined, unit: Unit) => (bar === undefined ? undefined : unit === 'psi' ? bar * BAR_TO_PSI : bar);
const fmtP = (bar: number | undefined, unit: Unit) => fmt(conv(bar, unit), unit === 'psi' ? 1 : 2);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined);

interface WheelState {
  bar?: number;
  tempC?: number;
  /** Насколько ниже среднего по трём остальным, bar. */
  delta?: number;
  low: boolean;
  /** Вне допустимого диапазона (из сервиса опроса). */
  outOfRange: boolean;
  warn: boolean;
}

function analyze(tpms: ObdSnapshot['tpms']): Record<WheelKey, WheelState> {
  const out = {} as Record<WheelKey, WheelState>;
  for (const { key } of WHEELS) {
    const w: WheelData = tpms[key];
    const others = WHEELS.filter((o) => o.key !== key)
      .map((o) => tpms[o.key].pressureBar)
      .filter((v): v is number => v !== undefined);
    const avg = others.length === 3 ? mean(others) : undefined;
    const delta = avg !== undefined && w.pressureBar !== undefined ? avg - w.pressureBar : undefined;
    const low = delta !== undefined && delta >= UI_LIMITS.tireDeltaBar;
    out[key] = { bar: w.pressureBar, tempC: w.tempC, delta, low, outOfRange: w.warn, warn: low || w.warn };
  }
  return out;
}

// ───────────── Компоненты ─────────────

function UnitSwitch({ unit, onChange }: { unit: Unit; onChange: (u: Unit) => void }) {
  return (
    <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Единицы давления">
      {(['bar', 'psi'] as Unit[]).map((u) => {
        const on = u === unit;
        return (
          <Pressable
            key={u}
            onPress={() => onChange(u)}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={u === 'bar' ? 'бар' : 'пси'}
            style={[styles.segBtn, on && { backgroundColor: colors.text }]}
          >
            <Text style={[styles.segText, { color: on ? colors.bg : colors.textMuted, fontWeight: on ? '800' : '700' }]}>{u}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function WheelTile({ short, name, w, unit, style }: { short: string; name: string; w: WheelState; unit: Unit; style: object }) {
  const warn = w.warn;
  const a11y =
    `${name}: ${fmtP(w.bar, unit)} ${unit === 'bar' ? 'бар' : 'пси'}, ${fmt(w.tempC)} градусов` +
    (w.low ? ', ниже остальных' : w.outOfRange ? ', давление вне нормы' : '');
  return (
    <View style={[styles.tile, warn && styles.tileWarn, style]} accessible accessibilityLabel={a11y}>
      <Text style={[styles.tileLabel, warn && { color: colors.warning }]}>{short}</Text>
      <Text style={[styles.tileValue, num, warn && { color: colors.warning }]}>{fmtP(w.bar, unit)}</Text>
      <Text style={[styles.tileSub, num, warn && { color: colors.warningTileSub }]}>
        {unit} · {fmt(w.tempC)} °C
      </Text>
    </View>
  );
}

function Dot({ x, y, warn }: { x: number; y: number; warn: boolean }) {
  const halo = warn ? 5 : 4;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x - 5 - halo,
        top: y - 5 - halo,
        width: 10 + halo * 2,
        height: 10 + halo * 2,
        borderRadius: 5 + halo,
        backgroundColor: warn ? 'rgba(245,165,36,0.28)' : 'rgba(228,228,232,0.18)',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: warn ? colors.warning : colors.neutralBar }} />
    </View>
  );
}

/** Края фото мягко растворяются: 0→12% и 88→100% по ширине. */
function EdgeFade() {
  const fadeW = CAR_W * 0.12;
  return (
    <Svg width={CAR_W} height={CAR_H} style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <LinearGradient id="l" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.tireBay} stopOpacity={1} />
          <Stop offset="1" stopColor={colors.tireBay} stopOpacity={0} />
        </LinearGradient>
        <LinearGradient id="r" x1="0" y1="0" x2="1" y2="0">
          <Stop offset="0" stopColor={colors.tireBay} stopOpacity={0} />
          <Stop offset="1" stopColor={colors.tireBay} stopOpacity={1} />
        </LinearGradient>
      </Defs>
      <Rect x={0} y={0} width={fadeW} height={CAR_H} fill="url(#l)" />
      <Rect x={CAR_W - fadeW} y={0} width={fadeW} height={CAR_H} fill="url(#r)" />
    </Svg>
  );
}

function TireBay({ wheels, unit }: { wheels: Record<WheelKey, WheelState>; unit: Unit }) {
  const [width, setWidth] = useState(358);
  const cx = width / 2;
  return (
    <View style={styles.bay} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityLabel="Схема давления в шинах">
      <View style={{ position: 'absolute', left: cx - CAR_W / 2, top: CAR_TOP, width: CAR_W, height: CAR_H }}>
        <Image source={images.carTop} style={{ width: CAR_W, height: CAR_H }} resizeMode="cover" accessibilityLabel="Mazda 3, вид сверху" />
        <EdgeFade />
      </View>
      <Dot x={cx - DOT_DX} y={DOT_Y.front} warn={wheels.FL.warn} />
      <Dot x={cx + DOT_DX} y={DOT_Y.front} warn={wheels.FR.warn} />
      <Dot x={cx - DOT_DX} y={DOT_Y.rear} warn={wheels.RL.warn} />
      <Dot x={cx + DOT_DX} y={DOT_Y.rear} warn={wheels.RR.warn} />
      {WHEELS.map((wh) => (
        <WheelTile
          key={wh.key}
          short={wh.short}
          name={wh.name}
          w={wheels[wh.key]}
          unit={unit}
          style={{
            [wh.key.endsWith('L') ? 'left' : 'right']: TILE.side,
            top: wh.key.startsWith('F') ? TILE.front : TILE.rear,
          }}
        />
      ))}
    </View>
  );
}

function WarningBanner({ title, text }: { title: string; text: string }) {
  return (
    <View style={styles.banner} accessible accessibilityRole="alert" accessibilityLabel={`Внимание. ${title}. ${text}`}>
      <View style={{ marginTop: 1 }}>
        <Icon name="warning" size={22} color={colors.warning} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.bannerTitle}>{title}</Text>
        <Text style={styles.bannerText}>{text}</Text>
      </View>
    </View>
  );
}

function AvgTile({ label, bar, unit }: { label: string; bar?: number; unit: Unit }) {
  return (
    <View style={styles.avg} accessible accessibilityLabel={`${label}: ${fmtP(bar, unit)} ${unit === 'bar' ? 'бар' : 'пси'}`}>
      <Text style={styles.avgLabel}>{label}</Text>
      <Text style={[styles.avgValue, num]}>
        {fmtP(bar, unit)} <Text style={styles.avgUnit}>{unit}</Text>
      </Text>
    </View>
  );
}

// ───────────── Экран ─────────────

export function TiresScreen({ snapshot }: { snapshot: ObdSnapshot }) {
  const [unit, setUnit] = useState<Unit>('bar');

  useEffect(() => {
    AsyncStorage.getItem(UNIT_KEY).then((v) => v === 'psi' && setUnit('psi'), () => undefined);
  }, []);
  const changeUnit = (u: Unit) => {
    setUnit(u);
    void AsyncStorage.setItem(UNIT_KEY, u);
  };

  const wheels = analyze(snapshot.tpms);
  const lowest = WHEELS.filter((w) => wheels[w.key].low).sort((a, b) => (wheels[b.key].delta ?? 0) - (wheels[a.key].delta ?? 0))[0];
  const outOfRange = WHEELS.find((w) => wheels[w.key].outOfRange);

  let banner: { title: string; text: string } | undefined;
  const advice = 'Проверьте шину и подкачайте до нормы с таблички на стойке водительской двери.';
  if (lowest) {
    const d = wheels[lowest.key].delta ?? 0;
    const dTxt = unit === 'psi' ? `${(d * BAR_TO_PSI).toFixed(1)} psi` : `${d.toFixed(2)} bar`;
    banner = { title: `${lowest.name} ниже остальных`, text: `${dTxt} ниже среднего по другим колёсам. ${advice}` };
  } else if (outOfRange) {
    const w = wheels[outOfRange.key];
    banner = {
      title: `${outOfRange.name}: давление вне нормы`,
      text: `${fmtP(w.bar, unit)} ${unit} при норме ${fmtP(LIMITS.tpms.lowBar, unit)}–${fmtP(LIMITS.tpms.highBar, unit)} ${unit}. ${advice}`,
    };
  }

  const frontAvg = mean([wheels.FL.bar, wheels.FR.bar].filter((v): v is number => v !== undefined));
  const rearAvg = mean([wheels.RL.bar, wheels.RR.bar].filter((v): v is number => v !== undefined));

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <ScreenHeader title="Шины" subtitle="TPMS · давление и температура" right={<UnitSwitch unit={unit} onChange={changeUnit} />} />
      <TireBay wheels={wheels} unit={unit} />
      {banner && <WarningBanner title={banner.title} text={banner.text} />}
      <View style={styles.avgRow}>
        <AvgTile label="Перед, среднее" bar={frontAvg} unit={unit} />
        <AvgTile label="Зад, среднее" bar={rearAvg} unit={unit} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.screen, paddingBottom: 24 },

  segment: { flexDirection: 'row', padding: 3, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  segBtn: { height: 32, minWidth: 48, paddingHorizontal: 12, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 13 },

  bay: {
    height: BAY_H,
    marginTop: 8,
    borderRadius: 28,
    backgroundColor: colors.tireBay,
    borderWidth: 1,
    borderColor: colors.tireBayBorder,
    overflow: 'hidden',
  },
  tile: {
    position: 'absolute',
    width: TILE.w,
    height: TILE.h,
    borderRadius: 18,
    backgroundColor: colors.tile,
    borderWidth: 1,
    borderColor: colors.tileBorder,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  tileWarn: { backgroundColor: colors.warningTileBg, borderWidth: 1.5, borderColor: colors.warning },
  tileLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 1, color: colors.textMuted },
  tileValue: { fontSize: 26, lineHeight: 28, fontWeight: '800', color: colors.text },
  tileSub: { fontSize: 12, color: colors.textMuted },

  banner: {
    marginTop: space.gap,
    flexDirection: 'row',
    gap: 12,
    alignItems: 'flex-start',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    backgroundColor: colors.warningBg,
    borderWidth: 1,
    borderColor: colors.warningBorder,
  },
  bannerTitle: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: colors.warningText },
  bannerText: { fontSize: 13, lineHeight: 18, color: colors.textSecondary },

  avgRow: { marginTop: space.gap, flexDirection: 'row', gap: space.gap },
  avg: { flex: 1, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, gap: 4 },
  avgLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  avgValue: { fontSize: 20, fontWeight: '800', color: colors.text },
  avgUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
});
