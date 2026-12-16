/**
 * Шторка расходника (макет 06*): «Что использую», интервал, последняя замена, заметка, удаление.
 * И шторка ручного ввода пробега.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { ItemDraft, MaintenanceItem, Part, todayIso, useMaintenanceStore } from '../../store/maintenanceStore';
import { colors } from '../../theme';
import { confirmAction } from '../../utils/confirm';
import { BottomSheet, CareIcon, careStyles, DateField, Field, FormError, numText, parseNum, PrimaryButton, QtyField } from './CareUi';

export type ItemTarget = { mode: 'edit'; item: MaintenanceItem } | { mode: 'add' } | null;

interface ProductDraft {
  kind: string;
  name: string;
  brand: string;
  spec: string;
  qty: string;
  unit: 'шт' | 'л';
  partNumber: string;
  price: string;
}

const toDraft = (p: Part): ProductDraft => ({
  kind: p.kind ?? '',
  name: p.name,
  brand: p.brand ?? '',
  spec: p.spec ?? '',
  qty: p.qty !== undefined ? numText(p.qty) : '',
  unit: p.unit ?? (p.kind === 'Масло' ? 'л' : 'шт'),
  partNumber: p.partNumber ?? '',
  price: p.price !== undefined ? numText(p.price) : '',
});

function fromDraft(d: ProductDraft): Part | null {
  const name = d.name.trim();
  if (!name) return null;
  const qty = parseNum(d.qty);
  const price = parseNum(d.price);
  return {
    kind: d.kind.trim() || undefined,
    name,
    brand: d.brand.trim() || undefined,
    spec: d.spec.trim() || undefined,
    qty: Number.isFinite(qty) && qty > 0 ? qty : undefined,
    unit: d.unit,
    partNumber: d.partNumber.trim() || undefined,
    price: Number.isFinite(price) ? price : undefined,
  };
}

export function ItemSheet({ target, onClose }: { target: ItemTarget; onClose: () => void }) {
  const item = target?.mode === 'edit' ? target.item : null;
  const [name, setName] = useState('');
  const [products, setProducts] = useState<ProductDraft[]>([]);
  const [km, setKm] = useState('');
  const [months, setMonths] = useState('');
  const [lastKm, setLastKm] = useState('');
  const [lastDate, setLastDate] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!target) return;
    setName(item?.name ?? '');
    setProducts((item?.products ?? []).map(toDraft));
    setKm(item?.intervalKm ? numText(item.intervalKm, 0) : '');
    setMonths(item?.intervalMonths ? String(item.intervalMonths) : '');
    setLastKm(item?.lastDoneKm !== undefined ? numText(item.lastDoneKm, 0) : '');
    setLastDate(item?.lastDoneDate ?? '');
    setNote(item?.note ?? '');
    setError(undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  const setP = (i: number, patch: Partial<ProductDraft>) => setProducts(products.map((p, j) => (j === i ? { ...p, ...patch } : p)));

  const save = () => {
    const n = name.trim();
    if (!n) return setError('Укажите название.');
    const kmN = km.trim() ? parseNum(km) : undefined;
    const moN = months.trim() ? parseNum(months) : undefined;
    if (kmN !== undefined && !(kmN > 0)) return setError('Интервал в км указан неверно.');
    if (moN !== undefined && !(moN > 0 && moN <= 240)) return setError('Интервал в месяцах указан неверно.');
    if (kmN === undefined && moN === undefined) return setError('Укажите интервал — в км или месяцах.');
    const lk = lastKm.trim() ? parseNum(lastKm) : undefined;
    if (lk !== undefined && !Number.isFinite(lk)) return setError('Пробег последней замены указан неверно.');
    const list = products.map(fromDraft).filter((p): p is Part => p !== null);
    const draft: ItemDraft = {
      name: n,
      shortName: item && n === item.name ? item.shortName : undefined,
      description: item?.description,
      products: list,
      productsHint: list.length ? undefined : item?.productsHint,
      intervalKm: kmN,
      intervalMonths: moN !== undefined ? Math.round(moN) : undefined,
      lastDoneKm: lk,
      lastDoneDate: lastDate || undefined,
      lastCost: item?.lastCost,
      note: note.trim() || undefined,
      legacyHistory: item?.legacyHistory,
    };
    const s = useMaintenanceStore.getState();
    if (item) s.updateItem(item.id, draft);
    else s.addItem(draft);
    onClose();
  };

  const remove = () => {
    if (!item) return;
    confirmAction('Удалить расходник?', `«${item.name}» пропадёт из списка ТО. Записи расходов останутся.`, 'Удалить', () => {
      useMaintenanceStore.getState().removeItem(item.id);
      onClose();
    });
  };

  return (
    <BottomSheet visible={!!target} title={item ? item.name : 'Новый расходник'} onClose={onClose} footer={<PrimaryButton label="Сохранить" onPress={save} />}>
      {!item ? <Field label="Название" value={name} onChange={setName} placeholder="Например, тормозная жидкость" /> : null}

      <View style={{ gap: 4 }}>
        <Text style={careStyles.capsTitle}>ЧТО ИСПОЛЬЗУЮ</Text>
        <Text style={careStyles.muted}>Подставится в запчасти, когда отметите «Заменил»</Text>
      </View>
      {products.length === 0 && item?.productsHint ? <Text style={[careStyles.plaque, { color: colors.textMuted }]}>{item.productsHint}</Text> : null}
      {products.map((p, i) => {
        const oil = p.unit === 'л' || /масл/i.test(p.kind);
        return (
          <View key={i} style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.kind}>{(p.kind || 'Позиция').toUpperCase()}</Text>
              <Pressable onPress={() => setProducts(products.filter((_, j) => j !== i))} accessibilityRole="button" accessibilityLabel="Удалить позицию" style={styles.x}>
                <CareIcon name="close" size={14} color={colors.textMuted} />
              </Pressable>
            </View>
            <Field small label="Название" value={p.name} onChange={(v) => setP(i, { name: v })} />
            <View style={styles.row}>
              {oil ? (
                <Field small label="Вязкость" value={p.spec} onChange={(v) => setP(i, { spec: v })} placeholder="0W-20" />
              ) : (
                <Field small label="Бренд" value={p.brand} onChange={(v) => setP(i, { brand: v })} />
              )}
              <QtyField value={p.qty} unit={p.unit} onChange={(v) => setP(i, { qty: v })} onUnit={(u) => setP(i, { unit: u })} />
            </View>
            <View style={styles.row}>
              <Field small label="Артикул" value={p.partNumber} onChange={(v) => setP(i, { partNumber: v })} placeholder="необязательно" />
              <Field small label="Цена за всё" value={p.price} onChange={(v) => setP(i, { price: v })} unit="₴" numeric placeholder="0" />
            </View>
          </View>
        );
      })}
      <Pressable
        onPress={() => setProducts([...products, { kind: '', name: '', brand: '', spec: '', qty: '1', unit: 'шт', partNumber: '', price: '' }])}
        accessibilityRole="button"
        style={styles.dashed}
      >
        <CareIcon name="plus" size={16} color={colors.textSecondary} />
        <Text style={styles.dashedText}>Добавить позицию (прокладка, присадка…)</Text>
      </Pressable>

      <View style={{ gap: 8 }}>
        <Text style={careStyles.capsTitle}>ИНТЕРВАЛ</Text>
        <View style={styles.row}>
          <Field small label="Каждые" value={km} onChange={setKm} unit="км" numeric />
          <Field small label="или" value={months} onChange={setMonths} unit="мес" numeric />
        </View>
      </View>
      <View style={{ gap: 8 }}>
        <Text style={careStyles.capsTitle}>ПОСЛЕДНЯЯ ЗАМЕНА</Text>
        <View style={styles.row}>
          <Field small label="Пробег" value={lastKm} onChange={setLastKm} unit="км" numeric placeholder="—" />
          {lastDate ? (
            <DateField small label="Дата" value={lastDate} onChange={setLastDate} />
          ) : (
            <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 'auto', gap: 6 } as ViewStyle}>
              <Text style={careStyles.label}>Дата</Text>
              <Pressable onPress={() => setLastDate(todayIso())} style={styles.addDate} accessibilityRole="button">
                <Text style={styles.dashedText}>Указать</Text>
              </Pressable>
            </View>
          )}
        </View>
      </View>
      <Field small label="Заметка" value={note} onChange={setNote} placeholder="Например, менять на СТО у дома" />
      {item ? (
        <Pressable onPress={remove} accessibilityRole="button" style={styles.delete}>
          <Text style={styles.deleteText}>Удалить расходник</Text>
        </Pressable>
      ) : null}
      <FormError text={error} />
    </BottomSheet>
  );
}

// ───────────── Пробег вручную ─────────────

export function OdometerSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const km = useMaintenanceStore((s) => s.currentOdometerKm);
  const source = useMaintenanceStore((s) => s.odometerSource);
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  useEffect(() => {
    if (visible) {
      setText(km !== null ? numText(km, 0) : '');
      setError(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);
  const save = () => {
    const v = parseNum(text);
    if (!Number.isFinite(v) || v <= 0 || v >= 2_000_000) return setError('Введите пробег в километрах.');
    useMaintenanceStore.getState().setManualOdometer(v);
    onClose();
  };
  const hint =
    source === 'obd'
      ? 'Сейчас пробег приходит с адаптера (PID 01A6). Ручное значение заменит его до следующего чтения — из OBD пробег только растёт.'
      : source === 'trips'
        ? 'Адаптер не отдаёт пробег, поэтому к последнему значению прибавляются поездки. Сверьте с приборкой.'
        : 'Если блок не отдаёт пробег по OBD, введите его с приборки. Дальше к нему прибавляются поездки.';
  return (
    <BottomSheet visible={visible} title="Пробег" onClose={onClose} footer={<PrimaryButton label="Сохранить" onPress={save} />}>
      <Field label="Пробег по приборке" value={text} onChange={setText} unit="км" numeric placeholder="87 450" />
      <Text style={careStyles.muted}>{hint}</Text>
      <FormError text={error} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 16, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.borderStrong, padding: 14, gap: 10 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kind: { fontSize: 12, fontWeight: '800', letterSpacing: 1, color: colors.accentSoft },
  x: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.sheet, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 8 },
  dashed: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.normZone,
  },
  dashedText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  addDate: { height: 48, borderRadius: 12, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.normZone, alignItems: 'center', justifyContent: 'center' },
  delete: { height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.accentSoftBorder, alignItems: 'center', justifyContent: 'center' },
  deleteText: { fontSize: 13, fontWeight: '700', color: colors.accentSoft },
});
