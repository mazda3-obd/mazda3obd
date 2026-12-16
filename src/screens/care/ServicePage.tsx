/** «Уход» → ТО (макеты 05*): ближайшая замена, плитки, карточки расходников, резервная копия. */
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '../../components/ui/Button';
import { Screen, Tile, Tiles } from '../../components/ui/Screen';
import {
  itemStatus,
  ItemStatus,
  MaintenanceItem,
  productsInline,
  STATUS_COLOR,
  todayIso,
  useMaintenanceStore,
} from '../../store/maintenanceStore';
import { useTripStore } from '../../store/tripStore';
import { colors, num } from '../../theme';
import { applyBackup, backupFilename, buildBackup, describeBackup, parseBackup, pickTextFile } from '../../utils/backup';
import { confirmAction } from '../../utils/confirm';
import { shareTextFile } from '../../utils/shareFile';
import { CareHeader, CareIcon, fitSize, fmtInt, fmtMoney, fmtShortDate, MileageCapsule, Progress, SectionHead } from './CareUi';
import { dailyKm, etaText, remainText, untilText } from './itemText';

export function ServicePage({
  onMileage,
  onEditItem,
  onAddItem,
  onReplaced,
}: {
  onMileage: () => void;
  onEditItem: (it: MaintenanceItem) => void;
  onAddItem: () => void;
  onReplaced: (it: MaintenanceItem) => void;
}) {
  const items = useMaintenanceStore((s) => s.items);
  const odo = useMaintenanceStore((s) => s.currentOdometerKm);
  const expenses = useMaintenanceStore((s) => s.expenses);
  const trips = useTripStore((s) => s.history);

  const list = useMemo(() => items.map((it) => ({ it, st: itemStatus(it, odo) })), [items, odo]);
  const nearest = useMemo(() => [...list].filter((x) => x.st.status !== 'unknown').sort((a, b) => b.st.used - a.st.used)[0], [list]);
  const soon = list.filter((x) => x.st.status === 'soon').length;
  const overdue = list.filter((x) => x.st.status === 'overdue').length;
  const year = todayIso().slice(0, 4);
  const yearSum = expenses.filter((e) => (e.category === 'service' || e.category === 'repair') && e.date.startsWith(year)).reduce((s, e) => s + e.amount, 0);
  const perDay = useMemo(() => dailyKm(expenses, trips), [expenses, trips]);

  return (
    <Screen dash>
      <CareHeader title="Обслуживание" right={<MileageCapsule onPress={onMileage} />} />
      {nearest ? <Hero it={nearest.it} st={nearest.st} perDay={perDay} /> : <EmptyHero noOdo={odo === null} onMileage={onMileage} />}

      <Tiles style={{ marginHorizontal: 8, marginTop: 4 }}>
        <Tile label="На ТО за год" value={fmtMoney(yearSum)} unit="₴" />
        <Tile label="Скоро" value={String(soon)} color={soon ? colors.warningText : undefined} />
        <Tile label="Просрочено" value={String(overdue)} color={overdue ? colors.accentText : undefined} />
      </Tiles>

      <View style={styles.listHead}>
        <Text style={styles.listTitle} accessibilityRole="header">
          РАСХОДНИКИ
        </Text>
        <Pressable onPress={onAddItem} accessibilityRole="button" accessibilityLabel="Добавить расходник" style={styles.addBtn}>
          <Text style={styles.addText}>+ Добавить</Text>
        </Pressable>
      </View>
      {items.length === 0 ? (
        <View style={styles.card}>
          <Text style={styles.plaque}>Карточек нет. Добавьте расходник или верните стандартный список для Mazda 3 2.5 AWD.</Text>
          <Button label="Стандартный список" onPress={() => useMaintenanceStore.getState().restoreDefaults()} small style={{ alignSelf: 'flex-start', borderRadius: 18 }} />
        </View>
      ) : (
        list.map(({ it, st }) => <ItemCard key={it.id} it={it} st={st} onEdit={() => onEditItem(it)} onReplaced={() => onReplaced(it)} />)
      )}

      <SectionHead title="РЕЗЕРВНАЯ КОПИЯ" style={{ marginTop: 12 }} />
      <BackupCard />
    </Screen>
  );
}

