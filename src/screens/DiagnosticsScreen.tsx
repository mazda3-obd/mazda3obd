import React, { useState } from 'react';
import { XrayCar } from '../components/XrayCar';
import { images } from '../assets/images';
import { ActivityIndicator, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { SensorLogCard } from '../components/SensorLogCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';
import { Bar, BigNumber, Capsule, Panel, Screen, SubLine, Tile, Tiles, TopBar } from '../components/ui/Screen';
import { clearDtc, DTC_KIND_LABEL, DtcEntry, DtcKind, dtcSearchUrl, DtcScanResult, ecuName, ModuleStatus, scanDtc } from '../services/dtcService';
import { ECU_FIRMWARE_LIST } from '../config/udsModules';
import { EcuInfo } from '../services/obdPoller';
import { ObdTransport } from '../services/transport';
import { colors, fmt, num, sectionTitle } from '../theme';
import { confirmAction } from '../utils/confirm';
import { openUrl } from '../utils/shareFile';

type RunExclusive = <T>(fn: (t: ObdTransport, demo: boolean) => Promise<T>) => Promise<T>;

interface Props {
  /** Вкладка открыта — анимация кузова при каждом открытии. */
  active?: boolean;
  runExclusive: RunExclusive;
  /** Есть канал к ЭБУ (реальный адаптер или Демо). */
  linkReady: boolean;
  /** Напряжение из фонового опроса — пока не было сканирования. */
  voltage?: number;
  /** Блоки и прошивки, прочитанные при подключении. */
  ecus?: EcuInfo[];
}

const KIND_STYLE: Record<DtcKind, { fg: string; bg: string; border: string }> = {
  stored: { fg: colors.accentSoft, bg: colors.accentSoftBg, border: colors.accentSoftBorder },
  pending: { fg: colors.warningText, bg: colors.warningBg, border: colors.warningBorder },
  permanent: { fg: colors.textSecondary, bg: colors.cardInner, border: colors.tileBorder },
  history: { fg: colors.textMuted, bg: colors.cardInner, border: colors.tileBorder },
};
const KIND_ORDER: DtcKind[] = ['stored', 'permanent', 'pending', 'history'];

const hhmm = (ts: number) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

// ───────────── Напряжение, Check Engine, сканирование ─────────────

/** Шкала напряжения бортсети, V. */
const VOLT_SCALE = { min: 11, max: 15 };

function milState(r?: DtcScanResult) {
  if (!r) return { text: '—', color: colors.textMuted };
  if (r.milOn) return { text: 'горит', color: colors.accentText };
  return { text: 'не горит', color: colors.ok };
}

function ScanHero({
  r,
  voltage,
  scanning,
  progress,
  onScan,
  linkReady,
}: {
  r?: DtcScanResult;
  voltage?: number;
  scanning: boolean;
  progress?: string;
  onScan: () => void;
  linkReady: boolean;
}) {
  const volts = r?.voltage ?? voltage;
  const mil = milState(r);
  const mons = r?.monitors ?? [];
  /** Ответившие блоки: OBD-II (двигатель, АКПП) + UDS. */
  const answered = r ? r.ecus.length + r.modules.filter((m) => m.responded).length : undefined;
  const active = r ? r.dtcs.filter((d) => d.kind !== 'history').length : undefined;
  return (
    <>
      <BigNumber value={fmt(volts, 1)} unit="V" a11y={`Напряжение бортовой сети ${fmt(volts, 1)} вольт`} />
      <SubLine
        left="Бортовая сеть"
        right={
          <View style={styles.milRow} accessible accessibilityLabel={`Check Engine: ${r ? mil.text : 'не проверено'}`}>
            <Icon name="engine" size={16} color={r ? mil.color : colors.textMuted} />
            <Text style={styles.milText}>
              Check Engine · <Text style={{ color: mil.color }}>{mil.text}</Text>
            </Text>
          </View>
        }
      />
      <Bar
        pct={volts !== undefined ? (volts - VOLT_SCALE.min) / (VOLT_SCALE.max - VOLT_SCALE.min) : undefined}
        color={colors.ok}
        a11y={`Напряжение ${fmt(volts, 1)} вольта`}
      />
      <Pressable
        onPress={onScan}
        disabled={!linkReady || scanning}
        accessibilityRole="button"
        accessibilityState={{ disabled: !linkReady, busy: scanning }}
        style={({ pressed }) => [styles.scanBtn, pressed && { opacity: 0.85 }, (!linkReady || scanning) && { opacity: scanning ? 0.85 : 0.5 }]}
      >
        {scanning ? <ActivityIndicator color={colors.white} /> : <Icon name="search" size={18} color={colors.white} strokeWidth={2.4} />}
        <Text style={styles.scanText}>{scanning ? 'Сканирование…' : 'Сканировать блоки'}</Text>
      </Pressable>
      {scanning && progress ? (
        <Text style={[styles.muted, styles.inset]} accessibilityLiveRegion="polite">Опрос: {progress}…</Text>
      ) : r ? (
        <Text style={[styles.muted, styles.inset]}>
          {r.demo ? 'Демо · ' : ''}
          {hhmm(r.at)}
          {r.ecus.length > 0 ? ` · OBD-II ответили: ${r.ecus.map(ecuName).join(', ')}` : ''}
        </Text>
      ) : null}
      <Tiles>
        <Tile label="Ошибки" value={active !== undefined ? String(active) : undefined} color={active ? (r?.milOn ? colors.accentText : colors.warning) : undefined} />
        <Tile label="Мониторы" value={r && mons.length ? `${mons.filter((m) => m.complete).length}/${mons.length}` : undefined} />
        <Tile label="Блоки" value={answered !== undefined ? String(answered) : undefined} />
      </Tiles>
    </>
  );
}

// ───────────── Ошибки ─────────────

function DtcCard({ d }: { d: DtcEntry }) {
  const k = KIND_STYLE[d.kind];
  return (
    <View style={styles.dtc} accessible={false}>
      <View style={styles.rowBetween}>
        <View style={styles.baseline}>
          <Text style={[styles.code, num]} accessibilityLabel={`Код ${d.code.split('').join(' ')}${d.failureType ? `, тип ${d.failureType}` : ''}`}>
            {d.code}
            {d.failureType ? <Text style={styles.ftb}>-{d.failureType}</Text> : null}
          </Text>
          {d.demo ? <Text style={styles.demoTag}>[DEMO]</Text> : null}
        </View>
        <View style={[styles.badge, { backgroundColor: k.bg, borderColor: k.border }]}>
          <Text style={[styles.badgeText, { color: k.fg }]}>{DTC_KIND_LABEL[d.kind]}</Text>
        </View>
      </View>
      {d.description ? (
        <Text style={styles.desc}>{d.description}</Text>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={styles.desc}>Нет во встроенном словаре · {d.category}</Text>
          <Button label="Найти расшифровку" icon="search" small variant="ghost" onPress={() => openUrl(dtcSearchUrl(d.code))} style={{ alignSelf: 'flex-start' }} />
        </View>
      )}
      <Text style={styles.ecu}>
        {d.ecuName}
        {d.source === 'uds' ? ` · UDS, статус 0x${(d.status ?? 0).toString(16).toUpperCase().padStart(2, '0')}` : ' · OBD-II'}
      </Text>
    </View>
  );
}

function DtcList({ r }: { r?: DtcScanResult }) {
  const list = r ? [...r.dtcs].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind)) : [];
  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.rowBetween}>
        <Text style={sectionTitle} accessibilityRole="header">Активные и отложенные ошибки</Text>
        {r ? <Text style={[styles.muted, num]}>{list.length}</Text> : null}
      </View>
      {!r ? (
        <Text style={styles.empty}>Сканирование ещё не выполнялось.</Text>
      ) : list.length === 0 ? (
        <View style={styles.okRow}>
          <Icon name="check" size={20} color={colors.ok} />
          <Text style={styles.okText}>Кодов неисправностей нет</Text>
        </View>
      ) : (
        list.map((d) => <DtcCard key={`${d.kind}-${d.ecu}-${d.code}-${d.failureType ?? ""}`} d={d} />)
      )}
      {r && r.unsupported.length > 0 ? (
        <Text style={styles.muted}>Не поддерживается блоками: {r.unsupported.map((k) => DTC_KIND_LABEL[k].toLowerCase()).join(', ')}</Text>
      ) : null}
    </Card>
  );
}

