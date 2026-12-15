import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  FlatList,
  Image,
  Modal,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Reanimated, { Easing as REasing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { images } from '../assets/images';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { FuelTank } from '../components/FuelTank';
import { Glow, Panel, Screen, SectionTitle, SubLine, Tile, Tiles, TopBar, useNavInsets } from '../components/ui/Screen';
import { FUEL_TANK_LITERS, LIMITS } from '../config/mazdaPids';
import { ObdSnapshot } from '../services/obdPoller';
import { activeCostUah, avgL100, startOfMonth, summarize, TRIP_RULES, TripRecord, TripSummary, useTripStore } from '../store/tripStore';
import { colors, fmt, NAV, num, space } from '../theme';
import { confirmAction } from '../utils/confirm';
import { fmtDuration, fmtNum, fmtTripDate, fmtUah, monthName } from '../utils/format';
import { shareTextFile } from '../utils/shareFile';
import { tripsToCsv } from '../utils/tripCsv';
import { rangeKm } from './MainScreen';

interface Props {
  snapshot: ObdSnapshot;
  /** Вкладка открыта — при каждом открытии машина въезжает заново. */
  active?: boolean;
  onResetTrip: () => void;
  onResetAll: () => void;
}

const tripsWord = (n: number) => {
  const d = n % 10;
  const dd = n % 100;
  if (d === 1 && dd !== 11) return 'поездка';
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return 'поездки';
  return 'поездок';
};

const hhmm = (ts: number) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// ───────────── Цена топлива ─────────────

function PriceCapsule() {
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
    <View style={[styles.price, focused && { borderColor: colors.accentText }]}>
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
        accessibilityLabel="Цена топлива, гривен за литр, изменить"
      />
      <Text style={styles.priceUnit}>грн/л</Text>
    </View>
  );
}

// ───────────── Журнал: карточки ─────────────

function ActiveTripCard() {
  const active = useTripStore((s) => s.active);
  const price = useTripStore((s) => s.fuelPriceUah);
  const finishTrip = useTripStore((s) => s.finishTrip);
  const [now, setNow] = useState(Date.now());
  const [notice, setNotice] = useState<string>();
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.25, duration: 700, useNativeDriver: false }),
        Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => {
      clearInterval(id);
      loop.stop();
    };
  }, [active, pulse]);

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(undefined), 4000);
    return () => clearTimeout(id);
  }, [notice]);

  const finish = () => {
    const r = finishTrip();
    setNotice(r ? `Поездка сохранена: ${fmtNum(r.distanceKm, 1)} км, ${fmtUah(r.costUah)}` : `Короче ${TRIP_RULES.minDistanceKm} км — не сохранена`);
  };

  if (!active) {
    return (
      <View style={styles.idle}>
        <View style={[styles.dot, { backgroundColor: colors.offline }]} />
        <Text style={styles.idleText}>{notice ?? 'Поездка начнётся автоматически после запуска двигателя'}</Text>
      </View>
    );
  }

  const cost = activeCostUah(active, price);
  const avg = avgL100(active.fuelUsedLiters, active.distanceKm);
  return (
    <View style={styles.live} accessibilityLiveRegion="polite">
      <View style={styles.liveHead}>
        <View style={styles.liveTitleRow}>
          <Animated.View style={[styles.liveDot, { opacity: pulse }]} />
          <Text style={styles.liveTitle}>ИДЁТ ПОЕЗДКА</Text>
        </View>
        <Text style={[styles.liveTime, num]}>
          с {hhmm(active.startTime)} · {fmtDuration((now - active.startTime) / 1000)}
        </Text>
      </View>
      <View style={styles.liveCostRow} accessible accessibilityLabel={`Стоимость поездки ${fmtNum(cost, 2)} гривен`}>
        <Text style={[styles.liveCost, num]}>{fmtNum(cost, 2)}</Text>
        <Text style={styles.liveCur}>₴</Text>
      </View>
      <View style={styles.liveTiles}>
        <LiveTile label="Пробег, км" value={fmtNum(active.distanceKm, 1)} />
        <LiveTile label="Топливо, л" value={fmtNum(active.fuelUsedLiters, 2)} />
        <LiveTile label="Л/100 км" value={fmtNum(avg, 1)} />
      </View>
      <View style={styles.liveFoot}>
        <Text style={[styles.foot, { flex: 1 }]}>
          {active.demo
            ? 'Демо-поездка — в журнал не сохраняется'
            : `Сохранится в журнал через ${TRIP_RULES.stopHoldMs / 1000} с после остановки двигателя`}
        </Text>
        <Button label="Завершить" small variant="ghost" onPress={finish} a11y="Завершить поездку сейчас и сохранить в журнал" />
      </View>
    </View>
  );
}