function Hero({ it, st, perDay }: { it: MaintenanceItem; st: ItemStatus; perDay: number | null }) {
  const c = STATUS_COLOR[st.status];
  const overdue = st.status === 'overdue';
  const byKm = st.by === 'km';
  const value = byKm ? fmtInt(Math.abs(st.remainingKm as number)) : String(Math.abs(st.remainingDays as number));
  const unit = byKm ? 'км' : 'дн';
  const size = fitSize(value, 112, 5);
  const eta = overdue ? '' : byKm ? (perDay ? etaText((st.remainingKm as number) / perDay) : '') : st.dueDate ? `до ${fmtShortDate(st.dueDate)}` : '';
  return (
    <>
      <View style={styles.heroRow} accessible accessibilityRole="header" accessibilityLabel={`${untilText(it, overdue)}: ${remainText(st)}`}>
        <Text style={[styles.hero, num, { color: st.status === 'ok' ? c.bar : c.text, fontSize: size, lineHeight: Math.round(size * 0.96), letterSpacing: -6 * (size / 112) }]} numberOfLines={1}>
          {value}
        </Text>
        <Text style={styles.heroUnit}>{unit}</Text>
      </View>
      <View style={styles.subRow}>
        <Text style={[styles.subText, overdue && { color: colors.accentText }]} numberOfLines={2}>
          {untilText(it, overdue)}
        </Text>
        {eta ? <Text style={[styles.subText, num, { color: colors.textDim, fontSize: 16 }]}>{eta}</Text> : null}
      </View>
      <Progress used={st.used} color={c.bar} height={6} style={{ marginTop: 10, marginHorizontal: 8 }} />
    </>
  );
}

function EmptyHero({ noOdo, onMileage }: { noOdo: boolean; onMileage: () => void }) {
  return (
    <View style={[styles.card, { marginTop: 8 }]}>
      <Text style={styles.plaque}>
        {noOdo
          ? 'Подключите адаптер, чтобы пробег пришёл из OBD, или укажите его вручную. Потом отметьте последние замены — и здесь появится ближайшее ТО.'
          : 'Укажите последнюю замену хотя бы одного расходника (карандаш в карточке) — и здесь появится ближайшее ТО.'}
      </Text>
      {noOdo ? <Button label="Указать пробег" onPress={onMileage} small style={{ alignSelf: 'flex-start', borderRadius: 18 }} /> : null}
    </View>
  );
}

function ItemCard({ it, st, onEdit, onReplaced }: { it: MaintenanceItem; st: ItemStatus; onEdit: () => void; onReplaced: () => void }) {
  const c = STATUS_COLOR[st.status];
  const interval = [it.intervalKm ? `${fmtInt(it.intervalKm)} км` : '', it.intervalMonths ? `${it.intervalMonths} мес` : ''].filter(Boolean).join(' / ');
  const uses = productsInline(it.products);
  const last = [
    it.lastDoneKm !== undefined ? `${fmtInt(it.lastDoneKm)} км` : '',
    it.lastDoneDate ? fmtShortDate(it.lastDoneDate) : '',
  ].filter(Boolean);
  return (
    <View style={styles.itemCard}>
      <View style={styles.itemHead}>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={styles.itemName} accessibilityRole="header">
            {it.name}
          </Text>
          {interval ? <Text style={[styles.itemSub, num]}>каждые {interval}</Text> : null}
        </View>
        <Text style={[styles.remain, num, { color: c.text, fontWeight: '700' }]}>{st.status === 'unknown' ? 'укажите замену' : remainText(st)}</Text>
      </View>
      <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`Что использую: ${uses || 'не указано'}. Изменить`} style={styles.uses}>
        <CareIcon name="box" size={16} color={colors.textMuted} />
        <Text style={[styles.usesText, !uses && { color: colors.textMuted }]} numberOfLines={1}>
          {uses || it.productsHint || 'Укажите, что используете'}
        </Text>
        <CareIcon name="pencil" size={14} color={colors.textDim} />
      </Pressable>
      <Progress used={st.used} color={c.bar} />
      <View style={styles.itemFoot}>
        <Text style={[styles.itemSub, num, { flexShrink: 1 }]}>
          {last.length ? last.join(' · ') : 'Замена не указана'}
          {it.lastCost !== undefined && it.lastCost > 0 ? (
            <Text style={{ color: colors.textSecondary, fontWeight: '700' }}>
              {' · '}
              {fmtMoney(it.lastCost)} ₴
            </Text>
          ) : null}
        </Text>
        <Pressable onPress={onReplaced} accessibilityRole="button" accessibilityLabel={`Заменил: ${it.name}`} style={styles.doneBtn}>
          <CareIcon name="checkCircle" size={16} color={colors.text} />
          <Text style={styles.doneText}>Заменил</Text>
        </Pressable>
      </View>
    </View>
  );
}

