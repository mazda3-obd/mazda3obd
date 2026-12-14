import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { images } from '../assets/images';
import { DashHeader, LinkProps } from '../components/DashHeader';
import { Bar, BigNumber, FadedImage, Glow, haloOf, Screen, SubLine } from '../components/ui/Screen';
import { LIMITS } from '../config/mazdaPids';
import { ObdSnapshot } from '../services/obdPoller';
import { BAR_TO_PSI, colors, fmt, num } from '../theme';
import { storage } from '../utils/storage';

type Unit = 'bar' | 'psi';
type WheelKey = 'FL' | 'FR' | 'RL' | 'RR';
const UNIT_KEY = 'mazda3obd.pressureUnit';

const NAME: Record<WheelKey, string> = { FL: 'Передняя левая', FR: 'Передняя правая', RL: 'Задняя левая', RR: 'Задняя правая' };
const SHORT: Record<WheelKey, string> = { FL: 'ПЛ', FR: 'ПП', RL: 'ЗЛ', RR: 'ЗП' };

/** Шкала давления, bar. */
const SCALE = { min: 1.8, max: 3.0 };

const conv = (bar: number | undefined, unit: Unit) => (bar === undefined ? undefined : unit === 'psi' ? bar * BAR_TO_PSI : bar);
const fmtP = (bar: number | undefined, unit: Unit) => fmt(conv(bar, unit), unit === 'psi' ? 1 : 2);
const scalePos = (bar: number) => (bar - SCALE.min) / (SCALE.max - SCALE.min);

type Level = 'low' | 'high' | 'ok' | 'none';
function levelOf(bar?: number): Level {
  if (bar === undefined) return 'none';
  if (bar < LIMITS.tpms.lowBar) return 'low';
  if (bar > LIMITS.tpms.highBar) return 'high';
  return 'ok';
}

/** Худшее колесо: дальше всех за пределами нормы; если все в норме — с самым низким давлением. */
function worstWheel(tpms: ObdSnapshot['tpms']): WheelKey | undefined {
  const keys = (Object.keys(NAME) as WheelKey[]).filter((k) => tpms[k].pressureBar !== undefined);
  if (keys.length === 0) return undefined;
  const out = (k: WheelKey) => {
    const b = tpms[k].pressureBar!;
    return Math.max(LIMITS.tpms.lowBar - b, b - LIMITS.tpms.highBar, 0);
  };
  return [...keys].sort((a, b) => out(b) - out(a) || tpms[a].pressureBar! - tpms[b].pressureBar!)[0];
}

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

/** Машина сверху (нос влево, верх картинки — правый борт) с точками на колёсах и подписями давления. */
function TopView({ tpms, unit }: { tpms: ObdSnapshot['tpms']; unit: Unit }) {
  const { width } = useWindowDimensions();
  const k = Math.min(1.15, width / 390);
  const s = (v: number) => v * k;
  // Начало блока — y 400 на макете; картинка 340×191 по центру экрана.
  const cx = (width - 32) / 2; // центр блока (контент с полями 16)
  const imgLeft = cx - s(170);
  const wheels: { key: WheelKey; dx: number; row: 'top' | 'bottom' }[] = [
    { key: 'FR', dx: 63, row: 'top' },
    { key: 'RR', dx: 260.2, row: 'top' },
    { key: 'FL', dx: 63, row: 'bottom' },
    { key: 'RL', dx: 260.2, row: 'bottom' },
  ];
  return (
    <View style={[styles.art, { height: s(246) }]}>
      <Glow left={cx - s(235)} top={s(-10)} width={s(470)} height={s(300)} color="#3A3A44" opacity={0.55} />
      <FadedImage source={images.carTop} width={s(340)} height={s(191)} mask="radial" style={{ left: imgLeft, top: s(32) }} a11y="Mazda 3, вид сверху" />
      {wheels.map(({ key, dx, row }) => {
        const bar = tpms[key].pressureBar;
        const warn = levelOf(bar) === 'low' || levelOf(bar) === 'high' || tpms[key].warn;
        const color = warn ? colors.warning : colors.neutralBar;
        const dotTop = s(32) + s(row === 'top' ? 25.56 : 155.44);
        const x = imgLeft + s(dx);
        return (
          <React.Fragment key={key}>
            <View
              pointerEvents="none"
              style={[styles.dot, { left: x, top: dotTop, backgroundColor: color, boxShadow: `0 0 0 5px ${haloOf(color, warn ? 0.3 : 0.18)}` } as object]}
            />
            <View style={[styles.labelWrap, { left: x + 5 - 60, top: row === 'top' ? s(10) : s(227) }]}>
              <Text
                style={styles.wheelShort}
                accessibilityLabel={`${NAME[key]}: ${fmtP(bar, unit)} ${unit === 'bar' ? 'бар' : 'пси'}${warn ? ', вне нормы' : ''}`}
              >
                {SHORT[key]} <Text style={[styles.wheelVal, num, { color: warn ? colors.warning : colors.text }]}>{fmtP(bar, unit)}</Text>
              </Text>
            </View>
          </React.Fragment>
        );
      })}
    </View>
  );
}

