import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { LIMITS } from '../config/mazdaPids';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, fmt, num, sectionTitle, space, UI_LIMITS } from '../theme';
import { confirmAction } from '../utils/confirm';

interface Props {
  snapshot: ObdSnapshot;
  onResetTrip: () => void;
  onResetAll: () => void;
}

// ───────────── Топливо ─────────────

function FuelCard({ fuel, onResetTrip, onResetAll }: { fuel: ObdSnapshot['fuel'] } & Omit<Props, 'snapshot'>) {
  const inst = fuel.instant;
  const instUnit = inst?.unit === 'L/h' ? 'л/ч' : 'л/100';
  const low = fuel.levelPct !== undefined && fuel.levelPct <= UI_LIMITS.lowFuelPct;
  const tankColor = low ? colors.warning : colors.text;
  const levelPct = Math.max(0, Math.min(100, fuel.levelPct ?? 0));

  const confirmAll = () =>
    confirmAction('Сбросить всё?', 'Будут обнулены поездка и накопительный средний расход.', 'Сбросить', onResetAll);

  return (
    <Card style={{ paddingBottom: 18, gap: 14 }}>
      <Text style={sectionTitle} accessibilityRole="header">Топливо</Text>

      <View style={[styles.rowBetween, { alignItems: 'flex-end' }]}>
        <View
          style={{ gap: 4, flexShrink: 1 }}
          accessible
          accessibilityLabel={`Средний расход за поездку ${fmt(fuel.trip.avgL100, 1)} литра на 100 километров. ${fmt(fuel.trip.distanceKm, 1)} километра, ${fmt(fuel.trip.fuelL, 2)} литра`}
        >
          <Text style={styles.label}>Средний за поездку</Text>
          <View style={styles.baseline}>
            <Text style={[styles.hero, num]}>{fmt(fuel.trip.avgL100, 1)}</Text>
            <Text style={styles.heroUnit}>л/100 км</Text>
          </View>
          <Text style={[styles.sub, num]}>
            {fmt(fuel.trip.distanceKm, 1)} км · {fmt(fuel.trip.fuelL, 2)} л
          </Text>
        </View>
        <View
          style={{ alignItems: 'flex-end', gap: 4, paddingBottom: 22 }}
          accessible
          accessibilityLabel={`Сейчас ${fmt(inst?.value, 1)} ${inst?.unit === 'L/h' ? 'литра в час' : 'литра на 100 километров'}`}
        >
          <Text style={styles.label}>Сейчас</Text>
          <View style={[styles.baseline, { gap: 4 }]}>
            <Text style={[styles.now, num]}>{fmt(inst?.value, 1)}</Text>
            <Text style={styles.smallUnit}>{instUnit}</Text>
          </View>
        </View>
      </View>

      <View style={styles.divider} />

      <View style={[styles.rowBetween, { alignItems: 'flex-start', gap: 16 }]}>
        <View
          style={{ gap: 4, flexShrink: 1 }}
          accessible
          accessibilityLabel={`Общий средний расход ${fmt(fuel.total.avgL100, 1)} литра на 100 километров, ${fmt(fuel.total.distanceKm)} километров`}
        >
          <Text style={styles.label}>Общий средний</Text>
          <Text style={[styles.total, num]}>
            {fmt(fuel.total.avgL100, 1)} <Text style={styles.smallUnit}>л/100 · {fmt(fuel.total.distanceKm)} км</Text>
          </Text>
        </View>
        <View
          style={{ width: 150, alignItems: 'flex-end', gap: 6 }}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`Топливо в баке${low ? ', мало' : ''}`}
          accessibilityValue={{ min: 0, max: 100, now: Math.round(levelPct), text: `${fmt(fuel.levelPct)} процентов, ${fmt(fuel.levelL, 1)} литра` }}
        >
          {low ? (
            <View style={styles.lowRow}>
              <Icon name="alert" size={14} color={colors.warning} strokeWidth={2.2} />
              <Text style={styles.lowText}>В баке мало</Text>
            </View>
          ) : (
            <Text style={styles.label}>В баке</Text>
          )}
          <Text style={[styles.total, num, { color: tankColor }]}>
            {fmt(fuel.levelPct)}% · {fmt(fuel.levelL, 1)} л
          </Text>
          <View style={styles.tankTrack}>
            <View style={[styles.tankFill, { width: `${levelPct}%`, backgroundColor: low ? colors.warning : colors.neutralBar }]} />
          </View>
        </View>
      </View>

      <View style={styles.buttons}>
        <Pressable
          onPress={onResetTrip}
          accessibilityRole="button"
          style={({ pressed }) => [styles.btn, { backgroundColor: colors.track }, pressed && styles.pressed]}
        >
          <Text style={[styles.btnText, { color: colors.text }]}>Сбросить поездку</Text>
        </Pressable>
        <Pressable
          onPress={confirmAll}
          accessibilityRole="button"
          accessibilityHint="Обнуляет поездку и общий средний расход, спросит подтверждение"
          style={({ pressed }) => [styles.btn, styles.btnOutline, pressed && styles.pressed]}
        >
          <Text style={[styles.btnText, { color: colors.accentSoft }]}>Сбросить всё</Text>
        </Pressable>
      </View>
    </Card>
  );
}