// ───────────── Резервная копия ─────────────

function BackupCard() {
  const [msg, setMsg] = useState<{ text: string; error?: boolean }>();

  const exportFile = async () => {
    setMsg(undefined);
    try {
      await shareTextFile(backupFilename(), JSON.stringify(buildBackup(), null, 2), 'application/json');
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : String(e), error: true });
    }
  };

  // Окно выбора файла открывается прямо из нажатия — иначе браузер его заблокирует.
  const importFile = () => {
    setMsg(undefined);
    pickTextFile(
      (text) => {
        const r = parseBackup(text);
        if (!r.ok) return setMsg({ text: r.error, error: true });
        confirmAction(
          'Восстановить из копии?',
          `${describeBackup(r.data)}\n\nТекущие данные ухода и журнал поездок на этом устройстве будут заменены.`,
          'Восстановить',
          () => {
            applyBackup(r.data);
            setMsg({ text: 'Данные восстановлены из копии.' });
          },
        );
      },
      (text) => setMsg({ text, error: true }),
    );
  };

  return (
    <View style={styles.card}>
      <Text style={styles.plaque}>
        Расходы, расходники, полисы и журнал поездок хранятся только в этом браузере. Сохраните копию в файл (например, в «Файлы» или iCloud),
        чтобы не потерять их при очистке браузера или смене телефона. Фото чеков в копию не входят.
      </Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Экспорт" onPress={() => void exportFile()} style={styles.roundBtn} a11y="Экспорт данных в файл" />
        <Button label="Импорт" onPress={importFile} style={styles.roundBtn} a11y="Импорт данных из файла" />
      </View>
      {msg ? <Text style={[styles.itemSub, { color: msg.error ? colors.accentText : colors.ok, fontWeight: '600' }]}>{msg.text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  heroRow: { marginTop: 20, marginHorizontal: 8, flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  hero: { fontWeight: '200', marginLeft: -5 },
  heroUnit: { fontSize: 28, fontWeight: '300', color: colors.textMuted },
  subRow: { marginTop: 2, marginHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  subText: { fontSize: 18, lineHeight: 24, color: colors.text, flexShrink: 1 },
  listHead: { marginTop: 12, marginHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  listTitle: { fontSize: 12, letterSpacing: 1.4, fontWeight: '700', color: colors.textMuted },
  addBtn: { height: 36, paddingHorizontal: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.card, justifyContent: 'center' },
  addText: { fontSize: 13, fontWeight: '700', color: colors.text },
  card: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  plaque: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  itemCard: { borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 14, paddingHorizontal: 16, gap: 10 },
  itemHead: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  itemName: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: colors.text },
  itemSub: { fontSize: 12, color: colors.textMuted },
  remain: { fontSize: 13, textAlign: 'right', maxWidth: 130 },
  uses: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.cardInner },
  usesText: { flex: 1, minWidth: 0, fontSize: 12, lineHeight: 16, color: colors.textSecondary },
  itemFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  doneBtn: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardInner,
  },
  doneText: { fontSize: 13, fontWeight: '700', color: colors.text },
  roundBtn: { flex: 1, height: 44, borderRadius: 22, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.borderStrong },
});
