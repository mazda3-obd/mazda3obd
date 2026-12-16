/**
 * Общие элементы вкладки «Уход» (обновление 4): иконки категорий, капсула пробега, поля ввода,
 * шторка снизу, переключатель Обзор · Расходы · ТО и красная «+».
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useNavInsets } from '../../components/ui/Screen';
import { Category, CATEGORY, parseIsoDate, toIsoDate, useMaintenanceStore } from '../../store/maintenanceStore';
import { colors, num } from '../../theme';
import { fmtNum } from '../../utils/format';

// ───────────── Форматирование ─────────────

export const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];
export const MONTHS_NOM = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

export const fmtInt = (v: number) => fmtNum(Math.round(v), 0);
export const fmtMoney = (v: number) => fmtNum(Math.round(v), 0);

/** Русское множественное: plural(5, ['запись', 'записи', 'записей']). */
export function plural(n: number, forms: [string, string, string]) {
  const a = Math.abs(n) % 100;
  const b = a % 10;
  if (a > 10 && a < 20) return forms[2];
  if (b === 1) return forms[0];
  if (b >= 2 && b <= 4) return forms[1];
  return forms[2];
}

/** «15 дек» (текущий год) или «3 мар 2025». */
export function fmtShortDate(iso: string | undefined, now = new Date()): string {
  const d = parseIsoDate(iso);
  if (!d) return '—';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ''}`;
}

/** «14 марта 2027» */
export const fmtLongDate = (iso: string) => {
  const d = parseIsoDate(iso);
  return d ? `${d.getDate()} ${MONTHS_GEN[d.getMonth()]} ${d.getFullYear()}` : '—';
};

/** «Сегодня, 15 дек», «Вчера, 14 дек», «8 дек 2026». */
export function fmtFieldDate(iso: string, now = new Date()): string {
  const d = parseIsoDate(iso);
  if (!d) return 'Выберите дату';
  const today = toIsoDate(now);
  const y = new Date(now);
  y.setDate(y.getDate() - 1);
  const short = `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  if (iso === today) return `Сегодня, ${short}`;
  if (iso === toIsoDate(y)) return `Вчера, ${short}`;
  return `${short} ${d.getFullYear()}`;
}

