import React from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { images } from '../assets/images';
import { DashHeader, LinkProps } from '../components/DashHeader';
import { Bar, BigNumber, FadedImage, Glow, haloOf, Screen, SubLine } from '../components/ui/Screen';
import { LIMITS } from '../config/mazdaPids';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, fmt, num } from '../theme';

type WheelKey = 'FL' | 'FR' | 'RL' | 'RR';

const NAME: Record<WheelKey, string> = { FL: 'Передняя левая', FR: 'Передняя правая', RL: 'Задняя левая', RR: 'Задняя правая' };
const SHORT: Record<WheelKey, string> = { FL: 'ПЛ', FR: 'ПП', RL: 'ЗЛ', RR: 'ЗП' };

/** Шкала давления, bar. */
const SCALE = { min: 1.8, max: 3.0 };

const fmtP = (bar: number | undefined) => fmt(bar, 2);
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

/** Машина сверху (нос влево, верх картинки — правый борт) с точками на колёсах и подписями давления. */
function TopView({ tpms }: { tpms: ObdSnapshot['tpms'] }) {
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
                accessibilityLabel={`${NAME[key]}: ${fmtP(bar)} бар${warn ? ', вне нормы' : ''}`}
              >
                {SHORT[key]} <Text style={[styles.wheelVal, num, { color: warn ? colors.warning : colors.text }]}>{fmtP(bar)}</Text>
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
        value={fmtP(bar)}
        unit="bar"
        color={bar === undefined ? undefined : color}
        a11y={worst ? `${NAME[worst]}: ${fmtP(bar)} бар` : 'Давление в шинах: нет данных'}
      />
      <SubLine left={status} leftColor={warn ? colors.warningText : undefined} />
      <Bar
        pct={bar !== undefined ? scalePos(bar) : undefined}
        color={color}
        zone={[scalePos(LIMITS.tpms.lowBar), scalePos(LIMITS.tpms.highBar)]}
        marker
        a11y={`Давление ${fmtP(bar)}, норма ${fmtP(LIMITS.tpms.lowBar)}–${fmtP(LIMITS.tpms.highBar)}`}
      />
      <View style={styles.marks} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={[styles.markWrap, { left: `${scalePos(LIMITS.tpms.lowBar) * 100}%` }]}>
          <Text style={[styles.mark, num]}>{fmtP(LIMITS.tpms.lowBar)}</Text>
        </View>
        <View style={[styles.markWrap, { left: `${scalePos(LIMITS.tpms.highBar) * 100}%` }]}>
          <Text style={[styles.mark, num]}>{fmtP(LIMITS.tpms.highBar)}</Text>
        </View>
      </View>
      <TopView tpms={tpms} />
    </Screen>
  );
}

const styles = StyleSheet.create({

  marks: { marginTop: -6, marginHorizontal: 8, height: 14 },
  markWrap: { position: 'absolute', width: 60, marginLeft: -30, alignItems: 'center' },
  mark: { fontSize: 11, fontWeight: '600', color: colors.textMuted },

  art: { marginTop: 'auto', zIndex: -1 },
  dot: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  labelWrap: { position: 'absolute', width: 120, alignItems: 'center' },
  wheelShort: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  wheelVal: { fontSize: 15, fontWeight: '700' },
});
