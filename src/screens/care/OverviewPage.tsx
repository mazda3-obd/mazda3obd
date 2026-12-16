/** «Уход» → Обзор (макеты 01*): машина в разрезе, траты за период, страховка, ближайшее ТО, последние записи. */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { images } from '../../assets/images';
import { XrayCar } from '../../components/XrayCar';
import { Screen } from '../../components/ui/Screen';
import {
  CATEGORY,
  Expense,
  expenseDetails,
  expensesOfMonth,
  expenseTitle,
  fuelEconomy,
  InsurancePolicy,
  itemLabel,
  itemStatus,
  mainPolicy,
  MaintenanceItem,
  monthKey,
  periodTotals,
  policyStatus,
  policyTitle,
  remindText,
  sortExpenses,
  STATUS_COLOR,
  todayIso,
  useMaintenanceStore,
} from '../../store/maintenanceStore';
import { colors, num } from '../../theme';
import { CareHeader, CareIcon, CatBadge, fitSize, fmtLongDate, fmtMoney, fmtShortDate, fmtInt, MileageCapsule, MONTHS_NOM, plural, Progress, SectionHead, Segment } from './CareUi';
import { remainText } from './itemText';

export function OverviewPage({
  active,
  onMileage,
  onEditPolicy,
  onRenewPolicy,
  onOpenExpense,
  onGo,
}: {
  active: boolean;
  onMileage: () => void;
  onEditPolicy: () => void;
  onRenewPolicy: () => void;
  onOpenExpense: (e: Expense) => void;
  onGo: (page: 'expenses' | 'service') => void;
}) {
  const expenses = useMaintenanceStore((s) => s.expenses);
  const items = useMaintenanceStore((s) => s.items);
  const policy = mainPolicy(useMaintenanceStore((s) => s.policies));
  const odo = useMaintenanceStore((s) => s.currentOdometerKm);
  const [all, setAll] = useState(false);

  const ym = monthKey(todayIso());
  const totals = useMemo(() => periodTotals(all ? expenses : expensesOfMonth(expenses, ym)), [all, expenses, ym]);
  const total = fmtMoney(totals.total);
  const size = fitSize(total, 96, 6);
  const nearest = useMemo(
    () =>
      items
        .map((it) => ({ it, st: itemStatus(it, odo) }))
        .filter((x) => x.st.status !== 'unknown')
        .sort((a, b) => b.st.used - a.st.used)
        .slice(0, 2),
    [items, odo],
  );
  const recent = useMemo(() => sortExpenses(expenses).slice(0, 3), [expenses]);
  const economy = useMemo(() => fuelEconomy(expenses), [expenses]);

  return (
    // Подсветка за машиной шире экрана — без обрезки страница уезжает вбок.
    <Screen dash style={{ overflow: 'hidden' }}>
      <CareHeader title="Уход" right={<MileageCapsule onPress={onMileage} />} />
      <XrayCar active={active} under={images.carXray} glow={{ color: '#3A3A44', opacity: 0.5 }} a11y="Mazda 3 в разрезе: двигатель, подвеска и узлы" />

      <View style={styles.bigRow} accessible accessibilityRole="header" accessibilityLabel={`${total} гривен ${all ? 'за всё время' : 'за месяц'}`}>
        <Text style={[styles.big, num, { fontSize: size, lineHeight: Math.round(size * 1.04), letterSpacing: -5 * (size / 96) }]} numberOfLines={1}>
          {total}
        </Text>
        <Text style={styles.bigUnit}>₴</Text>
      </View>
      <View style={styles.periodRow}>
        <Text style={styles.periodText}>{all ? 'За всё время' : `За ${MONTHS_NOM[new Date().getMonth()].toLowerCase()}`}</Text>
        <Segment
          options={[
            { key: 'month', label: 'Месяц' },
            { key: 'all', label: 'Всё время' },
          ]}
          value={all ? 'all' : 'month'}
          onChange={(k) => setAll(k === 'all')}
        />
      </View>

      {totals.byCategory.length ? (
        <>
          <View style={styles.catBar} accessible accessibilityRole="image" accessibilityLabel="Расходы по категориям">
            {totals.byCategory.map((c) => (
              <View key={c.category} style={{ flexGrow: c.sum, flexShrink: 1, flexBasis: 0, minWidth: 4, borderRadius: 4, backgroundColor: CATEGORY[c.category].color }} />
            ))}
          </View>
          <View style={styles.legend}>
            {totals.byCategory.map((c) => (
              <View key={c.category} style={styles.legendItem}>
                <View style={[styles.legendDot, { backgroundColor: CATEGORY[c.category].color }]} />
                <Text style={styles.legendName} numberOfLines={1}>
                  {CATEGORY[c.category].legend}
                </Text>
                <Text style={[styles.legendSum, num]}>{fmtMoney(c.sum)}</Text>
              </View>
            ))}
          </View>
        </>
      ) : (
        <>
          <View style={[styles.catBar, { backgroundColor: colors.track, borderRadius: 4 }]} />
          <Text style={styles.emptyLine}>{all ? 'Расходов пока нет' : 'В этом месяце расходов нет'} — нажмите «+», чтобы добавить запись.</Text>
        </>
      )}

      <SectionHead title="СТРАХОВКА" />
      {policy ? (
        <PolicyCard p={policy} onEdit={onEditPolicy} onRenew={onRenewPolicy} />
      ) : (
        <Pressable onPress={onEditPolicy} accessibilityRole="button" accessibilityLabel="Указать срок автоцивилки" style={styles.card}>
          <View style={styles.policyHead}>
            <View style={[styles.shield, { backgroundColor: 'rgba(201,201,207,0.12)' }]}>
              <CareIcon name="insurance" size={20} color={colors.textSecondary} />
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text style={styles.policyTitle} numberOfLines={1}>
                Автоцивилка
              </Text>
              <Text style={styles.rowSub} numberOfLines={2}>
                Укажите срок полиса — напомню о продлении
              </Text>
            </View>
            <View style={styles.renew}>
              <Text style={styles.renewText}>Указать</Text>
            </View>
          </View>
        </Pressable>
      )}

      <SectionHead title="БЛИЖАЙШЕЕ ТО" link="Все" onLink={() => onGo('service')} />
      <View style={styles.listCard}>
        {nearest.length ? (
          nearest.map(({ it, st }, i) => <NearRow key={it.id} it={it} st={st} last={i === nearest.length - 1} onPress={() => onGo('service')} />)
        ) : (
          <Text style={[styles.emptyLine, { marginVertical: 14, marginHorizontal: 0 }]}>
            {odo === null ? 'Укажите пробег и последние замены во вкладке «ТО».' : 'Укажите последние замены во вкладке «ТО».'}
          </Text>
        )}
      </View>

      <SectionHead title="ПОСЛЕДНИЕ" link="Все расходы" onLink={() => onGo('expenses')} />
      <View style={styles.listCard}>
        {recent.length ? (
          recent.map((e, i) => (
            <Pressable key={e.id} onPress={() => onOpenExpense(e)} accessibilityRole="button" style={[styles.row, i < recent.length - 1 && styles.rowLine]}>
              <CatBadge category={e.category} />
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text style={styles.rowTitle} numberOfLines={1}>
                  {e.category === 'fuel' && e.liters ? `Заправка · ${e.liters.toFixed(1)} л` : expenseTitle(e, items)}
                </Text>
                <Text style={styles.rowSub} numberOfLines={1}>
                  {[fmtShortDate(e.date), e.odometerKm !== undefined ? `${fmtInt(e.odometerKm)} км` : expenseDetails(e, economy)].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={[styles.rowAmount, num, !e.amount && e.category !== 'fuel' && { color: colors.textDim }]}>{!e.amount && e.category !== 'fuel' ? '—' : `${fmtMoney(e.amount)} ₴`}</Text>
            </Pressable>
          ))
        ) : (
          <Text style={[styles.emptyLine, { marginVertical: 14, marginHorizontal: 0 }]}>Записей пока нет.</Text>
        )}
      </View>
    </Screen>
  );
}

/** Карточка полиса всегда на месте: нажатие — правка, «Продлить» — срок на следующий год. */
function PolicyCard({ p, onEdit, onRenew }: { p: InsurancePolicy; onEdit: () => void; onRenew: () => void }) {
  const st = policyStatus(p);
  const color = STATUS_COLOR[st.status === 'unknown' ? 'ok' : st.status].bar;
  const expired = st.daysLeft < 0;
  const days = Math.max(0, st.daysLeft);
  return (
    <Pressable
      onPress={onEdit}
      style={styles.card}
      accessibilityRole="button"
      accessibilityLabel={`${policyTitle(p.type)} действует до ${fmtLongDate(p.endDate)}, ${expired ? 'истёк' : `осталось ${days} ${plural(days, ['день', 'дня', 'дней'])}`}`}
    >
      <View style={styles.policyHead}>
        <View style={[styles.shield, { backgroundColor: color + '1F' }]}>
          <CareIcon name="shieldCheck" size={20} color={color} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={styles.policyTitle} numberOfLines={1}>
            {policyTitle(p.type)}
          </Text>
          <Text style={[styles.rowSub, num]} numberOfLines={1}>
            {[`до ${fmtLongDate(p.endDate)}`, p.price !== undefined ? `${fmtMoney(p.price)} ₴` : p.insurer].filter(Boolean).join(' · ')}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.days, num, { color }]}>{expired ? '0' : days}</Text>
          <Text style={styles.daysLabel}>{expired ? 'истёк' : plural(days, ['день', 'дня', 'дней'])}</Text>
        </View>
      </View>
      <Progress used={st.elapsed} color={color} />
      <View style={styles.policyFoot}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
          <CareIcon name="bell" size={14} color={colors.textMuted} />
          <Text style={styles.remind} numberOfLines={1}>
            {remindText(p.remindDays)}
          </Text>
        </View>
        <Pressable onPress={onRenew} accessibilityRole="button" accessibilityLabel={`Продлить ${policyTitle(p.type)}`} style={styles.renew}>
          <Text style={styles.renewText}>Продлить</Text>
        </Pressable>
      </View>
    </Pressable>
  );
}

