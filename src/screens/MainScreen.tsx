import React from 'react';
import { Image, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { images } from '../assets/images';
import { DashHeader, LinkProps } from '../components/DashHeader';
import { SpinWheel, useDriveIn, useFade, useShift } from '../components/ui/DriveIn';
import { Headlight } from '../components/ui/Headlight';
import { Bar, blur, BigNumber, Glow, Screen, SubLine, Tile, Tiles } from '../components/ui/Screen';
import { rangeKmFrom } from '../services/obdParser';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, fmt, num, UI_LIMITS } from '../theme';

interface Props extends LinkProps {
  snapshot: ObdSnapshot;
  /** Раздел открыт — при каждом открытии машина въезжает заново. */
  active?: boolean;
}

/**
 * Запас хода, км: (литры − резерв 8 л) ÷ скользящий средний расход × 100 — как у приборки Mazda.
 * Старый сохранённый снимок без среднего — по расходу по умолчанию.
 */
export function rangeKm(fuel: ObdSnapshot['fuel']): number | undefined {
  return fuel.rangeKm ?? rangeKmFrom(fuel.levelL, fuel.rangeAvgL100);
}

/**
 * Полоска заряда АКБ под напряжением бортсети. Двигатель заглушен: заряд по напряжению покоя
 * свинцово-кислотной АКБ, 11.8 V — 0 %, 12.7 V — 100 %. Двигатель работает: генератор заряжает
 * (13.2–15.0 V — норма, полная полоска), ниже — не заряжает, выше — перезаряд.
 */
export function batteryMeter(v: number, running: boolean): { pct: number; color: string; text: string } {
  if (running || v >= 13.2) {
    if (v > 15.0) return { pct: 1, color: colors.accentText, text: 'перезаряд' };
    if (v < 13.2) return { pct: Math.max(0, Math.min(1, (v - 11.8) / 0.9)), color: colors.warning, text: 'генератор не заряжает' };
    return { pct: 1, color: colors.ok, text: 'идёт зарядка' };
  }
  const pct = Math.max(0, Math.min(1, (v - 11.8) / 0.9));
  const color = v < 12.0 ? colors.accentText : v < 12.4 ? colors.warning : colors.ok;
  return { pct, color, text: `заряд около ${Math.round(pct * 100)} процентов` };
}

function GearValue({ gear, tcc }: { gear?: string; tcc: boolean }) {
  if (!gear) return <>—</>;
  return (
    <>
      {/^[1-6]$/.test(gear) ? (
        <>
          D<Text style={{ color: colors.accentText }}>{gear}</Text>
        </>
      ) : (
        gear
      )}
      {tcc ? <Text style={styles.tcc}> TCC</Text> : null}
    </>
  );
}

/** Плашка доли тяги на диске колеса. */
function AwdChip({ x, top, value, label }: { x: number; top: number; value?: number; label: string }) {
  return (
    <View style={[styles.chipWrap, { left: x - 70, top }]} pointerEvents="none">
      <View style={[styles.chip, blur(12)]} accessible accessibilityLabel={`${label}: ${fmt(value)} процентов`}>
        <Text style={[styles.chipValue, num]}>{fmt(value)}%</Text>
        <Text style={styles.chipLabel}>{label}</Text>
      </View>
    </View>
  );
}

/** Крупная машина сбоку с распределением тяги на колёсах. Координаты — от макета 390 pt. */
function CarArt({ awd, active }: { awd: ObdSnapshot['awd']; active: boolean }) {
  const { width } = useWindowDimensions();
  const k = Math.min(1.15, width / 390);
  const rear = awd.rearPct !== undefined ? Math.max(0, Math.min(100, awd.rearPct)) : undefined;
  const front = rear !== undefined ? 100 - rear : undefined;
  // Свечение под колёсами по доле тяги (без данных — как на макете).
  const frontGlow = 0.2 + 0.3 * ((front ?? 98) / 100);
  const rearGlow = 0.15 + 0.6 * ((rear ?? 2) / 50);
  const s = (v: number) => v * k;
  // Въезд справа капотом вперёд; колёса крутятся из того же прогресса, плашки — после остановки.
  const { p, after } = useDriveIn(active);
  const drive = useShift(p, 'x', s(460));
  const fade = useFade(after);
  const wheel = s(80.2);
  return (
    <View style={[styles.art, { height: s(200) }]} pointerEvents="none">
      <Glow left={s(-136)} top={s(-50)} width={s(520)} height={s(320)} color="#3A3A44" opacity={0.55} />
      <Reanimated.View style={[StyleSheet.absoluteFill, fade]}>
        <Glow left={s(30)} top={s(159)} width={s(160)} height={s(36)} color={colors.text} opacity={frontGlow} />
        <Glow left={s(314)} top={s(163)} width={s(110)} height={s(26)} color={colors.accentText} opacity={Math.min(0.75, rearGlow)} />
      </Reanimated.View>
      <Reanimated.View style={[{ position: 'absolute', left: s(-6), top: 0, width: s(540), height: s(196) }, drive]}>
        <Image source={images.carSide} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityLabel="Mazda 3 хэтчбек, вид сбоку" />
        <SpinWheel p={p} source={images.wheelFront} left={s(66.7)} top={s(104.5)} size={wheel} spin={657} />
        <SpinWheel p={p} source={images.wheelRear} left={s(408.5)} top={s(104.5)} size={wheel} spin={657} />
        <Headlight active={active} scale={s(540) / 1400} />
      </Reanimated.View>
      <Reanimated.View style={[StyleSheet.absoluteFill, fade]}>
        <AwdChip x={s(110)} top={s(155)} value={front} label="ПЕРЕД" />
        <AwdChip x={s(320)} top={s(155)} value={rear} label="ЗАД" />
      </Reanimated.View>
    </View>
  );
}