// ───────────── Температуры ─────────────

function TempTile({ label, value, hotAbove }: { label: string; value?: number; hotAbove?: number }) {
  const pct = value === undefined ? 0 : Math.max(4, Math.min(100, Math.round((value / UI_LIMITS.tempScaleMaxC) * 100)));
  const hot = value !== undefined && hotAbove !== undefined && value > hotAbove;
  const color = hot ? colors.accentText : colors.text;
  return (
    <View
      style={styles.tempTile}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${label}${hot ? ', перегрев' : ''}`}
      accessibilityValue={{ min: 0, max: UI_LIMITS.tempScaleMaxC, now: Math.round(value ?? 0), text: `${fmt(value)} градусов` }}
    >
      <Text style={styles.label}>{label}</Text>
      <View style={[styles.baseline, { gap: 4 }]}>
        <Text style={[styles.tempValue, num, { color }]}>{fmt(value)}</Text>
        <Text style={styles.tempUnit}>°C</Text>
      </View>
      <View style={styles.tempTrack}>
        <View style={[styles.tempFill, { width: `${pct}%`, backgroundColor: hot ? colors.accentText : colors.neutralBar }]} />
      </View>
    </View>
  );
}

function TempsCard({ v }: { v: ObdSnapshot['values'] }) {
  return (
    <Card style={{ paddingBottom: 18, gap: 12 }}>
      <Text style={sectionTitle} accessibilityRole="header">Температуры</Text>
      <View style={styles.grid}>
        <TempTile label="Масло ДВС" value={v.oilTemp} hotAbove={LIMITS.engineOil.hotAbove} />
        <TempTile label="Масло АКПП" value={v.atfTemp} hotAbove={LIMITS.atf.hotAbove} />
        <TempTile label="Антифриз (ОЖ)" value={v.coolant} hotAbove={LIMITS.coolant.hotAbove} />
        <TempTile label="Впуск (IAT)" value={v.iat} />
      </View>
    </Card>
  );
}

// ───────────── Экран ─────────────

export function EngineScreen({ snapshot, onResetTrip, onResetAll }: Props) {
  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <ScreenHeader title="Двигатель" subtitle="Расход топлива и температуры" />
      <View style={{ marginTop: 8, gap: space.gap }}>
        <FuelCard fuel={snapshot.fuel} onResetTrip={onResetTrip} onResetAll={onResetAll} />
        <TempsCard v={snapshot.values} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.screen, paddingBottom: 24 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },

  label: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  hero: { fontSize: 56, lineHeight: 60, fontWeight: '800', letterSpacing: -2, color: colors.text },
  heroUnit: { fontSize: 14, fontWeight: '600', color: colors.textMuted },
  sub: { fontSize: 13, color: colors.textSecondary },
  now: { fontSize: 30, lineHeight: 32, fontWeight: '800', color: colors.textSecondary },
  smallUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  divider: { height: 1, backgroundColor: colors.track },
  total: { fontSize: 20, lineHeight: 24, fontWeight: '800', color: colors.text },
  lowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  lowText: { fontSize: 13, fontWeight: '700', color: colors.warning },
  tankTrack: { width: '100%', height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  tankFill: { height: '100%', minWidth: 8, borderRadius: 3 },

  buttons: { flexDirection: 'row', gap: 10, marginTop: 2 },
  btn: { flex: 1, height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnOutline: { borderWidth: 1, borderColor: colors.accentSoftBorder, backgroundColor: 'transparent' },
  btnText: { fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.7 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tempTile: {
    flexBasis: '47%',
    flexGrow: 1,
    height: 84,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: colors.cardInner,
    justifyContent: 'space-between',
  },
  tempValue: { fontSize: 30, lineHeight: 32, fontWeight: '800' },
  tempUnit: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  tempTrack: { height: 4, borderRadius: 2, backgroundColor: colors.trackInner, overflow: 'hidden' },
  tempFill: { height: '100%', borderRadius: 2 },
});
