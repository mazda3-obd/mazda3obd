/**
 * Шторка «Новая запись» / редактирование расхода (макеты 03*, 04*): тип, сумма, поля по типу,
 * пробег OBD | Вручную, дата, фото чека, заметка; внизу «Сохранить · сумма».
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View, ViewStyle } from 'react-native';
import {
  expenseTitle,
  Category,
  CATEGORIES,
  CATEGORY,
  Expense,
  ExpenseDraft,
  ExpensePart,
  fuelAmount,
  itemLabel,
  MaintenanceItem,
  Part,
  partDetails,
  partsSum,
  round2,
  todayIso,
  useMaintenanceStore,
} from '../../store/maintenanceStore';
import { useTripStore } from '../../store/tripStore';
import { colors, num } from '../../theme';
import { confirmAction } from '../../utils/confirm';
import { deleteReceiptPhoto, pickReceiptPhoto, receiptPhotoUrl } from '../../utils/receiptPhotos';
import {
  AmountHero,
  BottomSheet,
  CareIcon,
  careStyles,
  CheckBox,
  CheckRow,
  DateField,
  Field,
  FormError,
  numText,
  parseNum,
  GhostButton,
  PrimaryButton,
  Segment,
  fmtMoney,
} from './CareUi';

export type ExpenseTarget =
  | { mode: 'new'; category?: Category; itemIds?: string[] }
  | { mode: 'edit'; expense: Expense }
  | null;

const TYPE_LABEL: Record<Category, string> = {
  fuel: 'Топливо',
  service: 'ТО',
  wash: 'Мойка',
  repair: 'Ремонт',
  parking: 'Парковка',
  insurance: 'Страховка',
  other: 'Другое',
};

interface PartDraft {
  kind: string;
  name: string;
  brand: string;
  partNumber: string;
  qty: string;
  unit: 'шт' | 'л';
  price: string;
  spec: string;
  remember: boolean;
}

const emptyPart = (): PartDraft => ({ kind: '', name: '', brand: '', partNumber: '', qty: '1', unit: 'шт', price: '', spec: '', remember: true });

const partToDraft = (p: Part): PartDraft => ({
  kind: p.kind ?? '',
  name: p.name,
  brand: p.brand ?? '',
  partNumber: p.partNumber ?? '',
  qty: p.qty !== undefined ? numText(p.qty) : '',
  unit: p.unit ?? 'шт',
  price: p.price !== undefined ? numText(p.price) : '',
  spec: p.spec ?? '',
  remember: false,
});

function draftToPart(d: PartDraft): Part {
  const qty = parseNum(d.qty);
  const price = parseNum(d.price);
  return {
    kind: d.kind.trim() || undefined,
    name: d.name.trim(),
    brand: d.brand.trim() || undefined,
    spec: d.spec.trim() || undefined,
    partNumber: d.partNumber.trim() || undefined,
    qty: Number.isFinite(qty) && qty > 0 ? qty : undefined,
    unit: d.unit,
    price: Number.isFinite(price) ? price : undefined,
  };
}

/** Когда пробег пришёл с адаптера: «только что», «5 мин назад», «сегодня в 08:15», «14 дек». */
function obdAgo(at: number | null, now = Date.now()): string {
  if (!at) return '';
  const min = Math.round((now - at) / 60_000);
  if (min < 2) return 'только что';
  if (min < 60) return `${min} мин назад`;
  const d = new Date(at);
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  if (new Date(now).toDateString() === d.toDateString()) return `сегодня в ${hm}`;
  return `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, '0')} в ${hm}`;
}


// ───────────── Шторка ─────────────

