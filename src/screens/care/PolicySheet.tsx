/**
 * Шторка полиса. Полис во вкладке один и всегда на месте: карточка в «Обзоре» открывает его правку,
 * «Продлить» — тот же полис со сроком на следующий год; оплата продления попадает в расходы.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  addMonths,
  DEFAULT_REMIND_DAYS,
  InsurancePolicy,
  mainPolicy,
  parseIsoDate,
  POLICY_TYPES,
  policyTitle,
  todayIso,
  toIsoDate,
  useMaintenanceStore,
} from '../../store/maintenanceStore';
import { colors, num } from '../../theme';
import { askNotificationPermission } from '../../utils/policyReminders';
import { AmountHero, BottomSheet, careStyles, CheckRow, DateField, Field, fmtMoney, FormError, numText, parseNum, PrimaryButton } from './CareUi';

export type PolicyTarget = { mode: 'edit' | 'renew' } | null;

const shiftDay = (iso: string, days: number) => {
  const d = parseIsoDate(iso) ?? new Date();
  d.setDate(d.getDate() + days);
  return toIsoDate(d);
};
/** Срок полиса — год: с 15.12.2026 по 14.12.2027. */
export const yearAfter = (iso: string) => shiftDay(addMonths(iso, 12) ?? iso, -1);

export function PolicySheet({ target, onClose }: { target: PolicyTarget; onClose: () => void }) {
  const policies = useMaintenanceStore((s) => s.policies);
  const [type, setType] = useState('ОСЦПВ');
  const [insurer, setInsurer] = useState('');
  const [number, setNumber] = useState('');
  const [start, setStart] = useState(todayIso());
  const [end, setEnd] = useState(yearAfter(todayIso()));
  const [price, setPrice] = useState('');
  const [remind, setRemind] = useState<number[]>(DEFAULT_REMIND_DAYS);
  const [toExpenses, setToExpenses] = useState(true);
  const [error, setError] = useState<string>();

  const current: InsurancePolicy | null = mainPolicy(policies);
  const renew = target?.mode === 'renew' && !!current;
  const first = !current;

  useEffect(() => {
    if (!target) return;
    const p = current;
    setType(p?.type ?? 'ОСЦПВ');
    setInsurer(p?.insurer ?? '');
    setNumber(renew ? '' : p?.number ?? '');
    const s = renew && p ? (p.endDate >= todayIso() ? shiftDay(p.endDate, 1) : todayIso()) : p?.startDate ?? todayIso();
    setStart(s);
    setEnd(renew ? yearAfter(s) : p?.endDate ?? yearAfter(s));
    setPrice(p?.price !== undefined ? numText(p.price) : '');
    setRemind(p?.remindDays ?? DEFAULT_REMIND_DAYS);
    setToExpenses(true);
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const priceN = parseNum(price);

  const save = () => {
    if (end <= start) return setError('Окончание полиса должно быть позже начала.');
    if (price.trim() && !(priceN >= 0)) return setError('Цена указана неверно.');
    const draft = {
      type: type.trim() || 'ОСЦПВ',
      insurer: insurer.trim() || undefined,
      number: number.trim() || undefined,
      startDate: start,
      endDate: end,
      price: priceN > 0 ? Math.round(priceN * 100) / 100 : undefined,
      remindDays: [...remind].sort((a, b) => b - a),
    };
    const st = useMaintenanceStore.getState();
    const record = renew || (first && toExpenses);
    if (record) {
      const obd = st.odometerSource === 'obd' && st.currentOdometerKm !== null;
      st.renewPolicy(draft, {
        date: renew ? todayIso() : start,
        odometerKm: renew && st.currentOdometerKm !== null ? st.currentOdometerKm : undefined,
        odometerSource: renew && obd ? 'obd' : 'manual',
      });
    } else st.savePolicy(draft);
    if (first && remind.length) askNotificationPermission();
    onClose();
  };

  const label = renew ? (priceN > 0 ? `Продлить · ${fmtMoney(priceN)} ₴` : 'Продлить') : 'Сохранить';

  return (
    <BottomSheet visible={!!target} title={renew ? 'Продление полиса' : policyTitle(type)} onClose={onClose} footer={<PrimaryButton label={label} onPress={save} />}>
      <AmountHero caption="Цена полиса" value={price} onChange={setPrice} sub={renew ? 'Оплата попадёт в расходы сегодняшним числом' : undefined} />
      <View style={{ gap: 6 }}>
        <Text style={careStyles.label}>Тип полиса</Text>
        <View style={styles.chips}>
          {POLICY_TYPES.map((t) => (
            <Pressable key={t} onPress={() => setType(t)} accessibilityRole="radio" accessibilityState={{ selected: type === t }} style={[styles.pill, type === t && styles.pillOn]}>
              <Text style={[styles.pillText, type === t && styles.pillTextOn]}>{t}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <View style={careStyles.row2}>
        <Field label="Страховая" value={insurer} onChange={setInsurer} placeholder="Компания" />
        <Field label="Номер" value={number} onChange={setNumber} placeholder="необязательно" />
      </View>
      <View style={careStyles.row2}>
        <DateField
          label="Начало"
          value={start}
          small
          onChange={(v) => {
            setStart(v);
            if (end <= v) setEnd(yearAfter(v));
          }}
        />
        <DateField label="Окончание" value={end} small onChange={setEnd} />
      </View>
      <View style={{ gap: 6 }}>
        <Text style={careStyles.label}>Напомнить за</Text>
        <View style={styles.chips}>
          {[30, 14, 7, 3, 1].map((d) => {
            const on = remind.includes(d);
            return (
              <Pressable
                key={d}
                onPress={() => setRemind(on ? remind.filter((x) => x !== d) : [...remind, d])}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                style={[styles.pill, on && styles.pillOn]}
              >
                <Text style={[styles.pillText, num, on && styles.pillTextOn]}>{d} дн</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={careStyles.muted}>Напоминание в 10:00 — при открытии приложения, и уведомлением, если браузер разрешит.</Text>
      </View>
      {first ? <CheckRow title="Учесть цену в расходах" sub="Запись «Страховка» датой начала полиса" value={toExpenses} onChange={setToExpenses} /> : null}
      <FormError text={error} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.cardInner, justifyContent: 'center' },
  pillOn: { backgroundColor: colors.text, borderColor: colors.text },
  pillText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  pillTextOn: { color: colors.bg, fontWeight: '800' },
});
