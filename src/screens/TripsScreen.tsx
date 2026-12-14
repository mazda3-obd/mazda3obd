import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { LIMITS } from '../config/mazdaPids';
import { TripBanner } from '../components/TripBanner';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { startOfMonth, summarize, TripRecord, TripSummary, useTripStore } from '../store/tripStore';
import { colors, num, sectionTitle, space } from '../theme';
import { confirmAction } from '../utils/confirm';
import { fmtDuration, fmtNum, fmtTripDate, fmtUah, monthName } from '../utils/format';
import { shareTextFile } from '../utils/shareFile';
import { tripsToCsv } from '../utils/tripCsv';

// ───────────── Цена топлива ─────────────

function FuelPriceInput() {
  const price = useTripStore((s) => s.fuelPriceUah);
  const setPrice = useTripStore((s) => s.setFuelPrice);
  const [text, setText] = useState(price.toFixed(2));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(price.toFixed(2));
  }, [price, focused]);

  const commit = () => {
    setFocused(false);
    const v = parseFloat(text.replace(',', '.').replace(/[^\d.]/g, ''));
    if (Number.isFinite(v) && v > 0) setPrice(v);
    else setText(price.toFixed(2));
  };

  return (
    <View style={[styles.priceBox, focused && { borderColor: colors.accentText }]}>
      <TextInput
        value={text}
        onChangeText={setText}
        onFocus={() => setFocused(true)}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="decimal-pad"
        returnKeyType="done"
        selectTextOnFocus
        maxLength={6}
        style={[styles.priceInput, num]}
        accessibilityLabel="Цена бензина, гривен за литр"
      />
      <Text style={styles.priceUnit}>грн/л</Text>
    </View>
  );
}

// ───────────── Сводка ─────────────

