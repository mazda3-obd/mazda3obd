import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SensorLogCard } from '../components/SensorLogCard';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { Icon } from '../components/ui/Icon';
import { ScreenHeader } from '../components/ui/ScreenHeader';
import { clearDtc, DTC_KIND_LABEL, DtcEntry, DtcKind, dtcSearchUrl, DtcScanResult, ecuName, ModuleStatus, scanDtc } from '../services/dtcService';
import { ObdTransport } from '../services/transport';
import { colors, fmt, num, sectionTitle, space } from '../theme';
import { confirmAction } from '../utils/confirm';
import { openUrl } from '../utils/shareFile';

type RunExclusive = <T>(fn: (t: ObdTransport, demo: boolean) => Promise<T>) => Promise<T>;

interface Props {
  runExclusive: RunExclusive;
  /** Есть канал к ЭБУ (реальный адаптер или Демо). */
  linkReady: boolean;
  /** Напряжение из фонового опроса — пока не было сканирования. */
  voltage?: number;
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

// ───────────── Статус MIL ─────────────

function milView(r?: DtcScanResult) {
  if (!r) return { color: colors.offline, bg: colors.cardInner, border: colors.border, title: 'Не проверено', sub: 'Нажмите «Сканировать блоки»' };
  if (r.milOn)
    return { color: colors.accentText, bg: colors.accentSoftBg, border: colors.accentSoftBorder, title: 'Check Engine активен', sub: `Подтверждённых ошибок: ${r.storedCount}` };
  const obdOther = r.dtcs.filter((d) => d.source === 'obd' && d.kind !== 'stored').length;
  const udsActive = r.dtcs.filter((d) => d.source === 'uds' && d.kind !== 'history').length;
  const udsHistory = r.dtcs.filter((d) => d.source === 'uds' && d.kind === 'history').length;
  if (obdOther + udsActive > 0) {
    const parts = [obdOther > 0 && `неподтверждённых: ${obdOther}`, udsActive > 0 && `в других блоках: ${udsActive}`].filter(Boolean);
    return { color: colors.warning, bg: colors.warningBg, border: colors.warningBorder, title: 'Check Engine не горит', sub: `Есть коды — ${parts.join(', ')}` };
  }
  return {
    color: colors.ok,
    bg: colors.okBg,
    border: colors.okBorder,
    title: 'Ошибок нет',
    sub: udsHistory > 0 ? `Check Engine не горит · в памяти блоков: ${udsHistory}` : 'Check Engine не горит',
  };
}

function StatusCard({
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
  const v = milView(r);
  const volts = r?.voltage ?? voltage;
  return (
    <Card style={{ gap: 14 }}>
      <View style={styles.rowBetween}>
        <Text style={sectionTitle} accessibilityRole="header">Check Engine (MIL)</Text>
        {r ? <Text style={[styles.muted, num]}>{r.demo ? 'Демо · ' : ''}{hhmm(r.at)}</Text> : null}
      </View>
      <View style={[styles.mil, { backgroundColor: v.bg, borderColor: v.border }]} accessible accessibilityLabel={`${v.title}. ${v.sub}`}>
        <View style={[styles.milIcon, { borderColor: v.color }]}>
          <Icon name="engine" size={26} color={v.color} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[styles.milTitle, { color: v.color }]}>{v.title}</Text>
          <Text style={styles.milSub}>{v.sub}</Text>
        </View>
      </View>
      <View style={styles.rowBetween}>
        <View accessible accessibilityLabel={`Напряжение бортовой сети ${fmt(volts, 1)} вольт`} style={{ gap: 2 }}>
          <Text style={styles.muted}>Бортовая сеть</Text>
          <View style={styles.baseline}>
            <Icon name="bolt" size={14} color={colors.textMuted} />
            <Text style={[styles.volt, num]}>{fmt(volts, 1)}</Text>
            <Text style={styles.unit}>V</Text>
          </View>
        </View>
        <Button label={scanning ? 'Сканирование…' : 'Сканировать блоки'} variant="primary" icon="search" busy={scanning} disabled={!linkReady} onPress={onScan} />
      </View>
      {scanning && progress ? (
        <Text style={styles.muted} accessibilityLiveRegion="polite">Опрос: {progress}…</Text>
      ) : r && r.ecus.length > 0 ? (
        <Text style={styles.muted}>OBD-II ответили: {r.ecus.map(ecuName).join(', ')}</Text>
      ) : null}
    </Card>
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
        <Text style={styles.muted}>Сканирование ещё не выполнялось.</Text>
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
          <Text style={styles.muted}>Статусы появятся после сканирования.</Text>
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

export function DiagnosticsScreen({ runExclusive, linkReady, voltage }: Props) {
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
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <ScreenHeader title="Диагностика" subtitle="OBD-II · коды ошибок и готовность" />
      <View style={{ gap: space.gap }}>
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

        <StatusCard r={result} voltage={voltage} scanning={!!busy} progress={progress} onScan={() => void scan()} linkReady={linkReady && !busy} />
        <DtcList r={result} />
        <ModulesCard r={result} />
        <Readiness r={result} />

        <Button
          label={busy === 'clear' ? 'Сброс…' : 'Сбросить ошибки (Clear DTC)'}
          variant="danger"
          busy={busy === 'clear'}
          disabled={!linkReady || !!busy}
          onPress={confirmClear}
        />
        <Text style={styles.foot}>
          Сброс (Mode 04) стирает коды, стоп-кадры и результаты мониторов. Если неисправность не устранена, Check Engine загорится снова. Постоянные
          (permanent) коды сбросом не удаляются — блок снимает их сам после успешной проверки. Коды ABS, AWD, кузова и других блоков
          (UDS) этой кнопкой не стираются.
        </Text>

        <SensorLogCard runExclusive={runExclusive} linkReady={linkReady && !busy} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.screen, paddingBottom: 24 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  muted: { fontSize: 12, lineHeight: 17, fontWeight: '500', color: colors.textMuted },
  unit: { fontSize: 12, fontWeight: '600', color: colors.textMuted },
  volt: { fontSize: 22, fontWeight: '800', color: colors.text },

  mil: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, borderWidth: 1 },
  milIcon: { width: 48, height: 48, borderRadius: 24, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  milTitle: { fontSize: 18, fontWeight: '800' },
  milSub: { fontSize: 13, fontWeight: '500', color: colors.textSecondary },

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
  monLabel: { fontSize: 14, fontWeight: '500', color: colors.text, flexShrink: 1 },

  hint: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.warningBorder, backgroundColor: colors.warningBg },
  hintText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '500', color: colors.warningText },
  foot: { fontSize: 12, lineHeight: 17, color: colors.textMuted },
});
