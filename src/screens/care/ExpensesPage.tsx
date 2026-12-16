/** «Уход» → Расходы (макеты 02*): месяц ‹ ›, итог, ₴/км, чипы категорий, список по дням, свайп — удалить, CSV. */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Screen } from '../../components/ui/Screen';
import {
  Category,
  CATEGORY,
  costPerKm,
  Expense,
  expenseDetails,
  expensesOfMonth,
  expensesToCsv,
  expenseTitle,
  fuelEconomy,
  monthKey,
  parseIsoDate,
  sortExpenses,
  todayIso,
  useMaintenanceStore,
} from '../../store/maintenanceStore';
import { colors, num } from '../../theme';
import { shareTextFile } from '../../utils/shareFile';
import { CareHeader, CareIcon, CatBadge, fitSize, fmtInt, fmtMoney, HeaderButton, MONTHS_GEN, MONTHS_NOM, plural } from './CareUi';

const shiftMonth = (ym: string, d: number) => {
  const [y, m] = ym.split('-').map(Number);
  const t = new Date(y, m - 1 + d, 1);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}`;
};

export function ExpensesPage({ onOpenExpense }: { onOpenExpense: (e: Expense) => void }) {
  const expenses = useMaintenanceStore((s) => s.expenses);
  const items = useMaintenanceStore((s) => s.items);
  const thisMonth = monthKey(todayIso());
  const [ym, setYm] = useState(thisMonth);
  const [filter, setFilter] = useState<Category | 'all'>('all');
  const [msg, setMsg] = useState<string>();

  const month = useMemo(() => sortExpenses(expensesOfMonth(expenses, ym)), [expenses, ym]);
  const economy = useMemo(() => fuelEconomy(expenses), [expenses]);
  const earliest = useMemo(() => expenses.reduce((m, e) => (monthKey(e.date) < m ? monthKey(e.date) : m), thisMonth), [expenses, thisMonth]);
  const cats = useMemo(() => [...new Set(month.map((e) => e.category))].sort((a, b) => Object.keys(CATEGORY).indexOf(a) - Object.keys(CATEGORY).indexOf(b)), [month]);
  const shown = filter === 'all' ? month : month.filter((e) => e.category === filter);
  const total = shown.reduce((s, e) => s + e.amount, 0);
  const perKm = costPerKm(shown);
  const totalText = fmtMoney(total);
  const size = fitSize(totalText, 64, 8);

  const days = useMemo(() => {
    const map = new Map<string, Expense[]>();
    for (const e of shown) map.set(e.date, [...(map.get(e.date) ?? []), e]);
    return [...map.entries()];
  }, [shown]);

  const [y, m] = ym.split('-').map(Number);
  const canPrev = ym > earliest;
  const canNext = ym < thisMonth;

  const exportCsv = async () => {
    setMsg(undefined);
    if (!month.length) return setMsg('В этом месяце нет записей для CSV.');
    try {
      await shareTextFile(`mazda3-expenses-${ym}.csv`, expensesToCsv(month, items));
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <Screen dash>
      <CareHeader title="Расходы" right={<HeaderButton label="CSV" a11y="Экспорт месяца в CSV" onPress={() => void exportCsv()} />} />
      {msg ? <Text style={styles.msg}>{msg}</Text> : null}

      <View style={styles.monthRow}>
        <Pressable
          onPress={() => {
            setYm(shiftMonth(ym, -1));
            setFilter('all');
          }}
          disabled={!canPrev}
          accessibilityRole="button"
          accessibilityLabel="Предыдущий месяц"
          style={styles.arrow}
        >
          <CareIcon name="left" size={18} color={canPrev ? colors.textSecondary : colors.textDim} strokeWidth={2.4} />
        </Pressable>
        <View style={{ alignItems: 'center', gap: 2 }}>
          <Text style={styles.monthTitle}>
            {MONTHS_NOM[m - 1]} {y}
          </Text>
          <Text style={[styles.count, num]}>
            {month.length} {plural(month.length, ['запись', 'записи', 'записей'])}
          </Text>
        </View>
        <Pressable
          onPress={() => {
            setYm(shiftMonth(ym, 1));
            setFilter('all');
          }}
          disabled={!canNext}
          accessibilityRole="button"
          accessibilityLabel="Следующий месяц"
          style={styles.arrow}
        >
          <CareIcon name="right" size={18} color={canNext ? colors.textSecondary : colors.textDim} strokeWidth={2.4} />
        </Pressable>
      </View>

      <View style={styles.totalRow}>
        <Text style={[styles.total, num, { fontSize: size, lineHeight: Math.round(size * 1.06), letterSpacing: -3 * (size / 64) }]} numberOfLines={1}>
          {totalText}
        </Text>
        <Text style={styles.totalUnit}>₴</Text>
      </View>
      {perKm ? (
        <Text style={[styles.perKm, num]}>
          ≈ {perKm.perKm.toFixed(2)} ₴ за км · {fmtInt(perKm.km)} км пройдено
        </Text>
      ) : null}

      {cats.length ? (
        <View style={styles.chips}>
          <Pressable onPress={() => setFilter('all')} accessibilityRole="button" accessibilityState={{ selected: filter === 'all' }} style={[styles.chip, filter === 'all' && styles.chipOn]}>
            <Text style={[styles.chipText, filter === 'all' && styles.chipTextOn]}>Все</Text>
          </Pressable>
          {cats.map((c) => {
            const on = filter === c;
            return (
              <Pressable key={c} onPress={() => setFilter(on ? 'all' : c)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.chip, on && styles.chipOn]}>
                {on ? null : <CareIcon name={c} size={14} color={CATEGORY[c].color} />}
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{CATEGORY[c].chip}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {days.length ? (
        days.map(([date, list]) => {
          const d = parseIsoDate(date)!;
          return (
            <View key={date} style={{ gap: 12 }}>
              <Text style={styles.dayTitle}>
                {d.getDate()} {MONTHS_GEN[d.getMonth()].toUpperCase()}
              </Text>
              <View style={styles.dayCard}>
                {list.map((e, i) => (
                  <View key={e.id} style={i < list.length - 1 && styles.rowLine}>
                    <Pressable onPress={() => onOpenExpense(e)} accessibilityRole="button" accessibilityHint="Открыть запись: правка и удаление" style={styles.row}>
                      <CatBadge category={e.category} />
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {expenseTitle(e, items)}
                        </Text>
                        {expenseDetails(e, economy) ? (
                          <Text style={styles.rowSub} numberOfLines={1}>
                            {expenseDetails(e, economy)}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 2 }}>
                        <Text style={[styles.amount, num, !e.amount && e.category !== 'fuel' && { color: colors.textDim }]}>{!e.amount && e.category !== 'fuel' ? '—' : `${fmtMoney(e.amount)} ₴`}</Text>
                        {e.odometerKm !== undefined ? <Text style={[styles.km, num]}>{fmtInt(e.odometerKm)} км</Text> : null}
                      </View>
                    </Pressable>
                  </View>
                ))}
              </View>
            </View>
          );
        })
      ) : (
        <Text style={styles.empty}>{ym === thisMonth ? 'В этом месяце записей нет. Нажмите «+», чтобы добавить заправку, ТО или другой расход.' : 'В этом месяце записей нет.'}</Text>
      )}
    </Screen>
  );
}

/** Строка со свайпом влево: открывается красная «Удалить», дотянули дальше — сразу подтверждение. */
const styles = StyleSheet.create({
  msg: { marginHorizontal: 8, fontSize: 12, fontWeight: '600', color: colors.accentText },
  monthRow: { marginTop: 4, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrow: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
  count: { fontSize: 12, color: colors.textMuted },
  totalRow: { marginTop: 8, marginHorizontal: 8, flexDirection: 'row', alignItems: 'baseline', justifyContent: 'center', gap: 8 },
  total: { fontWeight: '200', color: colors.text },
  totalUnit: { fontSize: 22, fontWeight: '300', color: colors.textMuted },
  perKm: { textAlign: 'center', fontSize: 13, color: colors.textMuted },
  // Категории переносятся на новую строку: горизонтальный свайп занят листанием страниц.
  chips: { marginTop: 6, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.card,
  },
  chipOn: { backgroundColor: colors.text, borderColor: colors.text, paddingHorizontal: 14 },
  chipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  chipTextOn: { color: colors.bg, fontWeight: '800' },
  dayTitle: { marginTop: 6, marginHorizontal: 8, fontSize: 12, fontWeight: '700', letterSpacing: 1, color: colors.textMuted },
  dayCard: { borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 2, overflow: 'hidden' },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  rowSub: { fontSize: 12, color: colors.textMuted },
  amount: { fontSize: 16, fontWeight: '700', color: colors.text },
  km: { fontSize: 11, color: colors.textDim },
  empty: { marginTop: 8, marginHorizontal: 8, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },
});