/** Приборка · Шины: давление худшего колеса, шкала нормы, машина сверху. */
export function TiresScreen({ snapshot, ...link }: LinkProps & { snapshot: ObdSnapshot }) {
  const [unit, setUnit] = useState<Unit>('bar');
  useEffect(() => {
    storage.getItem(UNIT_KEY).then((v) => v === 'psi' && setUnit('psi'), () => undefined);
  }, []);
  const changeUnit = (u: Unit) => {
    setUnit(u);
    void storage.setItem(UNIT_KEY, u);
  };

  const tpms = snapshot.tpms;
  const worst = worstWheel(tpms);
  const bar = worst ? tpms[worst].pressureBar : undefined;
  const lvl = levelOf(bar);
  const warn = lvl === 'low' || lvl === 'high';
  const color = warn ? colors.warning : colors.text;
  const status =
    !worst ? 'Нет данных TPMS' : warn ? `${NAME[worst]} — ${lvl === 'low' ? 'низкое' : 'высокое'}` : 'Все шины в норме';

  return (
    <Screen dash>
      <DashHeader {...link} />
      <BigNumber
        value={fmtP(bar, unit)}
        unit={unit}
        color={bar === undefined ? undefined : color}
        a11y={worst ? `${NAME[worst]}: ${fmtP(bar, unit)} ${unit === 'bar' ? 'бар' : 'пси'}` : 'Давление в шинах: нет данных'}
      />
      <SubLine left={status} leftColor={warn ? colors.warningText : undefined} right={<UnitSwitch unit={unit} onChange={changeUnit} />} />
      <Bar
        pct={bar !== undefined ? scalePos(bar) : undefined}
        color={color}
        zone={[scalePos(LIMITS.tpms.lowBar), scalePos(LIMITS.tpms.highBar)]}
        marker
        a11y={`Давление ${fmtP(bar, unit)}, норма ${fmtP(LIMITS.tpms.lowBar, unit)}–${fmtP(LIMITS.tpms.highBar, unit)}`}
      />
      <View style={styles.marks} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={[styles.markWrap, { left: `${scalePos(LIMITS.tpms.lowBar) * 100}%` }]}>
          <Text style={[styles.mark, num]}>{fmtP(LIMITS.tpms.lowBar, unit)}</Text>
        </View>
        <View style={[styles.markWrap, { left: `${scalePos(LIMITS.tpms.highBar) * 100}%` }]}>
          <Text style={[styles.mark, num]}>{fmtP(LIMITS.tpms.highBar, unit)}</Text>
        </View>
      </View>
      <TopView tpms={tpms} unit={unit} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', padding: 3, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  segBtn: { height: 30, minWidth: 44, paddingHorizontal: 10, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 13 },

  marks: { marginTop: -6, marginHorizontal: 8, height: 14 },
  markWrap: { position: 'absolute', width: 60, marginLeft: -30, alignItems: 'center' },
  mark: { fontSize: 11, fontWeight: '600', color: colors.textMuted },

  art: { marginTop: 'auto', zIndex: -1 },
  dot: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  labelWrap: { position: 'absolute', width: 120, alignItems: 'center' },
  wheelShort: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  wheelVal: { fontSize: 15, fontWeight: '700' },
});