const LiveTile = ({ label, value }: { label: string; value: string }) => (
  <View style={styles.liveTile} accessible accessibilityLabel={`${label}: ${value}`}>
    <Text style={styles.liveTileLabel}>{label}</Text>
    <Text style={[styles.liveTileValue, num]} numberOfLines={1}>{value}</Text>
  </View>
);

function SummaryCol({ title, s }: { title: string; s: TripSummary }) {
  return (
    <View
      style={styles.sumCol}
      accessible
      accessibilityLabel={`${title}: ${fmtNum(s.costUah, 2)} гривен, ${fmtNum(s.distanceKm, 1)} километров, ${fmtNum(s.fuelLiters, 1)} литров, средний ${fmtNum(s.avgL100, 1)}, поездок ${s.count}`}
    >
      <SectionTitle>{title}</SectionTitle>
      <Text style={[styles.sumMoney, num]} numberOfLines={1}>
        {fmtUah(s.costUah, s.costUah >= 1000 ? 0 : 2)}
      </Text>
      <View style={{ gap: 4 }}>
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

function Stat({ value, unit, label, warn }: { value: string; unit: string; label: string; warn?: boolean }) {
  const empty = value === '—';
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, num, empty && { color: colors.textDim }, warn && { color: colors.warning }]} numberOfLines={1}>
        {value} <Text style={styles.statUnit}>{unit}</Text>
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function TripCard({ t }: { t: TripRecord }) {
  const hotAtf = (t.maxTransmissionTempC ?? 0) > LIMITS.atf.hotAbove;
  return (
    <View style={styles.trip}>
      <View style={styles.tripHead}>
        <View style={{ gap: 4, flexShrink: 1 }}>
          <Text style={[styles.tripDate, num]}>{fmtTripDate(t.startTime, t.endTime)}</Text>
          <Text style={[styles.tripSub, num]}>
            {fmtNum(t.distanceKm, 1)} км · {fmtDuration(t.durationSec)} · {fmtNum(t.fuelUsedLiters, 2)} л
          </Text>
        </View>
        <Text style={[styles.tripCost, num]}>{fmtUah(t.costUah)}</Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.stats}>
        <Stat value={fmtNum(t.avgConsumptionL100km, 1)} unit="л/100" label="Средний" />
        <Stat value={fmtNum(t.maxSpeedKmh, 0)} unit="км/ч" label="Макс. скорость" />
        <Stat value={fmtNum(t.maxTransmissionTempC, 0)} unit="°C" label="Макс. АКПП" warn={hotAtf} />
        <Stat value={fmtNum(t.maxAwdRearPercent, 0)} unit="%" label="Макс. AWD" />
      </View>
    </View>
  );
}

/** Сброс счётчиков расхода (средний за поездку и общий — из него считается запас хода). */
function FuelCounters({ onResetTrip, onResetAll }: Pick<Props, 'onResetTrip' | 'onResetAll'>) {
  const confirmAll = () => confirmAction('Сбросить всё?', 'Будут обнулены поездка и накопительный средний расход.', 'Сбросить', onResetAll);
  return (
    <Panel>
      <SectionTitle>Счётчики расхода</SectionTitle>
      <Text style={styles.foot}>Общий средний расход используется для запаса хода. Журнал поездок сброс не затрагивает.</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Сбросить поездку" onPress={onResetTrip} style={styles.roundBtn} />
        <Button label="Сбросить всё" variant="danger" onPress={confirmAll} style={styles.roundBtn} a11y="Сбросить поездку и общий средний расход" />
      </View>
    </Panel>
  );
}

// ───────────── Журнал — шторка ─────────────

const EASE = Easing.bezier(0.2, 0.8, 0.2, 1);