function NearRow({ it, st, last, onPress }: { it: MaintenanceItem; st: ReturnType<typeof itemStatus>; last: boolean; onPress: () => void }) {
  const c = STATUS_COLOR[st.status];
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={[styles.row, !last && styles.rowLine]}>
      <CatBadge category="service" />
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {itemLabel(it)}
          </Text>
          <Text style={[styles.near, num, { color: c.text, fontWeight: st.status === 'ok' ? '600' : '700' }]}>{remainText(st)}</Text>
        </View>
        <Progress used={st.used} color={c.bar} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bigRow: { marginHorizontal: 8, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  big: { fontWeight: '200', color: colors.text, marginLeft: -4 },
  bigUnit: { fontSize: 28, fontWeight: '300', color: colors.textMuted },
  periodRow: { marginTop: 2, marginHorizontal: 8, minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  periodText: { fontSize: 18, lineHeight: 24, color: colors.text, flexShrink: 1 },
  catBar: { marginTop: 6, marginHorizontal: 8, flexDirection: 'row', gap: 3, height: 8 },
  legend: { marginTop: 6, marginHorizontal: 8, flexDirection: 'row', flexWrap: 'wrap', rowGap: 10, columnGap: 16 },
  legendItem: { width: '46%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendName: { flex: 1, minWidth: 0, fontSize: 13, color: colors.textSecondary },
  legendSum: { fontSize: 13, fontWeight: '700', color: colors.text },
  emptyLine: { marginHorizontal: 8, fontSize: 13, lineHeight: 18, color: colors.textMuted },
  card: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  policyHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  shield: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  policyTitle: { fontSize: 16, fontWeight: '700', color: colors.text },
  days: { fontSize: 26, lineHeight: 28, fontWeight: '300' },
  daysLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  policyFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  remind: { fontSize: 12, color: colors.textSecondary, flexShrink: 1 },
  renew: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.cardInner, justifyContent: 'center' },
  renewText: { fontSize: 13, fontWeight: '700', color: colors.text },
  listCard: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 6, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text, flexShrink: 1 },
  rowSub: { fontSize: 12, color: colors.textMuted },
  rowAmount: { fontSize: 16, fontWeight: '700', color: colors.text },
  near: { fontSize: 13 },
});