/** «41 250,5» → 41250.5; пусто или мусор — NaN. */
export function parseNum(text: string): number {
  const t = text.replace(/[\s  ]/g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(t) ? parseFloat(t) : NaN;
}

/** Число в поле: 1450 → «1 450», 4.8 → «4.8». */
export const numText = (v: number | undefined, digits = 2) => {
  if (v === undefined || !Number.isFinite(v)) return '';
  const r = Math.round(v * 10 ** digits) / 10 ** digits;
  const [i, f] = String(r).split('.');
  return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (f ? '.' + f : '');
};

/** Кегль крупной цифры: длинные значения уменьшаются, чтобы влезть в строку. */
export const fitSize = (text: string, base: number, maxChars: number) => (text.length <= maxChars ? base : Math.max(40, Math.round((base * maxChars) / text.length)));

// ───────────── Иконки ─────────────

export type CareIconName =
  | Category
  | 'shieldCheck'
  | 'bell'
  | 'box'
  | 'pencil'
  | 'camera'
  | 'close'
  | 'left'
  | 'right'
  | 'plus'
  | 'checkCircle'
  | 'trash';

export function CareIcon({ name, size = 18, color, strokeWidth = 2 }: { name: CareIconName; size?: number; color: string; strokeWidth?: number }) {
  const c = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'fuel' && (
        <>
          <Path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" {...c} />
          <Path d="M3 21h12" {...c} />
          <Path d="M7 8h4" {...c} />
          <Path d="M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3" {...c} />
        </>
      )}
      {name === 'service' && (
        <Path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" {...c} />
      )}
      {name === 'wash' && (
        <>
          <Path d="M7 16.3c2.2 0 4-1.83 4-4.05 0-1.16-.57-2.26-1.71-3.19S7.29 6.75 7 5.3c-.29 1.45-1.14 2.84-2.29 3.76S3 11.1 3 12.25c0 2.22 1.8 4.05 4 4.05z" {...c} />
          <Path d="M12.56 6.6A10.97 10.97 0 0 0 14 3.02c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.91 4.97" {...c} />
        </>
      )}
      {name === 'repair' && (
        <>
          <Path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" {...c} />
          <Circle cx={7} cy={17} r={2} {...c} />
          <Path d="M9 17h6" {...c} />
          <Circle cx={17} cy={17} r={2} {...c} />
        </>
      )}
      {name === 'parking' && (
        <>
          <Rect x={3} y={3} width={18} height={18} rx={2} {...c} />
          <Path d="M9 17V7h4a3 3 0 0 1 0 6H9" {...c} />
        </>
      )}
      {name === 'insurance' && <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...c} />}
      {name === 'shieldCheck' && (
        <>
          <Path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" {...c} />
          <Path d="m9 12 2 2 4-4" {...c} />
        </>
      )}
      {name === 'other' && (
        <>
          <Circle cx={12} cy={12} r={1.5} {...c} />
          <Circle cx={19} cy={12} r={1.5} {...c} />
          <Circle cx={5} cy={12} r={1.5} {...c} />
        </>
      )}
      {name === 'bell' && (
        <>
          <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" {...c} />
          <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" {...c} />
        </>
      )}
      {name === 'box' && (
        <>
          <Path d="m7.5 4.27 9 5.15" {...c} />
          <Path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" {...c} />
          <Path d="m3.3 7 8.7 5 8.7-5" {...c} />
          <Path d="M12 22V12" {...c} />
        </>
      )}
      {name === 'pencil' && (
        <>
          <Path d="M12 20h9" {...c} />
          <Path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" {...c} />
        </>
      )}
      {name === 'camera' && (
        <>
          <Path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" {...c} />
          <Circle cx={12} cy={13} r={3} {...c} />
        </>
      )}
      {name === 'checkCircle' && (
        <>
          <Circle cx={12} cy={12} r={9} {...c} />
          <Path d="m8.5 12.5 2.5 2.5 4.5-5" {...c} />
        </>
      )}
      {name === 'close' && <Path d="M6 6l12 12M18 6 6 18" {...c} />}
      {name === 'left' && <Path d="m15 18-6-6 6-6" {...c} />}
      {name === 'right' && <Path d="m9 18 6-6-6-6" {...c} />}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...c} />}
      {name === 'trash' && (
        <>
          <Path d="M3 6h18" {...c} />
          <Path d="M8 6V4h8v2" {...c} />
          <Path d="M19 6l-1 14H6L5 6" {...c} />
        </>
      )}
    </Svg>
  );
}

/** Иконка категории в кружке её цвета + 12 %. */
export function CatBadge({ category, size = 40 }: { category: Category; size?: number }) {
  const color = CATEGORY[category].color;
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size / 2, backgroundColor: color + '1F' }]}>
      <CareIcon name={category} size={Math.round(size * 0.45)} color={color} />
    </View>
  );
}

// ───────────── Шапка ─────────────

export function CareHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <View style={styles.header}>
      <Text style={styles.headerTitle} accessibilityRole="header">
        {title}
      </Text>
      {right}
    </View>
  );
}

/** Капсула пробега: точка (зелёная — OBD, серая — вручную), пробег в км, источник. */
export function MileageCapsule({ onPress }: { onPress: () => void }) {
  const km = useMaintenanceStore((s) => s.currentOdometerKm);
  const source = useMaintenanceStore((s) => s.odometerSource);
  const obd = source === 'obd';
  const label = km === null ? 'Пробег' : `${fmtInt(km)} км`;
  const src = km === null ? 'указать' : obd ? 'OBD' : source === 'trips' ? 'поездки' : 'вручную';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={km === null ? 'Указать пробег' : `Пробег ${fmtInt(km)} км, ${obd ? 'из OBD' : src}, изменить`}
      style={({ pressed }) => [styles.capsule, pressed && { opacity: 0.75 }]}
    >
      <View style={[styles.dot, { backgroundColor: obd ? colors.ok : colors.textDim }]} />
      <Text style={[styles.capsuleKm, num]}>{label}</Text>
      <Text style={styles.capsuleSrc}>{src}</Text>
    </Pressable>
  );
}

