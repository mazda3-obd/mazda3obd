import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { activeCostUah, avgL100, TRIP_RULES, useTripStore } from '../store/tripStore';
import { colors, num, sectionTitle } from '../theme';
import { fmtDuration, fmtNum, fmtUah } from '../utils/format';
import { Button } from './ui/Button';
import { Card } from './ui/Card';

function Metric({ value, unit, label }: { value: string; unit?: string; label: string }) {
  return (
    <View style={styles.metric} accessible accessibilityLabel={`${label}: ${value} ${unit ?? ''}`}>
      <View style={styles.baseline}>
        <Text style={[styles.value, num]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{value}</Text>
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

/** Плашка текущей поездки на «Приборке»: км, литры, ₴, средний расход. */
export function TripBanner() {
  const active = useTripStore((s) => s.active);
  const price = useTripStore((s) => s.fuelPriceUah);
  const finishTrip = useTripStore((s) => s.finishTrip);
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState<string>();

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(undefined), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  const finish = () => {
    const r = finishTrip();
    setNotice(r ? `Поездка сохранена: ${fmtNum(r.distanceKm, 1)} км, ${fmtUah(r.costUah)}` : `Короче ${TRIP_RULES.minDistanceKm} км — не сохранена`);
  };

  if (!active) {
    return (
      <Card radius={22} style={styles.idle}>
        <View style={[styles.dot, { backgroundColor: colors.offline }]} />
        <Text style={styles.idleText} numberOfLines={2}>
          {notice ?? 'Поездка начнётся автоматически после запуска двигателя'}
        </Text>
      </Card>
    );
  }

  const avg = avgL100(active.fuelUsedLiters, active.distanceKm);
  return (
    <Card radius={22} style={styles.card}>
      <View style={styles.head}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <View style={[styles.dot, { backgroundColor: colors.accentText }]} />
          <Text style={sectionTitle} accessibilityRole="header">Поездка</Text>
          <Text style={[styles.time, num]}>{fmtDuration((now - active.startTime) / 1000)}</Text>
        </View>
        <Button label="Завершить" small onPress={finish} a11y="Завершить поездку и сохранить в журнал" />
      </View>
      <View style={styles.metrics}>
        <Metric value={fmtNum(active.distanceKm, 1)} unit="км" label="Пробег" />
        <Metric value={fmtNum(active.fuelUsedLiters, 2)} unit="л" label="Топливо" />
        <Metric value={fmtUah(activeCostUah(active, price))} label="Стоимость" />
        <Metric value={fmtNum(avg, 1)} unit="л/100" label="Средний" />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { paddingVertical: 12, paddingHorizontal: 16, gap: 10 },
  idle: { paddingVertical: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 10 },
  idleText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.textMuted },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  time: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  metrics: { flexDirection: 'row', gap: 6 },
  metric: { flex: 1, minWidth: 0, gap: 2 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },
  value: { fontSize: 18, lineHeight: 22, fontWeight: '800', color: colors.text, flexShrink: 1 },
  unit: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  label: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
});