/** Приборка · Езда: запас хода, передача, скорость, бортсеть, i-ACTIV AWD. */
export function MainScreen(p: Props) {
  const s = p.snapshot;
  const range = rangeKm(s.fuel);
  const pct = s.fuel.levelPct;
  const low = pct !== undefined && pct <= UI_LIMITS.lowFuelPct;
  const awd = s.awd;
  return (
    <Screen dash>
      <DashHeader {...p} />
      <BigNumber value={fmt(range)} unit="км" a11y={`Запас хода ${fmt(range)} километров`} />
      <SubLine left={`Запас хода · ${fmt(s.fuel.levelL, 1)} л в баке`} right={`${fmt(pct)}%`} />
      <Bar pct={pct !== undefined ? pct / 100 : undefined} color={low ? colors.warning : colors.ok} a11y={`Бак заполнен на ${fmt(pct)} процентов`} />
      <Tiles>
        <Tile
          label="Передача"
          value={s.gear ? <GearValue gear={s.gear} tcc={s.tcc === 'LOCKED'} /> : undefined}
          a11y={`Передача ${s.gear ? (/^[1-6]$/.test(s.gear) ? `D${s.gear}` : s.gear) : 'нет данных'}${s.tcc === 'LOCKED' ? ', гидротрансформатор заблокирован' : ''}`}
        />
        <Tile label="Скорость" value={s.values.speed !== undefined ? fmt(s.values.speed) : undefined} unit="км/ч" />
        <Tile
          label="Бортсеть"
          value={s.voltage !== undefined ? `${fmt(s.voltage, 1)} V` : undefined}
          meter={s.voltage !== undefined ? batteryMeter(s.voltage, (s.values.rpm ?? 0) > 300) : undefined}
          a11y={s.voltage !== undefined ? `Бортсеть ${fmt(s.voltage, 1)} вольт, ${batteryMeter(s.voltage, (s.values.rpm ?? 0) > 300).text}` : 'Бортсеть: нет данных'}
        />
      </Tiles>
      <View style={styles.awdLine} accessible accessibilityLabel={`i-ACTIV AWD: ток соленоида ${fmt(awd.currentA, 2)} ампера, муфта ${fmt(awd.oilTempC)} градусов${awd.overheat ? ', перегрев' : ''}`}>
        <Text style={styles.awdTitle}>I-ACTIV AWD</Text>
        <Text style={styles.awdMeta} numberOfLines={1}>
          Соленоид <Text style={[styles.awdVal, num]}>{fmt(awd.currentA, 2)} A</Text> · Муфта{' '}
          <Text style={[styles.awdVal, num, awd.overheat && { color: colors.accentText }]}>{fmt(awd.oilTempC)} °C</Text>
        </Text>
      </View>
      <CarArt awd={awd} active={p.active ?? true} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  tcc: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  awdLine: { marginTop: 6, marginHorizontal: 8, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 },
  awdTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, color: colors.textMuted },
  awdMeta: { fontSize: 12, color: colors.textMuted, flexShrink: 1 },
  awdVal: { fontWeight: '700', color: colors.text },

  art: { marginTop: 'auto', zIndex: -1 },
  chipWrap: { position: 'absolute', width: 140, alignItems: 'center' },
  chip: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 12,
    backgroundColor: 'rgba(11,11,13,0.72)',
    borderWidth: 1,
    borderColor: colors.tileBorder,
  },
  chipValue: { fontSize: 17, lineHeight: 20, fontWeight: '400', color: colors.text },
  chipLabel: { fontSize: 9, fontWeight: '700', letterSpacing: 0.8, color: colors.textMuted },
});