export function HeaderButton({ label, onPress, a11y }: { label: string; onPress: () => void; a11y?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={a11y ?? label} style={({ pressed }) => [styles.capsule, pressed && { opacity: 0.75 }]}>
      <Text style={styles.headerBtnText}>{label}</Text>
    </Pressable>
  );
}

/** Заголовок секции 12 / 700 капс + ссылка справа. */
export function SectionHead({ title, link, onLink, style }: { title: string; link?: string; onLink?: () => void; style?: ViewStyle }) {
  return (
    <View style={[styles.sectionHead, style]}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      {link ? (
        <Pressable onPress={onLink} hitSlop={8} accessibilityRole="button">
          <Text style={styles.sectionLink}>{link}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** Тонкая полоса 4 pt. */
export function Progress({ used, color, height = 4, style }: { used: number; color: string; height?: number; style?: ViewStyle }) {
  const p = Math.min(1, Math.max(0, Number.isFinite(used) ? used : 0));
  return (
    <View style={[{ height, borderRadius: height / 2, backgroundColor: colors.track, overflow: 'hidden' }, style]}>
      <View style={{ width: `${p * 100}%`, height: '100%', borderRadius: height / 2, backgroundColor: color }} />
    </View>
  );
}

/** Сегмент «Месяц | Всё время», «OBD | Вручную». */
export function Segment<K extends string>({
  options,
  value,
  onChange,
  size = 'sm',
  style,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
  size?: 'sm' | 'lg';
  style?: ViewStyle;
}) {
  const lg = size === 'lg';
  return (
    <View style={[styles.segment, lg && styles.segmentLg, style]} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[styles.segBtn, lg && styles.segBtnLg, on && { backgroundColor: colors.text }]}
          >
            <Text style={[styles.segText, { color: on ? colors.bg : colors.textMuted, fontWeight: on ? '800' : '700' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ───────────── Поля ввода ─────────────

export function Field({
  label,
  value,
  onChange,
  unit,
  placeholder,
  numeric,
  small,
  editable = true,
  error,
  style,
  inputStyle,
}: {
  label?: string;
  value: string;
  onChange?: (v: string) => void;
  unit?: string;
  placeholder?: string;
  numeric?: boolean;
  small?: boolean;
  editable?: boolean;
  error?: boolean;
  style?: ViewStyle;
  inputStyle?: TextStyle;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={[small ? styles.boxSm : styles.box, focused && { borderColor: colors.accentSoft }, error && { borderColor: colors.accentText }]}>
        <TextInput
          value={value}
          onChangeText={onChange}
          editable={editable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor={colors.textDim}
          keyboardType={numeric ? 'decimal-pad' : 'default'}
          style={[small ? styles.inputSm : styles.input, numeric && num, !editable && { color: colors.textSecondary }, inputStyle]}
          accessibilityLabel={label ?? placeholder}
        />
        {unit ? <Text style={styles.unit}>{unit}</Text> : null}
      </View>
    </View>
  );
}

/** Поле даты: подпись «Сегодня, 15 дек», поверх — прозрачный системный выбор даты. */
export function DateField({ label, value, onChange, small, style }: { label?: string; value: string; onChange: (iso: string) => void; small?: boolean; style?: ViewStyle }) {
  return (
    <View style={[styles.field, style]}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={small ? styles.boxSm : styles.box}>
        <Text style={[small ? styles.inputSm : styles.input, num]} numberOfLines={1}>
          {small ? fmtShortDate(value) : fmtFieldDate(value)}
        </Text>
        {React.createElement('input', {
          type: 'date',
          value,
          'aria-label': label ?? 'Дата',
          onChange: (e: { target: { value: string } }) => {
            if (parseIsoDate(e.target.value)) onChange(e.target.value);
          },
          style: { position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, border: 0, padding: 0, margin: 0, cursor: 'pointer' },
        })}
      </View>
    </View>
  );
}

/** Строка-чекбокс «Полный бак». */
export function CheckRow({ title, sub, value, onChange }: { title: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="checkbox" accessibilityState={{ checked: value }} style={styles.checkRow}>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.checkTitle}>{title}</Text>
        {sub ? <Text style={styles.checkSub}>{sub}</Text> : null}
      </View>
      <CheckBox on={value} />
    </Pressable>
  );
}

export function CheckBox({ on, size = 22, color = colors.accent }: { on: boolean; size?: number; color?: string }) {
  return (
    <View style={[styles.checkBox, { width: size, height: size, borderRadius: 6 }, on ? { backgroundColor: color, borderColor: color } : null]}>
      {on ? (
        <Svg width={size - 6} height={size - 6} viewBox="0 0 24 24">
          <Path d="m5 12.5 4.5 4.5L19 7.5" stroke="#fff" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="none" />
        </Svg>
      ) : null}
    </View>
  );
}

/** Крупная сумма в шторке: при `onChange` её можно ввести вручную. */
export function AmountHero({ caption, value, onChange, sub }: { caption: string; value: string; onChange?: (v: string) => void; sub?: string }) {
  const size = fitSize(value || '0', 56, 7);
  const text = { fontSize: size, lineHeight: Math.round(size * 1.08), letterSpacing: -2 * (size / 56) };
  return (
    <View style={styles.hero}>
      <Text style={styles.label}>{caption}</Text>
      <View style={styles.heroRow}>
        {onChange ? (
          <TextInput
            value={value}
            onChangeText={onChange}
            placeholder="0"
            placeholderTextColor={colors.textDim}
            keyboardType="decimal-pad"
            accessibilityLabel={caption}
            style={[styles.heroNum, num, text, { minWidth: 40, maxWidth: 280, textAlign: 'center', padding: 0, outlineWidth: 0 } as TextStyle, { width: Math.max(1, (value || '0').length) * size * 0.58 + 8 }]}
          />
        ) : (
          <Text style={[styles.heroNum, num, text]}>{value || '0'}</Text>
        )}
        <Text style={styles.heroUnit}>₴</Text>
      </View>
      {sub ? <Text style={[styles.checkSub, { textAlign: 'center' }]}>{sub}</Text> : null}
    </View>
  );
}

// ───────────── Шторка снизу ─────────────

/**
 * Шторка от top 70 с радиусом 28, затемнение 0.62, крестик и свайп вниз за шапку.
 * `footer` — закреплённая снизу кнопка.
 */
export function BottomSheet({
  visible,
  title,
  onClose,
  children,
  footer,
  scrollRef,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  scrollRef?: React.RefObject<ScrollView | null>;
}) {
  const y = useRef(new Animated.Value(900)).current;
  const fade = useRef(new Animated.Value(0)).current;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!visible) return;
    y.setValue(900);
    fade.setValue(0);
    Animated.parallel([
      Animated.timing(y, { toValue: 0, duration: 320, useNativeDriver: false }),
      Animated.timing(fade, { toValue: 1, duration: 240, useNativeDriver: false }),
    ]).start();
  }, [visible, y, fade]);

  const close = useMemo(
    () => () =>
      Animated.parallel([
        Animated.timing(y, { toValue: 900, duration: 240, useNativeDriver: false }),
        Animated.timing(fade, { toValue: 0, duration: 240, useNativeDriver: false }),
      ]).start(() => closeRef.current()),
    [y, fade],
  );

  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => y.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 110 || g.vy > 0.8) close();
          else Animated.spring(y, { toValue: 0, useNativeDriver: false, bounciness: 4 }).start();
        },
      }),
    [y, close],
  );

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={close}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.62)', opacity: fade }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Закрыть" />
      </Animated.View>
      <View style={styles.sheetWrap} pointerEvents="box-none">
      <Animated.View style={[styles.sheet, { transform: [{ translateY: y }] }]} accessibilityViewIsModal>
        <View style={styles.sheetHead} {...pan.panHandlers}>
          <View style={styles.grabber} />
          <View style={styles.sheetTitleRow}>
            <Text style={styles.sheetTitle} accessibilityRole="header" numberOfLines={2}>
              {title}
            </Text>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Закрыть" style={styles.closeBtn}>
              <CareIcon name="close" size={18} color={colors.textSecondary} strokeWidth={2.2} />
            </Pressable>
          </View>
        </View>
        <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {children}
        </ScrollView>
        {footer ? <View style={styles.sheetFoot}>{footer}</View> : null}
      </Animated.View>
      </View>
    </Modal>
  );
}

