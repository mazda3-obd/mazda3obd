import React, { useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import {
  ItemDraft,
  MaintenanceItem,
  OdometerSource,
  parseIsoDate,
  serviceStatus,
  ServiceLevel,
  toIsoDate,
  useMaintenanceStore,
} from '../store/maintenanceStore';
import { colors, num, sectionTitle, space } from '../theme';
import { applyBackup, backupFilename, buildBackup, describeBackup, parseBackup, pickTextFile } from '../utils/backup';
import { confirmAction } from '../utils/confirm';
import { shareTextFile } from '../utils/shareFile';

// ───────────── Форматирование и ввод ─────────────

const fmtKm = (km: number) => Math.round(km).toLocaleString('ru-RU');

/** YYYY-MM-DD → ДД.ММ.ГГГГ */
function fmtDate(iso: string | null | undefined): string {
  const d = parseIsoDate(iso);
  return d ? `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}` : '—';
}

/** «41 250,5» → 41250.5; пусто или мусор — NaN. */
function parseNumber(text: string): number {
  const t = text.replace(/[\s  ]/g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : NaN;
}

/** ДД.ММ.ГГГГ (или ГГГГ-ММ-ДД) → YYYY-MM-DD; пусто — null; неверно — undefined. */
function parseDateInput(text: string): string | null | undefined {
  const t = text.trim();
  if (!t) return null;
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/);
  let y: number, mo: number, d: number;
  if (m) [d, mo, y] = [+m[1], +m[2], +m[3]];
  else if ((m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else return undefined;
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return undefined;
  return toIsoDate(date);
}

const LEVEL_COLOR: Record<ServiceLevel, string> = {
  ok: colors.ok,
  soon: colors.warning,
  due: colors.accentText,
  unknown: colors.offline,
};

const SOURCE: Record<OdometerSource, { badge: string; hint: string; color: string }> = {
  obd: { badge: 'OBD', hint: 'Читается из блока двигателя (PID 01A6)', color: colors.ok },
  manual: { badge: 'Вручную', hint: 'Введён вручную, дальше прибавляются поездки', color: colors.warning },
  trips: { badge: 'По поездкам', hint: 'Последнее значение + поездки из журнала', color: colors.textSecondary },
};

// ───────────── Общие элементы окон ─────────────

function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Закрыть" />
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text style={styles.sheetTitle} accessibilityRole="header">{title}</Text>
          <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  numeric,
  unit,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  numeric?: boolean;
  unit?: string;
  error?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={[styles.inputBox, focused && { borderColor: colors.accentText }, error && { borderColor: colors.accent }]}>
        <TextInput
          value={value}
          onChangeText={onChange}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.offline}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          style={[styles.input, numeric && num]}
          accessibilityLabel={label}
        />
        {unit ? <Text style={styles.inputUnit}>{unit}</Text> : null}
      </View>
    </View>
  );
}

const FormError = ({ text }: { text?: string }) => (text ? <Text style={styles.formError}>{text}</Text> : null);

// ───────────── Пробег ─────────────

