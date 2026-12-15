import React from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import Reanimated from 'react-native-reanimated';
import { images } from '../assets/images';
import { DashHeader, LinkProps } from '../components/DashHeader';
import { useDriveIn, useShift } from '../components/ui/DriveIn';
import { Bar, BigNumber, FadedImage, Glow, Screen, SubLine, Tile, Tiles, useNavInsets } from '../components/ui/Screen';
import { LIMITS } from '../config/mazdaPids';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, fmt, UI_LIMITS } from '../theme';

function oilStatus(t?: number) {
  if (t === undefined) return 'нет данных';
  if (t < LIMITS.engineOil.coldBelow) return 'холодное';
  if (t > LIMITS.engineOil.hotAbove) return 'перегрев';
  return 'норма';
}

const hot = (v: number | undefined, above: number) => (v !== undefined && v > above ? colors.accentText : undefined);

/** Приборка · Двигатель: фото моторного отсека, температура масла ДВС, АКПП, антифриз, впуск. */
export function EngineScreen({ snapshot, active = true, ...link }: LinkProps & { snapshot: ObdSnapshot; active?: boolean }) {
  const { width } = useWindowDimensions();
  const nav = useNavInsets();
  const v = snapshot.values;
  const oil = v.oilTemp;
  const max = UI_LIMITS.tempScaleMaxC;
  // Фото во всю ширину (макет 390×333), на 10 pt ниже верха шапки — капсулы лежат поверх.
  const imgW = Math.min(width, 390 * 1.15);
  const imgH = imgW * (768 / 900);
  const k = imgW / 390;
  const overheat = oil !== undefined && oil > LIMITS.engineOil.hotAbove;
  // Машина снята капотом вниз — подъезжает сверху.
  const { p } = useDriveIn(active);
  const drive = useShift(p, 'y', -420 * k);
  return (
    <Screen dash>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: nav.top + 10 + imgH, zIndex: -1 }} pointerEvents="none">
        <Glow left={-85 * k} top={nav.top + 6 * k} width={560 * k} height={360 * k} color="#3A3A44" opacity={0.55} />
        <Reanimated.View style={[StyleSheet.absoluteFill, drive]}>
          <FadedImage source={images.engineBay} width={imgW} height={imgH} mask="vertical" style={{ left: (width - imgW) / 2 + 4 * k, top: nav.top + 10 }} a11y="Моторный отсек Mazda 3, вид сверху" />
        </Reanimated.View>
      </View>
      <DashHeader {...link} />
      <View style={{ height: Math.max(180, imgH - 71) }} />
      <BigNumber value={fmt(oil)} unit="°C" color={overheat ? colors.accentText : undefined} style={{ marginTop: 0 }} a11y={`Масло двигателя ${fmt(oil)} градусов, ${oilStatus(oil)}`} />
      <SubLine left={`Масло двигателя · ${oilStatus(oil)}`} right={`до ${LIMITS.engineOil.normalMax}°`} />
      <Bar
        pct={oil !== undefined ? oil / max : undefined}
        color={overheat ? colors.accentText : colors.text}
        red={LIMITS.engineOil.normalMax / max}
        a11y={`Масло двигателя ${fmt(oil)} из ${max} градусов`}
      />
      <Tiles>
        <Tile label="Масло АКПП" value={v.atfTemp !== undefined ? fmt(v.atfTemp) : undefined} unit="°C" color={hot(v.atfTemp, LIMITS.atf.hotAbove)} />
        <Tile label="Антифриз" value={v.coolant !== undefined ? fmt(v.coolant) : undefined} unit="°C" color={hot(v.coolant, LIMITS.coolant.hotAbove)} />
        <Tile label="Впуск" value={v.iat !== undefined ? fmt(v.iat) : undefined} unit="°C" />
      </Tiles>
    </Screen>
  );
}