export function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.primary, pressed && { opacity: 0.85 }, disabled && { opacity: 0.45 }]}
    >
      <Text style={[styles.primaryText, num]}>{label}</Text>
    </Pressable>
  );
}

export function GhostButton({ label, onPress, color, style, icon }: { label: string; onPress: () => void; color?: string; style?: ViewStyle; icon?: CareIconName }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.ghost, pressed && { opacity: 0.75 }, style]}>
      {icon ? <CareIcon name={icon} size={16} color={color ?? colors.text} strokeWidth={2.2} /> : null}
      <Text style={[styles.ghostText, color ? { color } : null]}>{label}</Text>
    </Pressable>
  );
}

/** Количество с выбором единицы: поле и переключатель «шт | л». */
export function QtyField({ label = 'Количество', value, unit, onChange, onUnit }: { label?: string; value: string; unit: 'шт' | 'л'; onChange: (v: string) => void; onUnit: (u: 'шт' | 'л') => void }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        <Field small value={value} onChange={onChange} numeric placeholder="1" />
        <View style={styles.unitGroup} accessibilityRole="radiogroup" accessibilityLabel="Единица">
          {(['шт', 'л'] as const).map((u) => (
            <Pressable key={u} onPress={() => onUnit(u)} accessibilityRole="radio" accessibilityState={{ selected: unit === u }} style={[styles.unitPill, unit === u && styles.unitPillOn]}>
              <Text style={[styles.unitPillText, unit === u && styles.unitPillTextOn]}>{u}</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </View>
  );
}

export const FormError = ({ text }: { text?: string }) => (text ? <Text style={styles.formError}>{text}</Text> : null);

// ───────────── Нижний переключатель и «+» ─────────────

export type CarePage = 'overview' | 'expenses' | 'service';

export const PAGES: { key: CarePage; label: string }[] = [
  { key: 'overview', label: 'Обзор' },
  { key: 'expenses', label: 'Расходы' },
  { key: 'service', label: 'ТО' },
];

/** Красная «+» справа над нижней панелью; точки страниц рисует SwipePager. */
export function CareNav({ onAdd }: { onAdd: () => void }) {
  const nav = useNavInsets();
  return (
    <Pressable
      onPress={onAdd}
      accessibilityRole="button"
      accessibilityLabel="Добавить расход"
      style={({ pressed }) => [styles.fab, { bottom: nav.dashBottom }, pressed && { opacity: 0.85 }]}
    >
      <CareIcon name="plus" size={24} color="#FFFFFF" strokeWidth={2.4} />
    </Pressable>
  );
}

export const careStyles = StyleSheet.create({
  muted: { fontSize: 12, color: colors.textMuted },
  plaque: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  rowTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  rowSub: { fontSize: 12, color: colors.textMuted },
  label: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  capsTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 1.2, color: colors.textMuted },
  row2: { flexDirection: 'row', gap: 10 },
});

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  header: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  headerTitle: { fontSize: 17, fontWeight: '700', color: colors.text, paddingLeft: 8 },
  capsule: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  capsuleKm: { fontSize: 14, fontWeight: '700', color: colors.text },
  capsuleSrc: { fontSize: 11, fontWeight: '700', color: colors.textMuted },
  headerBtnText: { fontSize: 13, fontWeight: '700', color: colors.text },
  sectionHead: { marginTop: 14, marginHorizontal: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 12, letterSpacing: 1.4, fontWeight: '700', color: colors.textMuted },
  sectionLink: { fontSize: 13, fontWeight: '700', color: colors.accentSoft },
  card: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 16, gap: 12 },
  segment: { flexDirection: 'row', padding: 3, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  segmentLg: { borderRadius: 14, backgroundColor: colors.cardInner, borderColor: colors.borderStrong },
  segBtn: { height: 30, paddingHorizontal: 12, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  segBtnLg: { height: 44, borderRadius: 11 },
  unitGroup: { flexDirection: 'row', padding: 3, gap: 2, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.cardInner },
  unitPill: { minWidth: 30, paddingHorizontal: 6, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  unitPillOn: { backgroundColor: colors.text },
  unitPillText: { fontSize: 13, fontWeight: '700', color: colors.textMuted },
  unitPillTextOn: { color: colors.bg, fontWeight: '800' },
  segText: { fontSize: 13 },
  /** В ряду поля делят ширину поровну, в колонке — по высоте содержимого. */
  field: { gap: 6, flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, minHeight: 'auto' } as ViewStyle,
  label: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  box: {
    height: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.cardInner,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  boxSm: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: colors.sheet,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  input: { flex: 1, width: 0, minWidth: 0, fontSize: 17, fontWeight: '700', color: colors.text, padding: 0, outlineWidth: 0 } as TextStyle,
  inputSm: { flex: 1, width: 0, minWidth: 0, fontSize: 15, fontWeight: '700', color: colors.text, padding: 0, outlineWidth: 0 } as TextStyle,
  unit: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: colors.cardInner,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  checkTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  checkSub: { fontSize: 12, color: colors.textMuted },
  checkBox: { borderWidth: 1.5, borderColor: colors.normZone, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', gap: 2, paddingVertical: 6 },
  heroRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  heroNum: { fontWeight: '200', color: colors.text },
  heroUnit: { fontSize: 22, fontWeight: '300', color: colors.textMuted },
  sheetWrap: { ...StyleSheet.absoluteFillObject, paddingTop: 70, alignItems: 'center' },
  sheet: {
    flex: 1,
    minHeight: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.sheet,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    boxShadow: '0 -20px 60px rgba(0,0,0,0.5)',
    maxWidth: 560,
    width: '100%',
    overflow: 'hidden',
  } as ViewStyle,
  sheetHead: { paddingTop: 10, paddingHorizontal: 16, paddingBottom: 4, alignItems: 'center', gap: 10 },
  grabber: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.normZone },
  sheetTitleRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  sheetTitle: { flex: 1, fontSize: 22, fontWeight: '800', color: colors.text },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardInner,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBody: { paddingTop: 8, paddingHorizontal: 16, paddingBottom: 24, gap: 14 },
  sheetFoot: { paddingTop: 12, paddingHorizontal: 16, paddingBottom: 34, borderTopWidth: 1, borderTopColor: colors.border },
  primary: { height: 56, borderRadius: 28, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  primaryText: { fontSize: 16, fontWeight: '700', color: colors.white },
  ghost: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.cardInner,
  },
  ghostText: { fontSize: 13, fontWeight: '700', color: colors.text },
  formError: { fontSize: 12, fontWeight: '600', color: colors.accentText },
  fab: {
    position: 'absolute',
    right: 16,
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 8px 24px rgba(200,16,46,0.35)',
  } as ViewStyle,
});