// ───────────── Блоки (UDS) ─────────────

function moduleLine(m: ModuleStatus) {
  if (!m.responded) return { text: m.error ? `ошибка: ${m.error}` : 'нет ответа', color: colors.offline };
  if (m.error) return { text: m.error, color: colors.warningText };
  if (m.count === 0) return { text: 'кодов нет', color: colors.ok };
  return { text: `кодов: ${m.count}`, color: colors.warningText };
}

function ModulesCard({ r }: { r?: DtcScanResult }) {
  if (!r || r.modules.length === 0) return null;
  const answered = r.modules.filter((m) => m.responded).length;
  return (
    <Card style={{ gap: 10 }}>
      <View style={styles.rowBetween}>
        <Text style={sectionTitle} accessibilityRole="header">Блоки (UDS)</Text>
        <Text style={[styles.muted, num]}>
          {answered}/{r.modules.length}
        </Text>
      </View>
      <View>
        {r.modules.map((m) => {
          const v = moduleLine(m);
          return (
            <View key={m.tx} style={styles.monRow} accessible accessibilityLabel={`${m.name}, адрес ${m.tx}: ${v.text}`}>
              <View style={{ flexShrink: 1, gap: 1, paddingVertical: 6 }}>
                <Text style={styles.monLabel}>{m.name}</Text>
                <Text style={[styles.ecu, num]}>0x{m.tx}</Text>
              </View>
              <Text style={[styles.modState, { color: v.color }]}>{v.text}</Text>
            </View>
          );
        })}
      </View>
      <Text style={styles.muted}>
        Адреса блоков типичные для Mazda этого поколения. «Нет ответа» — блока нет на этом адресе или он спит (включите зажигание).
      </Text>
    </Card>
  );
}

