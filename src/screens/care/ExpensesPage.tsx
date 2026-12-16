/** «Уход» → Расходы (макеты 02*): месяц ‹ ›, итог, ₴/км, чипы категорий, список по дням, свайп — удалить, CSV. */
import React, { useMemo, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
import { confirmAction } from '../../utils/confirm';
import { deleteReceiptPhoto } from '../../utils/receiptPhotos';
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

  const remove = (e: Expense) =>
    confirmAction('Удалить запись?', `${expenseTitle(e, items)} · ${fmtMoney(e.amount)} ₴ от ${e.date.split('-').reverse().join('.')}`, 'Удалить', () => {
      void deleteReceiptPhoto(e.receiptPhotoUri);
      useMaintenanceStore.getState().removeExpense(e.id);
    });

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
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chipsScroll} contentContainerStyle={styles.chips}>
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
        </ScrollView>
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
                  <SwipeRow key={e.id} onDelete={() => remove(e)} last={i === list.length - 1}>
                    <Pressable onPress={() => onOpenExpense(e)} accessibilityRole="button" accessibilityHint="Смахните влево, чтобы удалить" style={styles.row}>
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
                        <Text style={[styles.amount, num, e.migrated && !e.amount && { color: colors.textDim }]}>{e.migrated && !e.amount ? '—' : `${fmtMoney(e.amount)} ₴`}</Text>
                        {e.odometerKm !== undefined ? <Text style={[styles.km, num]}>{fmtInt(e.odometerKm)} км</Text> : null}
                      </View>
                    </Pressable>
                  </SwipeRow>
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
function SwipeRow({ children, onDelete, last }: { children: React.ReactNode; onDelete: () => void; last: boolean }) {
  const x = useRef(new Animated.Value(0)).current;
  const open = useRef(false);
  const back = () => {
    open.current = false;
    Animated.spring(x, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
  };
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
        onPanResponderMove: (_, g) => x.setValue(Math.min(0, Math.max(-140, g.dx + (open.current ? -88 : 0)))),
        onPanResponderRelease: (_, g) => {
          const dx = g.dx + (open.current ? -88 : 0);
          if (dx < -120) {
            back();
            onDelete();
          } else if (dx < -44) {
            open.current = true;
            Animated.spring(x, { toValue: -88, useNativeDriver: false, bounciness: 0 }).start();
          } else back();
        },
        onPanResponderTerminate: back,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onDelete],
  );
  return (
    <View style={[styles.swipe, !last && styles.rowLine]}>
      <Animated.View style={[styles.deleteZone, { opacity: x.interpolate({ inputRange: [-24, -4], outputRange: [1, 0], extrapolate: 'clamp' }) }]}>
      <Pressable
        onPress={() => {
          back();
          onDelete();
        }}
        accessibilityRole="button"
        accessibilityLabel="Удалить запись"
        style={styles.deleteBtn}
      >
        <CareIcon name="trash" size={18} color="#fff" />
        <Text style={styles.deleteText}>Удалить</Text>
      </Pressable>
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }], backgroundColor: colors.card }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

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
  chipsScroll: { marginTop: 6, marginHorizontal: -16, flexGrow: 0 },
  chips: { paddingHorizontal: 16, gap: 8 },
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
  swipe: { position: 'relative', marginHorizontal: 0 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  rowSub: { fontSize: 12, color: colors.textMuted },
  amount: { fontSize: 16, fontWeight: '700', color: colors.text },
  km: { fontSize: 11, color: colors.textDim },
  deleteZone: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    width: 88,
    backgroundColor: colors.accentText,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  deleteBtn: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', gap: 2 },
  deleteText: { fontSize: 11, fontWeight: '700', color: '#fff' },
  empty: { marginTop: 8, marginHorizontal: 8, fontSize: 14, lineHeight: 20, color: colors.textMuted, textAlign: 'center' },
});