function OdometerModal({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const km = useMaintenanceStore((s) => s.currentOdometerKm);
  const setManual = useMaintenanceStore((s) => s.setManualOdometer);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string>();
  const [shownFor, setShownFor] = useState(false);
  if (visible && !shownFor) {
    setShownFor(true);
    setText(km !== null ? String(Math.round(km)) : '');
    setErr(undefined);
  } else if (!visible && shownFor) setShownFor(false);

  const save = () => {
    const v = parseNumber(text);
    if (!Number.isFinite(v) || v <= 0 || v >= 2_000_000) return setErr('Введите пробег в километрах, например 41250');
    setManual(v);
    onClose();
  };

  return (
    <Sheet visible={visible} title="Текущий пробег" onClose={onClose}>
      <Field label="Пробег по одометру" value={text} onChange={setText} numeric unit="км" placeholder="41250" error={!!err} />
      <Text style={styles.help}>
        Если адаптер читает пробег из машины (бейдж OBD), значение обновится само при следующем опросе. Иначе к введённому числу будут
        прибавляться поездки из журнала.
      </Text>
      <FormError text={err} />
      <View style={styles.sheetButtons}>
        <Button label="Отмена" variant="ghost" onPress={onClose} style={{ flex: 1 }} />
        <Button label="Сохранить" variant="primary" onPress={save} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

function OdometerCard({ onEdit }: { onEdit: () => void }) {
  const km = useMaintenanceStore((s) => s.currentOdometerKm);
  const source = useMaintenanceStore((s) => s.odometerSource);
  const at = useMaintenanceStore((s) => s.odometerUpdatedAt);
  const src = source ? SOURCE[source] : undefined;
  const when = at ? new Date(at) : undefined;
  return (
    <Card style={styles.odoCard}>
      <View style={styles.odoTop}>
        <Text style={sectionTitle}>Пробег</Text>
        {src ? (
          <View style={[styles.badge, { borderColor: src.color }]}>
            <Text style={[styles.badgeText, { color: src.color }]}>{src.badge}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.odoRow}>
        <View style={styles.baseline}>
          <Text style={[styles.odoValue, num]} accessibilityLabel={km !== null ? `Пробег ${fmtKm(km)} километров` : 'Пробег не указан'}>
            {km !== null ? fmtKm(km) : '—'}
          </Text>
          <Text style={styles.odoUnit}>км</Text>
        </View>
        <Button label={km !== null ? 'Изменить' : 'Указать'} icon="pencil" small onPress={onEdit} a11y="Изменить пробег вручную" />
      </View>
      <Text style={styles.odoHint}>
        {src
          ? `${src.hint}${when ? ` · ${when.toLocaleDateString('ru-RU')} ${when.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ''}`
          : 'Подключите адаптер или введите пробег вручную'}
      </Text>
    </Card>
  );
}

// ───────────── «Заменил» ─────────────

function ServiceModal({ item, onClose }: { item: MaintenanceItem | null; onClose: () => void }) {
  const odo = useMaintenanceStore((s) => s.currentOdometerKm);
  const markServiced = useMaintenanceStore((s) => s.markServiced);
  const [km, setKm] = useState('');
  const [date, setDate] = useState('');
  const [spec, setSpec] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [shownId, setShownId] = useState<string | null>(null);
  if (item && shownId !== item.id) {
    setShownId(item.id);
    setKm(odo !== null ? String(Math.round(odo)) : '');
    setDate(fmtDate(toIsoDate(new Date())));
    setSpec(item.specification);
    setNote('');
    setErr(undefined);
  } else if (!item && shownId !== null) setShownId(null);

  const save = () => {
    if (!item) return;
    const v = parseNumber(km);
    if (!Number.isFinite(v) || v >= 2_000_000) return setErr('Укажите пробег при замене в километрах');
    if (item.lastServiceKm !== null && v < item.lastServiceKm) return setErr(`Пробег меньше прошлой замены (${fmtKm(item.lastServiceKm)} км)`);
    const d = parseDateInput(date);
    if (d === undefined) return setErr('Дата в формате ДД.ММ.ГГГГ');
    markServiced(item.id, { km: v, date: d, specification: spec, note });
    onClose();
  };

  return (
    <Sheet visible={!!item} title={item ? `Заменил: ${item.title}` : ''} onClose={onClose}>
      <Field label="Пробег при замене" value={km} onChange={setKm} numeric unit="км" error={!!err} />
      <Field label="Дата" value={date} onChange={setDate} placeholder="ДД.ММ.ГГГГ" />
      <Field label="Что залито / установлено" value={spec} onChange={setSpec} placeholder="Марка, вязкость, объём" />
      <Field label="Заметка" value={note} onChange={setNote} placeholder="Сервис, цена, артикул…" />
      {item && item.lastServiceKm !== null ? (
        <Text style={styles.help}>Прошлая замена ({fmtKm(item.lastServiceKm)} км, {fmtDate(item.lastServiceDate)}) уйдёт в историю.</Text>
      ) : null}
      <FormError text={err} />
      <View style={styles.sheetButtons}>
        <Button label="Отмена" variant="ghost" onPress={onClose} style={{ flex: 1 }} />
        <Button label="Сохранить" variant="primary" icon="check" onPress={save} style={{ flex: 1 }} />
      </View>
    </Sheet>
  );
}

// ───────────── Добавление / редактирование ─────────────

type EditTarget = { mode: 'add' } | { mode: 'edit'; item: MaintenanceItem } | null;

function ItemModal({ target, onClose }: { target: EditTarget; onClose: () => void }) {
  const addItem = useMaintenanceStore((s) => s.addItem);
  const updateItem = useMaintenanceStore((s) => s.updateItem);
  const removeItem = useMaintenanceStore((s) => s.removeItem);
  const [f, setF] = useState({ title: '', spec: '', intervalKm: '', intervalMonths: '', lastKm: '', lastDate: '' });
  const [err, setErr] = useState<string>();
  const key = target ? (target.mode === 'add' ? 'add' : target.item.id) : null;
  const [shownKey, setShownKey] = useState<string | null>(null);
  if (key !== shownKey) {
    setShownKey(key);
    const it = target?.mode === 'edit' ? target.item : undefined;
    setF({
      title: it?.title ?? '',
      spec: it?.specification ?? '',
      intervalKm: it ? String(it.intervalKm) : '',
      intervalMonths: it?.intervalMonths ? String(it.intervalMonths) : '',
      lastKm: it?.lastServiceKm != null ? String(Math.round(it.lastServiceKm)) : '',
      lastDate: it?.lastServiceDate ? fmtDate(it.lastServiceDate) : '',
    });
    setErr(undefined);
  }
  const upd = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = () => {
    if (!target) return;
    const title = f.title.trim();
    if (!title) return setErr('Введите название');
    const intervalKm = parseNumber(f.intervalKm);
    if (!Number.isFinite(intervalKm) || intervalKm < 100) return setErr('Интервал замены — не меньше 100 км');
    let intervalMonths: number | undefined;
    if (f.intervalMonths.trim()) {
      intervalMonths = parseNumber(f.intervalMonths);
      if (!Number.isInteger(intervalMonths) || intervalMonths < 1 || intervalMonths > 120) return setErr('Интервал в месяцах — целое число от 1 до 120');
    }
    let lastServiceKm: number | null = null;
    if (f.lastKm.trim()) {
      lastServiceKm = parseNumber(f.lastKm);
      if (!Number.isFinite(lastServiceKm)) return setErr('Пробег последней замены — число в километрах');
    }
    const lastServiceDate = parseDateInput(f.lastDate);
    if (lastServiceDate === undefined) return setErr('Дата последней замены в формате ДД.ММ.ГГГГ');
    const draft: ItemDraft = { title, specification: f.spec.trim(), intervalKm, intervalMonths, lastServiceKm, lastServiceDate };
    if (target.mode === 'add') addItem(draft);
    else updateItem(target.item.id, draft);
    onClose();
  };

  const remove = () => {
    if (target?.mode !== 'edit') return;
    const it = target.item;
    confirmAction(`Удалить «${it.title}»?`, 'Карточка и её история замен будут удалены.', 'Удалить', () => {
      removeItem(it.id);
      onClose();
    });
  };

  return (
    <Sheet visible={!!target} title={target?.mode === 'edit' ? 'Изменить расходник' : 'Новый расходник'} onClose={onClose}>
      <Field label="Название" value={f.title} onChange={upd('title')} placeholder="Например, тормозная жидкость" />
      <Field label="Марка / вязкость / объём" value={f.spec} onChange={upd('spec')} placeholder="Mazda DOT 4, 1 л" />
      <View style={styles.fieldRow}>
        <View style={{ flex: 1 }}>
          <Field label="Интервал" value={f.intervalKm} onChange={upd('intervalKm')} numeric unit="км" placeholder="7500" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="или каждые" value={f.intervalMonths} onChange={upd('intervalMonths')} numeric unit="мес" placeholder="—" />
        </View>
      </View>
      <View style={styles.fieldRow}>
        <View style={{ flex: 1 }}>
          <Field label="Последняя замена" value={f.lastKm} onChange={upd('lastKm')} numeric unit="км" placeholder="—" />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Дата" value={f.lastDate} onChange={upd('lastDate')} placeholder="ДД.ММ.ГГГГ" />
        </View>
      </View>
      <FormError text={err} />
      <View style={styles.sheetButtons}>
        <Button label="Отмена" variant="ghost" onPress={onClose} style={{ flex: 1 }} />
        <Button label="Сохранить" variant="primary" onPress={save} style={{ flex: 1 }} />
      </View>
      {target?.mode === 'edit' ? <Button label="Удалить расходник" variant="danger" onPress={remove} /> : null}
    </Sheet>
  );
}

// ───────────── Карточка расходника ─────────────

function ItemCard({ item, odo, onService, onEdit }: { item: MaintenanceItem; odo: number | null; onService: () => void; onEdit: () => void }) {
  const [open, setOpen] = useState(false);
  const st = serviceStatus(item, odo);
  const color = LEVEL_COLOR[st.level];
  const fill = Math.min(1, st.progress);

  let remainText: string;
  if (item.lastServiceKm === null) remainText = 'Укажите пробег последней замены';
  else if (st.remainingKm === null) remainText = 'Укажите текущий пробег';
  else if (st.remainingKm >= 0) remainText = `Осталось ${fmtKm(st.remainingKm)} км`;
  else remainText = `Перепробег ${fmtKm(-st.remainingKm)} км`;

  return (
    <Card radius={22} style={styles.itemCard}>
      <View style={styles.itemHead}>
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.itemTitle}>{item.title}</Text>
          {item.specification ? <Text style={styles.itemSpec}>{item.specification}</Text> : null}
        </View>
        <Pressable onPress={onEdit} hitSlop={8} style={styles.iconBtn} accessibilityRole="button" accessibilityLabel={`Изменить или удалить: ${item.title}`}>
          <Icon name="pencil" size={18} color={colors.textMuted} />
        </Pressable>
      </View>

      <View style={styles.kmRow}>
        <Text style={[styles.kmText, num]}>
          {item.lastServiceKm !== null ? fmtKm(item.lastServiceKm) : '—'} → {st.nextKm !== null ? fmtKm(st.nextKm) : '—'} км
        </Text>
        <Text style={styles.intervalText}>
          каждые {fmtKm(item.intervalKm)} км{item.intervalMonths ? ` / ${item.intervalMonths} мес` : ''}
        </Text>
      </View>

      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(st.progress * 100) }}
        accessibilityLabel={`${item.title}: использовано ${Math.round(st.progress * 100)} процентов интервала`}
      >
        <View style={[styles.fill, { width: `${fill * 100}%`, backgroundColor: color }]} />
      </View>

      <View style={styles.remainRow}>
        <Text style={[styles.remain, num, { color: st.level === 'unknown' ? colors.textMuted : color }]}>{remainText}</Text>
        {st.dueDate ? (
          <Text style={[styles.dueDate, num, st.overdueByTime && { color: colors.accentText }]}>
            {st.overdueByTime ? 'срок истёк ' : 'до '}
            {fmtDate(st.dueDate)}
          </Text>
        ) : null}
      </View>

      <View style={styles.itemFoot}>
        <Button label="Заменил" icon="check" small variant={st.level === 'due' ? 'primary' : 'secondary'} onPress={onService} a11y={`Заменил: ${item.title}`} />
        {item.lastServiceDate || item.history.length ? (
          <Pressable onPress={() => setOpen((v) => !v)} style={styles.histToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
            <Text style={styles.histToggleText}>
              {item.lastServiceDate ? `Замена ${fmtDate(item.lastServiceDate)}` : 'История'}
              {item.history.length ? ` · ещё ${item.history.length}` : ''}
            </Text>
            {item.history.length || item.lastNote ? (
              <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
                <Icon name="chevron" size={16} color={colors.textMuted} />
              </View>
            ) : null}
          </Pressable>
        ) : null}
      </View>

      {open ? (
        <View style={styles.history}>
          {item.lastNote ? <Text style={styles.histNote}>Последняя замена: {item.lastNote}</Text> : null}
          {item.history.map((h) => (
            <View key={h.id} style={styles.histRow}>
              <Text style={[styles.histMain, num]}>
                {fmtDate(h.date)} · {fmtKm(h.km)} км
              </Text>
              {h.specification ? <Text style={styles.histSub}>{h.specification}</Text> : null}
              {h.note ? <Text style={styles.histSub}>{h.note}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </Card>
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
    <Card style={styles.backupCard}>
      <Text style={sectionTitle} accessibilityRole="header">Резервная копия</Text>
      <Text style={styles.help}>
        Уход, история замен и журнал поездок хранятся только в этом браузере. Сохраните копию в файл (например, в «Файлы» или iCloud), чтобы
        не потерять их при очистке браузера или смене телефона.
      </Text>
      <View style={styles.sheetButtons}>
        <Button label="Экспорт" icon="share" onPress={() => void exportFile()} style={{ flex: 1 }} a11y="Экспорт данных в файл" />
        <Button label="Импорт" icon="download" onPress={importFile} style={{ flex: 1 }} a11y="Импорт данных из файла" />
      </View>
      {msg ? <Text style={[styles.help, { color: msg.error ? colors.accentText : colors.ok, fontWeight: '600' }]}>{msg.text}</Text> : null}
    </Card>
  );
}

// ───────────── Экран ─────────────

export function MaintenanceScreen() {
  const items = useMaintenanceStore((s) => s.items);
  const odo = useMaintenanceStore((s) => s.currentOdometerKm);
  const restorePreset = useMaintenanceStore((s) => s.restorePreset);
  const [odoOpen, setOdoOpen] = useState(false);
  const [serviceFor, setServiceFor] = useState<MaintenanceItem | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget>(null);

  const header = (
    <View style={{ gap: space.gap, paddingBottom: space.gap }}>
      <ScreenHeader
        title="Уход"
        subtitle="Замены по пробегу"
        right={<Button label="Добавить расходник" icon="plus" small onPress={() => setEditTarget({ mode: 'add' })} />}
      />
      <OdometerCard onEdit={() => setOdoOpen(true)} />
    </View>
  );

  return (
    <>
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => (
          <ItemCard item={item} odo={odo} onService={() => setServiceFor(item)} onEdit={() => setEditTarget({ mode: 'edit', item })} />
        )}
        ItemSeparatorComponent={() => <View style={{ height: space.gap }} />}
        ListHeaderComponent={header}
        ListFooterComponent={<View style={{ paddingTop: space.gap }}><BackupCard /></View>}
        ListEmptyComponent={
          <View style={{ gap: 12, alignItems: 'flex-start' }}>
            <Text style={styles.help}>Карточек нет. Добавьте расходник или верните стандартный список для Mazda 3 2.5 AWD.</Text>
            <Button label="Стандартный список" onPress={restorePreset} small />
          </View>
        }
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      />
      <OdometerModal visible={odoOpen} onClose={() => setOdoOpen(false)} />
      <ServiceModal item={serviceFor} onClose={() => setServiceFor(null)} />
      <ItemModal target={editTarget} onClose={() => setEditTarget(null)} />
    </>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.screen, paddingBottom: 24 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },

  odoCard: { gap: 8 },
  backupCard: { gap: 10 },
  odoTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  odoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  odoValue: { fontSize: 38, lineHeight: 44, fontWeight: '800', color: colors.text, letterSpacing: -0.6 },
  odoUnit: { fontSize: 15, fontWeight: '700', color: colors.textMuted },
  odoHint: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  badge: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  badgeText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },

  itemCard: { paddingVertical: 14, paddingHorizontal: 16, gap: 10 },
  itemHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  itemTitle: { fontSize: 16, fontWeight: '800', color: colors.text },
  itemSpec: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textSecondary },
  iconBtn: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.track },
  kmRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  kmText: { fontSize: 15, fontWeight: '700', color: colors.text },
  intervalText: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 4 },
  remainRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 },
  remain: { fontSize: 14, fontWeight: '800', flexShrink: 1 },
  dueDate: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  itemFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 },
  histToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, flexShrink: 1 },
  histToggleText: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  history: { gap: 8, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border },
  histNote: { fontSize: 12, color: colors.textSecondary },
  histRow: { gap: 2 },
  histMain: { fontSize: 13, fontWeight: '700', color: colors.textSecondary },
  histSub: { fontSize: 12, color: colors.textMuted },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: space.screen },
  sheet: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    alignSelf: 'center',
    backgroundColor: colors.card,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
    gap: 14,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
  sheetButtons: { flexDirection: 'row', gap: 10, marginTop: 4 },
  fieldRow: { flexDirection: 'row', gap: 10 },
  fieldLabel: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  inputBox: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardInner,
  },
  // Фокус показывает рамка inputBox — стандартная белая обводка браузера не нужна.
  input: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600', color: colors.text, padding: 0, outlineWidth: 0 },
  inputUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  help: { fontSize: 12, lineHeight: 17, color: colors.textMuted },
  formError: { fontSize: 12, fontWeight: '600', color: colors.accentText },
});