// ───────────── Блоки управления и прошивки ─────────────

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'ui-monospace, SFMono-Regular, Menlo, monospace' });

/** В вебе общий шрифт задан через !important — моноширинный включается атрибутом data-mono. */
const MONO_PROPS = { dataSet: { mono: '1' } } as object;

function EcuCard({ ecus }: { ecus?: EcuInfo[] }) {
  const [open, setOpen] = useState(false);
  const list: EcuInfo[] = ecus ?? ECU_FIRMWARE_LIST.map((m) => ({ tx: m.tx, name: m.name, alive: false }));
  const alive = list.filter((m) => m.alive).length;
  return (
    <Card style={{ gap: 12 }}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={styles.rowBetween}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Блоки управления, ${list.length}, на связи ${ecus ? alive : 'нет данных'}`}
        hitSlop={8}
      >
        <Text style={sectionTitle}>Блоки управления ({list.length})</Text>
        <View style={[styles.baseline, { alignItems: 'center' }]}>
          {ecus ? <Text style={[styles.muted, num]}>{alive}/{list.length}</Text> : null}
          <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
            <Icon name="chevron" size={18} color={colors.textMuted} />
          </View>
        </View>
      </Pressable>
      {open ? (
        <View style={{ gap: 2 }}>
          {list.map((m) => (
            <View
              key={m.tx}
              style={styles.monRow}
              accessible
              accessibilityLabel={`${m.name}, адрес ${m.tx}: ${m.alive ? 'на связи' : 'нет ответа'}${m.firmware ? `, прошивка ${m.firmware}` : ''}`}
            >
              <View style={[styles.ecuDot, { backgroundColor: m.alive ? colors.ok : colors.textMuted, opacity: m.alive ? 1 : 0.4 }]} />
              <View style={{ flex: 1, minWidth: 0, gap: 1, paddingVertical: 6 }}>
                <Text style={[styles.monLabel, { fontSize: 13 }]} numberOfLines={1}>{m.name}</Text>
                <Text style={[styles.ecu, num]}>0x{m.tx}</Text>
              </View>
              <Text {...MONO_PROPS} style={[styles.firmware, { fontFamily: MONO }, !m.firmware && { color: colors.textMuted }]}>{m.firmware ?? '—'}</Text>
            </View>
          ))}
          {!ecus ? <Text style={[styles.muted, { marginTop: 8 }]}>Номера прошивок читаются один раз при подключении адаптера.</Text> : null}
        </View>
      ) : null}
    </Card>
  );
}

// ───────────── Мониторы готовности ─────────────

function Readiness({ r }: { r?: DtcScanResult }) {
  const [open, setOpen] = useState(true);
  const mons = r?.monitors ?? [];
  const done = mons.filter((m) => m.complete).length;
  return (
    <Card style={{ gap: 12 }}>
      <Pressable
        onPress={() => setOpen((o) => !o)}
        style={styles.rowBetween}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`Мониторы экологии, пройдено ${done} из ${mons.length}`}
        hitSlop={8}
      >
        <Text style={sectionTitle}>Мониторы экологии (Readiness)</Text>
        <View style={[styles.baseline, { alignItems: 'center' }]}>
          {r ? <Text style={[styles.muted, num]}>{done}/{mons.length}</Text> : null}
          <View style={{ transform: [{ rotate: open ? '180deg' : '0deg' }] }}>
            <Icon name="chevron" size={18} color={colors.textMuted} />
          </View>
        </View>
      </Pressable>
      {open &&
        (!r ? (
          <Text style={styles.empty}>Статусы появятся после сканирования.</Text>
        ) : (
          <View style={{ gap: 2 }}>
            {mons.map((m) => (
              <View key={m.key} style={styles.monRow} accessible accessibilityLabel={`${m.label}: ${m.complete ? 'пройден' : 'не пройден'}`}>
                <Text style={styles.monLabel}>{m.label}</Text>
                <View style={[styles.badge, m.complete ? { backgroundColor: colors.okBg, borderColor: colors.okBorder } : { backgroundColor: colors.warningBg, borderColor: colors.warningBorder }]}>
                  <Text style={[styles.badgeText, { color: m.complete ? colors.ok : colors.warningText }]}>{m.complete ? 'Пройден' : 'Не пройден'}</Text>
                </View>
              </View>
            ))}
            {mons.some((m) => !m.complete) ? (
              <Text style={[styles.muted, { marginTop: 8 }]}>
                Непройденные мониторы завершаются сами за 1–3 обычные поездки (город + трасса). После сброса ошибок все мониторы обнуляются.
              </Text>
            ) : null}
          </View>
        ))}
    </Card>
  );
}

// ───────────── Экран ─────────────

export function DiagnosticsScreen({ runExclusive, linkReady, voltage, ecus, active = true }: Props) {
  const [result, setResult] = useState<DtcScanResult>();
  const [busy, setBusy] = useState<'scan' | 'clear' | undefined>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [progress, setProgress] = useState<string>();

  const scan = async () => {
    setBusy('scan');
    setError(undefined);
    setNotice(undefined);
    try {
      setResult(await runExclusive((t, demo) => scanDtc(t, { demo, onProgress: setProgress })));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
      setProgress(undefined);
    }
  };

  const clear = async () => {
    setBusy('clear');
    setError(undefined);
    setNotice(undefined);
    try {
      const next = await runExclusive(async (t, demo) => {
        const ok = await clearDtc(t);
        setNotice(`Ошибки сброшены (${ok.map(ecuName).join(', ')})`);
        return scanDtc(t, { demo, onProgress: setProgress }); // повторное сканирование 0101 / 03 / 07 + блоки
      });
      setResult(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(undefined);
      setProgress(undefined);
    }
  };

  const confirmClear = () =>
    confirmAction(
      'Сбросить ошибки?',
      'Зажигание должно быть включено, двигатель заглушен. Вы уверены, что хотите сбросить ошибки и погасить Check Engine?',
      'Сбросить',
      () => void clear(),
    );

  return (
    <Screen>
      <TopBar title="Диагностика" right={<Capsule label="OBD-II" textStyle={{ color: colors.textSecondary }} />} />
      <XrayCar active={active} under={images.carWiring} glow={{ color: '#F5C446', opacity: 0.1 }} a11y="Mazda 3 в разрезе с подсвеченной проводкой и блоками" />
      <ScanHero r={result} voltage={voltage} scanning={busy === 'scan'} progress={progress} onScan={() => void scan()} linkReady={linkReady && !busy} />
      {!linkReady ? (
        <View style={styles.hint}>
          <Icon name="alert" size={18} color={colors.warningText} />
          <Text style={styles.hintText}>Подключите адаптер на вкладке «Приборка» или включите Демо.</Text>
        </View>
      ) : null}
      {error ? (
        <View style={[styles.hint, { backgroundColor: colors.accentSoftBg, borderColor: colors.accentSoftBorder }]}>
          <Icon name="warning" size={18} color={colors.accentSoft} />
          <Text style={[styles.hintText, { color: colors.accentSoft }]}>{error}</Text>
        </View>
      ) : null}
      {notice ? (
        <View style={[styles.hint, { backgroundColor: colors.okBg, borderColor: colors.okBorder }]}>
          <Icon name="check" size={18} color={colors.ok} />
          <Text style={[styles.hintText, { color: colors.text }]}>{notice}</Text>
        </View>
      ) : null}

      <View style={{ height: 8 }} />
      <DtcList r={result} />
      <Readiness r={result} />
      <ModulesCard r={result} />
      <EcuCard ecus={ecus} />

      <Panel>
        <Pressable
          onPress={confirmClear}
          disabled={!linkReady || !!busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: !linkReady || !!busy, busy: busy === 'clear' }}
          style={({ pressed }) => [styles.clearBtn, pressed && { opacity: 0.8 }, (!linkReady || !!busy) && { opacity: 0.55 }]}
        >
          {busy === 'clear' ? <ActivityIndicator size="small" color={colors.accentSoft} /> : null}
          <Text style={styles.clearText}>{busy === 'clear' ? 'Сброс…' : 'Сбросить ошибки (Clear DTC)'}</Text>
        </Pressable>
        <Text style={styles.foot}>
          Сброс (Mode 04) стирает коды, стоп-кадры и результаты мониторов. Если неисправность не устранена, Check Engine загорится снова. Постоянные
          (permanent) коды сбросом не удаляются — блок снимает их сам после успешной проверки. Коды ABS, AWD, кузова и других блоков
          (UDS) этой кнопкой не стираются.
        </Text>
      </Panel>

      <SensorLogCard runExclusive={runExclusive} linkReady={linkReady && !busy} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  inset: { marginHorizontal: 8 },
  empty: { fontSize: 14, lineHeight: 20, color: colors.textSecondary },
  milRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 0 },
  milText: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  scanBtn: {
    marginTop: 14,
    marginHorizontal: 8,
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: 28,
    backgroundColor: colors.accent,
  },
  scanText: { fontSize: 16, fontWeight: '700', color: colors.white },
  clearBtn: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.accentSoftBorder,
    backgroundColor: 'rgba(200,16,46,0.08)',
  },
  clearText: { fontSize: 15, fontWeight: '700', color: colors.accentSoft },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  muted: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: colors.textMuted },
  unit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },

  dtc: { gap: 6, padding: 14, borderRadius: 16, backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.tileBorder },
  code: { fontSize: 22, fontWeight: '800', color: colors.text, letterSpacing: 0.5 },
  demoTag: { fontSize: 11, fontWeight: '800', color: colors.warningText },
  desc: { fontSize: 14, lineHeight: 19, fontWeight: '500', color: colors.textSecondary },
  ecu: { fontSize: 11, fontWeight: '600', color: colors.textMuted },
  ftb: { fontSize: 15, fontWeight: '700', color: colors.textMuted },
  modState: { fontSize: 13, fontWeight: '700' },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10, borderWidth: 1 },
  badgeText: { fontSize: 12, fontWeight: '700' },

  okRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  okText: { fontSize: 14, fontWeight: '600', color: colors.textSecondary },

  monRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40, borderBottomWidth: 1, borderBottomColor: colors.border },
  ecuDot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  firmware: { marginLeft: 10, flexShrink: 0, fontSize: 12, fontWeight: '600', color: colors.text },
  monLabel: { fontSize: 14, fontWeight: '500', color: colors.text, flexShrink: 1 },

  hint: { marginHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.warningBorder, backgroundColor: colors.warningBg },
  hintText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.warningText },
  foot: { fontSize: 12, lineHeight: 18, color: colors.textMuted },
});