function SummaryCol({ title, s }: { title: string; s: TripSummary }) {
  return (
    <View
      style={styles.sumCol}
      accessible
      accessibilityLabel={`${title}: ${s.count} поездок, ${fmtNum(s.distanceKm, 0)} километров, ${fmtNum(s.fuelLiters, 1)} литров, ${fmtNum(s.costUah, 0)} гривен, средний ${fmtNum(s.avgL100, 1)} литра на 100`}
    >
      <Text style={styles.sumTitle}>{title}</Text>
      <Text style={[styles.sumMoney, num]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {fmtUah(s.costUah, s.costUah >= 1000 ? 0 : 2)}
      </Text>
      <View style={styles.sumRows}>
        <SumRow k="Пробег" v={`${fmtNum(s.distanceKm, s.distanceKm >= 100 ? 0 : 1)} км`} />
        <SumRow k="Топливо" v={`${fmtNum(s.fuelLiters, 1)} л`} />
        <SumRow k="Средний" v={`${fmtNum(s.avgL100, 1)} л/100`} />
        <SumRow k="Поездок" v={String(s.count)} />
      </View>
    </View>
  );
}

const SumRow = ({ k, v }: { k: string; v: string }) => (
  <View style={styles.sumRow}>
    <Text style={styles.sumKey}>{k}</Text>
    <Text style={[styles.sumVal, num]}>{v}</Text>
  </View>
);

// ───────────── Карточка поездки ─────────────

function Stat({ value, unit, label, warn }: { value: string; unit?: string; label: string; warn?: boolean }) {
  return (
    <View style={styles.stat}>
      <View style={styles.baseline}>
        <Text style={[styles.statValue, num, warn && { color: colors.warning }]} numberOfLines={1}>{value}</Text>
        {unit ? <Text style={styles.statUnit}>{unit}</Text> : null}
      </View>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function TripCard({ t }: { t: TripRecord }) {
  const hotAtf = (t.maxTransmissionTempC ?? 0) > LIMITS.atf.hotAbove;
  return (
    <Card radius={22} style={styles.tripCard}>
      <View style={styles.tripHead}>
        <Text style={[styles.tripDate, num]}>{fmtTripDate(t.startTime, t.endTime)}</Text>
        <Text style={[styles.tripCost, num]}>{fmtUah(t.costUah)}</Text>
      </View>
      <Text style={[styles.tripSub, num]}>
        {fmtNum(t.distanceKm, 1)} км · {fmtDuration(t.durationSec)} · {fmtNum(t.fuelUsedLiters, 2)} л
      </Text>
      <View style={styles.stats}>
        <Stat value={fmtNum(t.avgConsumptionL100km, 1)} unit="л/100" label="Средний" />
        <Stat value={fmtNum(t.maxSpeedKmh, 0)} unit="км/ч" label="Макс. скорость" />
        <Stat value={fmtNum(t.maxTransmissionTempC, 0)} unit="°C" label="Макс. АКПП" warn={hotAtf} />
        <Stat value={fmtNum(t.maxAwdRearPercent, 0)} unit="%" label="Макс. AWD" />
      </View>
    </Card>
  );
}

// ───────────── Экран ─────────────

export function TripsScreen() {
  const history = useTripStore((s) => s.history);
  const clearHistory = useTripStore((s) => s.clearHistory);
  const [exportError, setExportError] = useState<string>();

  const month = useMemo(() => summarize(history, startOfMonth()), [history]);
  const total = useMemo(() => summarize(history), [history]);

  const exportCsv = async () => {
    setExportError(undefined);
    try {
      const d = new Date();
      await shareTextFile(`mazda3-trips-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.csv`, tripsToCsv(history));
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e));
    }
  };

  const confirmClear = () =>
    confirmAction('Очистить историю?', `Будут удалены все ${history.length} поездок. Отменить это нельзя — сначала можно сделать экспорт CSV.`, 'Очистить', clearHistory);

  const header = (
    <View style={{ gap: space.gap, paddingBottom: space.gap }}>
      <ScreenHeader title="Поездки" subtitle="Журнал и стоимость топлива" right={<FuelPriceInput />} />
      <TripBanner />
      <Card style={styles.summary}>
        <SummaryCol title={monthName()} s={month} />
        <View style={styles.sumDivider} />
        <SummaryCol title="За всё время" s={total} />
      </Card>
      <View style={styles.listHead}>
        <Text style={sectionTitle} accessibilityRole="header">История</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Button label="Экспорт CSV" small onPress={() => void exportCsv()} disabled={history.length === 0} />
          <Button label="Очистить" small variant="danger" onPress={confirmClear} disabled={history.length === 0} a11y="Очистить историю" />
        </View>
      </View>
      {exportError ? <Text style={styles.error}>{exportError}</Text> : null}
    </View>
  );

  return (
    <FlatList
      data={history}
      keyExtractor={(t) => t.id}
      renderItem={({ item }) => <TripCard t={item} />}
      ItemSeparatorComponent={() => <View style={{ height: space.gap }} />}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <Text style={styles.empty}>
          Поездок пока нет. Запись начинается сама, когда двигатель работает дольше 3 секунд, и сохраняется через 10 секунд после остановки
          двигателя. Поездки короче 0.1 км (прогрев на месте) в журнал не попадают.
        </Text>
      }
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      initialNumToRender={8}
    />
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.screen, paddingBottom: 24 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 3 },

  priceBox: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.card,
  },
  priceInput: { width: 58, fontSize: 17, fontWeight: '800', color: colors.text, textAlign: 'right', padding: 0 },
  priceUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },

  summary: { flexDirection: 'row', gap: 14 },
  sumDivider: { width: 1, backgroundColor: colors.border },
  sumCol: { flex: 1, minWidth: 0, gap: 6 },
  sumTitle: { ...sectionTitle },
  sumMoney: { fontSize: 26, lineHeight: 30, fontWeight: '800', color: colors.text, letterSpacing: -0.4 },
  sumRows: { gap: 3 },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  sumKey: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  sumVal: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },

  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  error: { fontSize: 12, color: colors.accentText },
  empty: { fontSize: 13, lineHeight: 19, color: colors.textMuted, paddingVertical: 8 },

  tripCard: { paddingVertical: 14, paddingHorizontal: 16, gap: 6 },
  tripHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  tripDate: { fontSize: 15, fontWeight: '700', color: colors.text, flexShrink: 1 },
  tripCost: { fontSize: 17, fontWeight: '800', color: colors.text },
  tripSub: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  stats: { flexDirection: 'row', gap: 6, marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  stat: { flex: 1, minWidth: 0, gap: 2 },
  statValue: { fontSize: 16, fontWeight: '800', color: colors.text },
  statUnit: { fontSize: 10, fontWeight: '600', color: colors.textMuted },
  statLabel: { fontSize: 10, fontWeight: '600', color: colors.textMuted },
});