export function ExpenseSheet({ target, onClose }: { target: ExpenseTarget; onClose: () => void }) {
  const items = useMaintenanceStore((s) => s.items);
  const expenses = useMaintenanceStore((s) => s.expenses);
  const odo = useMaintenanceStore((s) => s.currentOdometerKm);
  const odoSource = useMaintenanceStore((s) => s.odometerSource);
  const lastObdAt = useMaintenanceStore((s) => s.lastObdAt);
  const fuelPrice = useTripStore((s) => s.fuelPriceUah);
  const scrollRef = useRef<ScrollView>(null);

  const editing = target?.mode === 'edit' ? target.expense : null;
  const hasObd = odoSource === 'obd' && odo !== null && lastObdAt !== null;

  const [category, setCategory] = useState<Category>('fuel');
  const [amountText, setAmountText] = useState('');
  const [amountTouched, setAmountTouched] = useState(false);
  const [liters, setLiters] = useState('');
  const [price, setPrice] = useState('');
  const [fullTank, setFullTank] = useState(true);
  const [fuelType, setFuelType] = useState('А-95');
  const [kmMode, setKmMode] = useState<'obd' | 'manual'>('manual');
  const [kmText, setKmText] = useState('');
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<string | undefined>();
  const [parts, setParts] = useState<ExpensePart[]>([]);
  const [checked, setChecked] = useState<string[]>([]);
  const [labor, setLabor] = useState('');
  const [place, setPlace] = useState('');
  const [editor, setEditor] = useState<{ index: number | null; draft: PartDraft } | null>(null);
  const [remember, setRemember] = useState<{ itemId: string; part: Part }[]>([]);
  const [error, setError] = useState<string>();
  const [obdHint, setObdHint] = useState<string>();

  // Заполнение при открытии.
  useEffect(() => {
    if (!target) return;
    const e = target.mode === 'edit' ? target.expense : null;
    const cat = e?.category ?? (target.mode === 'new' ? target.category : undefined) ?? 'fuel';
    setCategory(cat);
    setError(undefined);
    setObdHint(undefined);
    setEditor(null);
    setRemember([]);
    setNote(e?.note ?? '');
    setPhoto(e?.receiptPhotoUri);
    setDate(e?.date ?? todayIso());
    if (e) {
      setKmMode(e.odometerSource);
      setKmText(e.odometerKm !== undefined ? numText(e.odometerKm, 0) : '');
    } else {
      setKmMode(hasObd ? 'obd' : 'manual');
      setKmText(odo !== null ? numText(odo, 0) : '');
    }
    setAmountText(e ? numText(e.amount) : '');
    setAmountTouched(!!e && e.category === 'fuel' && fuelAmount(e.liters, e.pricePerLiter) !== e.amount);
    setLiters(e?.liters !== undefined ? numText(e.liters) : '');
    setPrice(e?.pricePerLiter !== undefined ? numText(e.pricePerLiter) : numText(fuelPrice));
    setFullTank(e ? !!e.fullTank : true);
    setFuelType(e?.fuelType ?? 'А-95');
    const ids = e?.replacedItemIds ?? (target.mode === 'new' ? target.itemIds : undefined) ?? [];
    setChecked(ids);
    setParts(
      e?.parts?.map((p) => ({ ...p })) ??
        ids.flatMap((id) => (items.find((i) => i.id === id)?.products ?? []).map((p) => ({ ...p, fromItemId: id }))),
    );
    setLabor(e?.labor !== undefined ? numText(e.labor) : '');
    setPlace(e?.place ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);

  // ───── Суммы ─────
  const litersN = parseNum(liters);
  const priceN = parseNum(price);
  const laborN = parseNum(labor);
  const partsTotal = partsSum(parts);
  const withParts = category === 'service' || category === 'repair';
  const amount = useMemo(() => {
    if (category === 'fuel' && !amountTouched) return fuelAmount(litersN, priceN);
    if (withParts) return round2(partsTotal + (Number.isFinite(laborN) ? laborN : 0));
    const a = parseNum(amountText);
    return Number.isFinite(a) ? a : 0;
  }, [category, amountTouched, litersN, priceN, withParts, partsTotal, laborN, amountText]);
  const amountShown = category === 'fuel' && !amountTouched ? (amount ? fmtMoney(amount) : '') : withParts ? fmtMoney(amount) : amountText;

  // ───── Что заменили ─────
  const toggleItem = (it: MaintenanceItem) => {
    if (checked.includes(it.id)) {
      setChecked(checked.filter((x) => x !== it.id));
      setParts(parts.filter((p) => p.fromItemId !== it.id));
      setRemember(remember.filter((r) => r.itemId !== it.id));
    } else {
      setChecked([...checked, it.id]);
      setParts([...parts, ...it.products.map((p) => ({ ...p, fromItemId: it.id }))]);
    }
  };
  /** Для «Запомнить для расходника» — последний отмеченный. */
  const rememberTarget = items.find((i) => i.id === checked[checked.length - 1]);

  const suggestions = useMemo(() => {
    const seen = new Set(parts.map((p) => p.name.toLowerCase()));
    const out: Part[] = [];
    const add = (p: Part) => {
      const k = p.name.trim().toLowerCase();
      if (!k || seen.has(k) || out.length >= 10) return;
      seen.add(k);
      out.push(p);
    };
    expenses.forEach((e) => e.parts?.forEach(({ fromItemId: _f, ...p }) => add(p)));
    items.forEach((i) => i.products.forEach(add));
    return out;
  }, [expenses, items, parts]);

  const saveEditor = () => {
    if (!editor) return;
    const p = draftToPart(editor.draft);
    if (!p.name) return setError('Укажите название позиции.');
    setError(undefined);
    if (editor.index === null) {
      const remembered = editor.draft.remember && rememberTarget;
      setParts([...parts, { ...p, fromItemId: remembered ? rememberTarget!.id : undefined }]);
      if (remembered) setRemember([...remember, { itemId: rememberTarget!.id, part: p }]);
    } else {
      setParts(parts.map((x, i) => (i === editor.index ? { ...p, fromItemId: x.fromItemId } : x)));
    }
    setEditor(null);
  };

  // ───── Пробег ─────
  const chooseKm = (m: 'obd' | 'manual') => {
    if (m === 'obd' && !hasObd) {
      setObdHint('Адаптер ещё не передал пробег — введите его вручную.');
      return setKmMode('manual');
    }
    setObdHint(undefined);
    setKmMode(m);
    if (m === 'obd' && odo !== null) setKmText(numText(odo, 0));
  };

  // ───── Сохранение ─────
  const save = () => {
    const km = parseNum(kmText);
    const kmVal = kmText.trim() ? km : undefined;
    if (kmVal !== undefined && (!Number.isFinite(kmVal) || kmVal > 2_000_000)) return setError('Пробег указан неверно.');
    if (category === 'fuel' && !(litersN > 0) && !amountTouched) return setError('Укажите литры и цену или сумму.');
    if (!(amount > 0) && category !== 'service' && category !== 'repair') return setError('Укажите сумму.');
    if ((category === 'service' || category === 'repair') && !parts.length && !(laborN > 0) && !checked.length) return setError('Добавьте запчасти, работу или отметьте, что заменили.');

    const draft: ExpenseDraft = {
      category,
      date,
      odometerKm: kmVal !== undefined ? Math.round(kmVal * 10) / 10 : undefined,
      odometerSource: kmMode,
      amount: round2(amount),
      note: note.trim() || undefined,
      receiptPhotoUri: photo,
    };
    if (category === 'fuel') {
      Object.assign(draft, {
        liters: litersN > 0 ? litersN : undefined,
        pricePerLiter: priceN > 0 ? priceN : undefined,
        fuelType: fuelType.trim() || undefined,
        fullTank: fullTank || undefined,
      });
    }
    if (withParts) {
      Object.assign(draft, {
        parts,
        labor: Number.isFinite(laborN) ? laborN : undefined,
        place: place.trim() || undefined,
        replacedItemIds: category === 'service' ? checked : checked.length ? checked : undefined,
      });
    }
    // Страховая запись сохраняет свой полис как есть (сам полис правится в карточке «Обзора»).
    if (editing?.policy) draft.policy = editing.policy;
    const store = useMaintenanceStore.getState();
    if (editing) {
      if (editing.receiptPhotoUri && editing.receiptPhotoUri !== photo) void deleteReceiptPhoto(editing.receiptPhotoUri);
      store.updateExpense(editing.id, draft);
    } else store.addExpense(draft);
    // «Запомнить для расходника»: позиция добавляется в его «что использую».
    for (const r of remember) {
      const it = useMaintenanceStore.getState().items.find((i) => i.id === r.itemId);
      if (it && !it.products.some((p) => p.name.toLowerCase() === r.part.name.toLowerCase())) {
        store.updateItem(it.id, { products: [...it.products, r.part], productsHint: undefined });
      }
    }
    onClose();
  };

  const closeSheet = () => {
    // Новое фото, которое так и не сохранили, удаляется.
    if (photo && photo !== editing?.receiptPhotoUri) void deleteReceiptPhoto(photo);
    onClose();
  };

  const remove = () => {
    if (!editing) return;
    const e = editing;
    confirmAction('Удалить запись?', `${expenseTitle(e, useMaintenanceStore.getState().items)} · ${fmtMoney(e.amount)} ₴ от ${e.date.split('-').reverse().join('.')}`, 'Удалить', () => {
      void deleteReceiptPhoto(e.receiptPhotoUri);
      if (photo && photo !== e.receiptPhotoUri) void deleteReceiptPhoto(photo);
      useMaintenanceStore.getState().removeExpense(e.id);
      onClose();
    });
  };

  const title = editing ? 'Запись' : 'Новая запись';
  const saveLabel = amount > 0 ? `Сохранить · ${fmtMoney(amount)} ₴` : 'Сохранить';

  return (
    <BottomSheet visible={!!target} title={title} onClose={closeSheet} scrollRef={scrollRef} footer={<PrimaryButton label={saveLabel} onPress={save} />}>
      {/* Тип */}
      <View style={styles.typeGrid}>
        {CATEGORIES.filter((c) => c !== 'insurance' || category === 'insurance').map((c) => {
          const on = c === category;
          const color = CATEGORY[c].color;
          return (
            <Pressable
              key={c}
              onPress={() => {
                setCategory(c);
                setError(undefined);
              }}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              style={[styles.typeBtn, on && { borderWidth: 1.5, borderColor: color, backgroundColor: color + '1A' }]}
            >
              <CareIcon name={c} size={22} color={color} />
              <Text style={[styles.typeText, on && { color: colors.text }]}>{TYPE_LABEL[c]}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Сумма */}
      {category === 'fuel' ? (
        <AmountHero
          caption="Сумма"
          value={amountShown}
          onChange={(v) => {
            setAmountTouched(v.trim() !== '');
            setAmountText(v);
          }}
          sub="= литры × цена, можно ввести вручную"
        />
      ) : withParts ? (
        <AmountHero caption="Итого" value={amountShown} sub={`запчасти ${fmtMoney(partsTotal)} ₴ + работа ${fmtMoney(Number.isFinite(laborN) ? laborN : 0)} ₴`} />
      ) : (
        <AmountHero caption="Сумма" value={amountShown} onChange={setAmountText} />
      )}

      {/* Топливо */}
      {category === 'fuel' ? (
        <>
          <View style={careStyles.row2}>
            <Field label="Литры" value={liters} onChange={setLiters} unit="л" numeric placeholder="0" />
            <Field label="Цена за литр" value={price} onChange={setPrice} unit="₴" numeric placeholder="0" />
          </View>
          <CheckRow title="Полный бак" sub="Для точного расхода между заправками" value={fullTank} onChange={setFullTank} />
        </>
      ) : null}

      {/* ТО и ремонт */}
      {withParts ? (
        <>
          <View style={{ gap: 8 }}>
            <Text style={careStyles.capsTitle}>{category === 'service' ? 'ЧТО ЗАМЕНИЛИ' : 'ЧТО ЗАМЕНИЛИ (НЕОБЯЗАТЕЛЬНО)'}</Text>
            <Text style={careStyles.muted}>Счётчики отмеченных пунктов начнутся заново с этого пробега</Text>
            <View style={styles.chips}>
              {items.map((it) => {
                const on = checked.includes(it.id);
                return (
                  <Pressable
                    key={it.id}
                    onPress={() => toggleItem(it)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    style={[styles.itemChip, on && styles.itemChipOn]}
                  >
                    <CheckBox on={on} size={20} color={colors.accentSoft} />
                    <Text style={[styles.itemChipText, on && { color: colors.text }]}>{itemLabel(it)}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={careStyles.capsTitle}>ЗАПЧАСТИ И МАТЕРИАЛЫ</Text>
            {parts.length ? (
              <View style={styles.partsBox}>
                {parts.map((p, i) => {
                  const from = p.fromItemId ? items.find((x) => x.id === p.fromItemId) : undefined;
                  return (
                    <View key={i} style={[styles.partRow, i < parts.length - 1 && styles.partRowLine]}>
                      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                        <Text style={careStyles.rowTitle}>{p.kind && !p.name ? p.kind : p.name || p.kind}</Text>
                        {partDetails(p) ? <Text style={careStyles.rowSub}>{partDetails(p)}</Text> : null}
                        {from ? <Text style={styles.fromLabel}>из расходника «{itemLabel(from)}»</Text> : null}
                      </View>
                      <Text style={[styles.partPrice, num, p.price === undefined && { color: colors.textDim }]}>{p.price !== undefined ? `${fmtMoney(p.price)} ₴` : '— ₴'}</Text>
                      <Pressable
                        onPress={() => setEditor({ index: i, draft: partToDraft(p) })}
                        accessibilityRole="button"
                        accessibilityLabel={`Изменить: ${p.name}`}
                        style={styles.pencil}
                      >
                        <CareIcon name="pencil" size={16} color={colors.textMuted} />
                      </Pressable>
                    </View>
                  );
                })}
              </View>
            ) : null}
            {editor ? (
              <PartEditor
                draft={editor.draft}
                isNew={editor.index === null}
                suggestions={editor.index === null ? suggestions : []}
                rememberFor={editor.index === null ? rememberTarget : undefined}
                onChange={(draft) => setEditor({ ...editor, draft })}
                onCancel={() => setEditor(null)}
                onSave={saveEditor}
                onDelete={
                  editor.index !== null
                    ? () => {
                        setParts(parts.filter((_, i) => i !== editor.index));
                        setEditor(null);
                      }
                    : undefined
                }
              />
            ) : (
              <Pressable onPress={() => setEditor({ index: null, draft: emptyPart() })} accessibilityRole="button" style={styles.dashed}>
                <CareIcon name="plus" size={16} color={colors.textSecondary} />
                <Text style={styles.dashedText}>Добавить запчасть</Text>
              </Pressable>
            )}
          </View>

          <View style={careStyles.row2}>
            <Field label="Работа" value={labor} onChange={setLabor} unit="₴" numeric placeholder="0" />
            <Field label="Где" value={place} onChange={setPlace} placeholder="СТО / сам" />
          </View>
        </>
      ) : null}

      {/* Пробег */}
      <View style={{ gap: 6 }}>
        <Text style={careStyles.label}>Пробег</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Field
            value={kmText}
            onChange={setKmText}
            unit="км"
            numeric
            placeholder="необязательно"
            editable={kmMode === 'manual'}
          />
          <Segment
            size="lg"
            options={[
              { key: 'obd', label: 'OBD' },
              { key: 'manual', label: 'Вручную' },
            ]}
            value={kmMode}
            onChange={chooseKm}
          />
        </View>
        {kmMode === 'obd' && hasObd ? <Text style={styles.obdLine}>● Получено с адаптера {obdAgo(lastObdAt)}</Text> : null}
        {obdHint ? <Text style={careStyles.muted}>{obdHint}</Text> : null}
      </View>

      {/* Дата и тип топлива */}
      {category === 'fuel' ? (
        <View style={careStyles.row2}>
          <DateField label="Дата" value={date} onChange={setDate} />
          <Field label="Топливо" value={fuelType} onChange={setFuelType} />
        </View>
      ) : (
        <DateField label={category === 'insurance' ? 'Дата оплаты' : 'Дата'} value={date} onChange={setDate} />
      )}

      {withParts ? <ReceiptPhoto uri={photo} onChange={setPhoto} onError={setError} /> : null}

      <Field label="Заметка" value={note} onChange={setNote} placeholder={category === 'wash' ? 'Комплекс, кузов + салон' : undefined} />
      <FormError text={error} />
      {editing ? <GhostButton label="Удалить запись" icon="trash" color={colors.accentText} onPress={remove} style={{ marginTop: 4 }} /> : null}
    </BottomSheet>
  );
}

// ───────────── Новая позиция ─────────────

function PartEditor({
  draft,
  isNew,
  suggestions,
  rememberFor,
  onChange,
  onCancel,
  onSave,
  onDelete,
}: {
  draft: PartDraft;
  isNew: boolean;
  suggestions: Part[];
  rememberFor?: MaintenanceItem;
  onChange: (d: PartDraft) => void;
  onCancel: () => void;
  onSave: () => void;
  onDelete?: () => void;
}) {
  const set = (patch: Partial<PartDraft>) => onChange({ ...draft, ...patch });
  return (
    <View style={styles.editor}>
      <View style={styles.editorHead}>
        <Text style={styles.editorTitle}>{isNew ? 'Новая позиция' : 'Позиция'}</Text>
        {suggestions.length ? <Text style={styles.editorHint}>из прошлых записей ↓</Text> : null}
      </View>
      {suggestions.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -14, flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 14, gap: 6 }}>
          {suggestions.map((p, i) => (
            <Pressable key={i} onPress={() => onChange({ ...partToDraft(p), remember: draft.remember })} style={styles.suggest} accessibilityRole="button">
              <Text style={styles.suggestText}>{p.name}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      <Field small label="Название" value={draft.name} onChange={(v) => set({ name: v })} placeholder="Например, воздушный фильтр" />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Field small label="Бренд и модель" value={draft.brand} onChange={(v) => set({ brand: v })} placeholder="Mazda, Mann, Bosch…" />
        <Field small label="Артикул" value={draft.partNumber} onChange={(v) => set({ partNumber: v })} placeholder="необязательно" />
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 'auto', gap: 6 } as ViewStyle}>
          <Text style={careStyles.label}>Кол-во</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Field small value={draft.qty} onChange={(v) => set({ qty: v })} numeric />
            <Pressable onPress={() => set({ unit: draft.unit === 'шт' ? 'л' : 'шт' })} style={styles.unitBtn} accessibilityRole="button" accessibilityLabel="Единица">
              <Text style={styles.unitBtnText}>{draft.unit}</Text>
            </Pressable>
          </View>
        </View>
        <Field small label="Цена" value={draft.price} onChange={(v) => set({ price: v })} unit="₴" numeric placeholder="0" />
      </View>
      {rememberFor ? (
        <Pressable onPress={() => set({ remember: !draft.remember })} style={styles.rememberRow} accessibilityRole="checkbox" accessibilityState={{ checked: draft.remember }}>
          <CheckBox on={draft.remember} size={20} />
          <Text style={styles.rememberText}>Запомнить для расходника «{itemLabel(rememberFor)}»</Text>
        </Pressable>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Pressable onPress={onCancel} style={[styles.editorBtn, styles.editorCancel]} accessibilityRole="button">
          <Text style={[styles.editorBtnText, { color: colors.textSecondary }]}>Отмена</Text>
        </Pressable>
        <Pressable onPress={onSave} style={[styles.editorBtn, { backgroundColor: colors.text }]} accessibilityRole="button">
          <Text style={[styles.editorBtnText, { color: colors.bg, fontWeight: '800' }]}>{isNew ? 'Добавить' : 'Готово'}</Text>
        </Pressable>
      </View>
      {onDelete ? (
        <Pressable onPress={onDelete} accessibilityRole="button" style={{ alignSelf: 'center', paddingVertical: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.accentSoft }}>Убрать позицию</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

// ───────────── Фото чека ─────────────

function ReceiptPhoto({ uri, onChange, onError }: { uri?: string; onChange: (u: string | undefined) => void; onError: (m: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    let made: string | null = null;
    if (uri)
      void receiptPhotoUrl(uri).then((u) => {
        made = u;
        if (live) setUrl(u);
        else if (u) URL.revokeObjectURL(u);
      });
    else setUrl(null);
    return () => {
      live = false;
      if (made?.startsWith('blob:')) URL.revokeObjectURL(made);
    };
  }, [uri]);

  if (uri) {
    return (
      <View style={styles.photoRow}>
        {url ? <Image source={{ uri: url }} style={styles.photoThumb} resizeMode="cover" accessibilityLabel="Фото чека" /> : <View style={styles.photoThumb} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={careStyles.rowTitle}>Фото чека</Text>
          <Text style={careStyles.rowSub}>Хранится только в этом браузере</Text>
        </View>
        <Pressable
          onPress={() => {
            void deleteReceiptPhoto(uri);
            onChange(undefined);
          }}
          accessibilityRole="button"
          accessibilityLabel="Удалить фото"
          style={styles.pencil}
        >
          <CareIcon name="close" size={16} color={colors.textMuted} />
        </Pressable>
      </View>
    );
  }
  return (
    <Pressable onPress={() => pickReceiptPhoto(onChange, onError)} accessibilityRole="button" style={[styles.dashed, { height: 52 }]}>
      <CareIcon name="camera" size={18} color={colors.textSecondary} />
      <Text style={[styles.dashedText, { fontSize: 14 }]}>Фото чека или заказ-наряда</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typeBtn: {
    width: '23.2%',
    flexGrow: 0,
    height: 72,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardInner,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  typeText: { fontSize: 11, fontWeight: '700', color: colors.textSecondary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  itemChip: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardInner,
  },
  itemChipOn: { borderWidth: 1.5, borderColor: colors.accentSoft, backgroundColor: 'rgba(255,107,122,0.12)' },
  itemChipText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  partsBox: { borderRadius: 16, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.borderStrong, paddingHorizontal: 14 },
  partRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  partRowLine: { borderBottomWidth: 1, borderBottomColor: colors.border },
  fromLabel: { fontSize: 11, fontWeight: '700', color: colors.accentSoft },
  partPrice: { fontSize: 15, fontWeight: '700', color: colors.text },
  pencil: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.sheet, alignItems: 'center', justifyContent: 'center' },
  dashed: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.normZone,
  },
  dashedText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  editor: { borderRadius: 16, backgroundColor: colors.cardInner, borderWidth: 1.5, borderColor: colors.accentSoft, padding: 14, gap: 12 },
  editorHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  editorTitle: { fontSize: 14, fontWeight: '800', color: colors.text },
  editorHint: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  suggest: { height: 32, paddingHorizontal: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.sheet, justifyContent: 'center' },
  suggestText: { fontSize: 12, fontWeight: '700', color: colors.textSecondary },
  unitBtn: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.sheet, alignItems: 'center', justifyContent: 'center' },
  unitBtnText: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rememberText: { flex: 1, fontSize: 13, color: colors.textSecondary },
  editorBtn: { flex: 1, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  editorCancel: { borderWidth: 1, borderColor: colors.borderStrong },
  editorBtnText: { fontSize: 13, fontWeight: '700' },
  pill: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.cardInner, justifyContent: 'center' },
  pillOn: { backgroundColor: colors.text, borderColor: colors.text },
  pillText: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  obdLine: { fontSize: 12, color: colors.ok },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.borderStrong },
  photoThumb: { width: 48, height: 48, borderRadius: 10, backgroundColor: colors.sheet },
});