function JournalSheet({ open, onClose, ...counters }: { open: boolean; onClose: () => void } & Pick<Props, 'onResetTrip' | 'onResetAll'>) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const history = useTripStore((s) => s.history);
  const clearHistory = useTripStore((s) => s.clearHistory);
  const [exportError, setExportError] = useState<string>();
  const [mounted, setMounted] = useState(open);
  /** 0 — открыта, 1 — спрятана (translateY 105 %). */
  const pos = useRef(new Animated.Value(1)).current;
  /** Верх шторки — 64 pt от верха экрана (на iPhone с «чёлкой» — под статус-баром). */
  const sheetH = height - Math.max(64, insets.top + 17);

  const month = useMemo(() => summarize(history, startOfMonth()), [history]);
  const total = useMemo(() => summarize(history), [history]);

  useEffect(() => {
    if (open) {
      setMounted(true);
      pos.setValue(1);
      Animated.timing(pos, { toValue: 0, duration: 380, easing: EASE, useNativeDriver: false }).start();
    } else if (mounted) {
      Animated.timing(pos, { toValue: 1, duration: 300, easing: EASE, useNativeDriver: false }).start(({ finished }) => finished && setMounted(false));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Свайп вниз за ручку и шапку шторки.
  const pan = useMemo(
    () =>
      PanResponder.create({
        // Шапка берёт жест сразу (кнопка ⌄ внутри перехватывает свои нажатия сама).
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_, g) => pos.setValue(Math.max(0, g.dy) / (sheetH * 1.05)),
        onPanResponderRelease: (_, g) => {
          if (g.dy > 110 || g.vy > 0.8) onClose();
          else Animated.timing(pos, { toValue: 0, duration: 220, easing: EASE, useNativeDriver: false }).start();
        },
        onPanResponderTerminate: () => Animated.timing(pos, { toValue: 0, duration: 220, easing: EASE, useNativeDriver: false }).start(),
      }),
    [pos, sheetH, onClose],
  );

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

  if (!mounted) return null;

  const header = (
    <View style={{ gap: 12, paddingBottom: 12 }}>
      <ActiveTripCard />
      <Panel style={styles.summary}>
        <SummaryCol title={monthName()} s={month} />
        <SummaryCol title="За всё время" s={total} />
      </Panel>
      <View style={styles.histHead}>
        <SectionTitle>История · {history.length}</SectionTitle>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Pressable
            onPress={() => void exportCsv()}
            disabled={history.length === 0}
            accessibilityRole="button"
            style={({ pressed }) => [styles.pill, pressed && { opacity: 0.75 }, history.length === 0 && { opacity: 0.45 }]}
          >
            <Text style={styles.pillText}>Экспорт CSV</Text>
          </Pressable>
          <Pressable
            onPress={confirmClear}
            disabled={history.length === 0}
            accessibilityRole="button"
            accessibilityLabel="Очистить историю"
            style={({ pressed }) => [styles.pill, styles.pillDanger, pressed && { opacity: 0.75 }, history.length === 0 && { opacity: 0.45 }]}
          >
            <Text style={[styles.pillText, { color: colors.accentSoft }]}>Очистить</Text>
          </Pressable>
        </View>
      </View>
      {exportError ? <Text style={[styles.foot, { color: colors.accentText }]}>{exportError}</Text> : null}
    </View>
  );

  const footer = (
    <View style={{ gap: 16, paddingTop: 16 }}>
      <Text style={[styles.foot, { marginHorizontal: 4 }]}>
        Запись начинается сама, когда двигатель работает дольше {TRIP_RULES.startHoldMs / 1000} секунд, и сохраняется через {TRIP_RULES.stopHoldMs / 1000}{' '}
        секунд после остановки. Поездки короче {TRIP_RULES.minDistanceKm} км (прогрев на месте) в журнал не попадают.
      </Text>
      <FuelCounters {...counters} />
    </View>
  );

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, styles.dim, { opacity: pos.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Закрыть журнал" />
      </Animated.View>
      <Animated.View
        style={[styles.sheet, { height: sheetH, transform: [{ translateY: pos.interpolate({ inputRange: [0, 1], outputRange: [0, sheetH * 1.05] }) }] }]}
        accessibilityViewIsModal
        accessibilityLabel="Журнал поездок"
      >
        <View style={styles.sheetHead} {...pan.panHandlers}>
          <View style={styles.handle} />
          <View style={styles.sheetTitleRow}>
            <Text style={styles.sheetTitle} accessibilityRole="header">Журнал поездок</Text>
            <Pressable onPress={onClose} style={styles.closeBtn} accessibilityRole="button" accessibilityLabel="Свернуть журнал" hitSlop={6}>
              <Icon name="chevron" size={18} color={colors.textSecondary} strokeWidth={2.4} />
            </Pressable>
          </View>
        </View>
        <FlatList
          data={history}
          keyExtractor={(t) => t.id}
          renderItem={({ item }) => <TripCard t={item} />}
          ItemSeparatorComponent={() => <View style={{ height: 12 }} />}
          ListHeaderComponent={header}
          ListFooterComponent={footer}
          contentContainerStyle={{ paddingHorizontal: space.screen, paddingTop: 6, paddingBottom: insets.bottom + 40 }}
          showsVerticalScrollIndicator={false}
          initialNumToRender={8}
        />
      </Animated.View>
    </Modal>
  );
}

// ───────────── Машина: въезд ─────────────

const DRIVE_EASE = REasing.bezier(0.22, 0.8, 0.3, 1);

/** Задняя часть машины; при каждом открытии вкладки въезжает справа и плавно тормозит (без отскока). */
function CarArt({ active, k }: { active: boolean; k: number }) {
  const reduce = useReducedMotion();
  const x = useSharedValue(reduce ? 0 : 460 * k);
  useEffect(() => {
    if (!active) return;
    if (reduce) {
      x.value = 0;
      return;
    }
    x.value = 460 * k;
    x.value = withDelay(200, withTiming(0, { duration: 1600, easing: DRIVE_EASE }));
  }, [active, reduce, k, x]);
  const drive = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  // Координаты макета (экран 390): машина left −178, свечения −120 / −40; контейнер начинается на 16.
  return (
    <View style={[styles.art, { height: 199 * k }]} pointerEvents="none">
      <Glow left={-136 * k} top={-40 * k} width={600 * k} height={300 * k} color="#3A3A44" opacity={0.55} />
      <Glow left={-56 * k} top={236 * k} width={460 * k} height={28 * k} color="#000000" opacity={0.9} />
      <Reanimated.View style={[{ position: 'absolute', left: -194 * k, top: 0, width: 547.2 * k, height: 198.72 * k }, drive]}>
        <Image source={images.carSide} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityLabel="Mazda 3, задняя часть" />
      </Reanimated.View>
    </View>
  );
}

// ───────────── Экран ─────────────

/** Поездки: топливо в баке, запас хода, стоимость до полного; журнал выезжает снизу. */
export function TripsScreen({ snapshot, active = true, onResetTrip, onResetAll }: Props) {
  const { width } = useWindowDimensions();
  const nav = useNavInsets();
  const history = useTripStore((s) => s.history);
  const price = useTripStore((s) => s.fuelPriceUah);
  const [open, setOpen] = useState(false);
  const month = useMemo(() => summarize(history, startOfMonth()), [history]);

  const fuel = snapshot.fuel;
  const liters = fuel.levelL;
  const pct = fuel.levelPct;
  const range = rangeKm(fuel);
  const toFull = liters !== undefined ? Math.round((Math.max(0, FUEL_TANK_LITERS - liters) * price) / 10) * 10 : undefined;
  const k = Math.min(1.15, width / 390);

  return (
    <View style={{ flex: 1 }}>
      {/* Низ машины на 29 pt выше нижней панели, как в макете. */}
      <Screen bottom={nav.tabBottom + NAV.tabH + 29}>
        <TopBar title="Поездки" right={<PriceCapsule />} />
        <View style={{ marginTop: 2 }}>
          <FuelTank pct={pct} liters={liters} />
        </View>
        <SubLine left="Топливо в баке" right={<Text style={[styles.ofTank, num]}>из {FUEL_TANK_LITERS} л</Text>} />
        <Tiles style={{ marginTop: 2 }}>
          <Tile label="Запас хода" value={range !== undefined ? `≈ ${fmtNum(range, 0)} км` : undefined} a11y={`Запас хода: ${range !== undefined ? `около ${fmtNum(range, 0)} километров` : 'нет данных'}`} />
          <Tile label="До полного" value={toFull !== undefined ? `≈ ${fmtNum(toFull, 0)} ₴` : undefined} />
          <Tile label="Средний" value={fuel.total.avgL100 !== undefined ? fmt(fuel.total.avgL100, 1) : undefined} unit="л/100" />
        </Tiles>
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={`Журнал поездок. ${monthName()}: ${month.count} ${tripsWord(month.count)}, ${fmtNum(month.costUah, 2)} гривен`}
          style={({ pressed }) => [styles.journalBtn, pressed && { opacity: 0.8 }]}
        >
          <Icon name="route" size={20} color={colors.accentText} />
          <View style={{ flex: 1, minWidth: 0, gap: 1 }}>
            <Text style={styles.journalTitle}>Журнал поездок</Text>
            <Text style={[styles.journalSub, num]} numberOfLines={1}>
              {monthName()} · {month.count} {tripsWord(month.count)} · {fmtUah(month.costUah)}
            </Text>
          </View>
          <View style={styles.journalArrow}>
            <Icon name="chevronUp" size={16} color={colors.textSecondary} strokeWidth={2.4} />
          </View>
        </Pressable>
        <CarArt active={active} k={k} />
      </Screen>
      <JournalSheet open={open} onClose={() => setOpen(false)} onResetTrip={onResetTrip} onResetAll={onResetAll} />
    </View>
  );
}

const styles = StyleSheet.create({
  price: {
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  priceInput: { width: 50, fontSize: 15, fontWeight: '700', color: colors.text, textAlign: 'right', padding: 0, outlineWidth: 0 },
  priceUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },

  journalBtn: {
    marginTop: 8,
    marginHorizontal: 8,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 16,
    paddingRight: 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: colors.card,
  },
  journalTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
  journalSub: { fontSize: 12, fontWeight: '500', color: colors.textMuted },
  ofTank: { fontSize: 16, lineHeight: 24, fontWeight: '400', color: colors.textDim },
  journalArrow: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.track, alignItems: 'center', justifyContent: 'center' },
  art: { marginTop: 'auto', zIndex: -1 },

  dim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    backgroundColor: colors.sheet,
    borderTopWidth: 1,
    borderColor: colors.borderStrong,
    boxShadow: '0 -20px 60px rgba(0,0,0,0.5)',
  } as object,
  sheetHead: { paddingTop: 10, paddingHorizontal: space.screen, paddingBottom: 6, alignItems: 'center', gap: 10 },
  handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: colors.normZone },
  sheetTitleRow: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 22, lineHeight: 28, fontWeight: '800', letterSpacing: -0.3, color: colors.text },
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

  idle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  idleText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  dot: { width: 8, height: 8, borderRadius: 4 },

  live: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: 'rgba(200,16,46,0.55)', paddingVertical: 16, paddingHorizontal: 18, gap: 12 },
  liveHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  liveTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accentText },
  liveTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 1.4, color: colors.accentSoft },
  liveTime: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  liveCostRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  liveCost: { fontSize: 48, lineHeight: 52, fontWeight: '300', letterSpacing: -1.5, color: colors.text },
  liveCur: { fontSize: 18, fontWeight: '400', color: colors.textMuted },
  liveTiles: { flexDirection: 'row', gap: 8 },
  liveTile: { flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.cardInner, gap: 4 },
  liveTileLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  liveTileValue: { fontSize: 16, fontWeight: '700', color: colors.text },
  liveFoot: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  summary: { flexDirection: 'row', gap: 20, paddingVertical: 18, paddingHorizontal: 18 },
  sumCol: { flex: 1, minWidth: 0, gap: 6 },
  sumMoney: { fontSize: 30, lineHeight: 36, fontWeight: '300', letterSpacing: -1, color: colors.text },
  sumRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  sumKey: { fontSize: 13, color: colors.textMuted },
  sumVal: { fontSize: 13, fontWeight: '600', color: colors.text },

  histHead: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  pill: { height: 44, paddingHorizontal: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.card, alignItems: 'center', justifyContent: 'center' },
  pillDanger: { borderColor: colors.accentSoftBorder, backgroundColor: 'transparent' },
  pillText: { fontSize: 13, fontWeight: '700', color: colors.text },

  trip: { borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingVertical: 16, paddingHorizontal: 18, gap: 14 },
  tripHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  tripDate: { fontSize: 16, fontWeight: '700', color: colors.text },
  tripSub: { fontSize: 13, color: colors.textMuted },
  tripCost: { fontSize: 22, lineHeight: 24, fontWeight: '300', color: colors.text },
  divider: { height: 1, backgroundColor: colors.track },
  stats: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14, columnGap: 12 },
  stat: { width: '47%', flexGrow: 1, gap: 2 },
  statValue: { fontSize: 20, lineHeight: 24, fontWeight: '700', color: colors.text },
  statUnit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  statLabel: { fontSize: 12, color: colors.textMuted },

  foot: { fontSize: 12, lineHeight: 18, color: colors.textMuted },
  roundBtn: { flex: 1, borderRadius: 22 },
});
