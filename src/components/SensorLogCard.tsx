import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { MODULE_SCAN_TITLE, QUICK_TESTS, QuickTestId, runModuleScan, runQuickTest, runSensorSurvey, SENSOR_LOG_KEY, SurveyReport, surveyToText } from '../services/sensorSurvey';
import { ObdTransport } from '../services/transport';
import { colors, num } from '../theme';
import { shareTextFile } from '../utils/shareFile';
import { storage } from '../utils/storage';
import { Panel, SectionTitle } from './ui/Screen';

type TestKind = QuickTestId | 'modules';
const testTitle = (k: TestKind) => (k === 'modules' ? MODULE_SCAN_TITLE : QUICK_TESTS[k].title);

interface SavedLog {
  text: string;
  startedAt: number;
  demo: boolean;
  ok: number;
  total: number;
  alive: string[];
  /** Быстрый тест блока; нет — общий тест. */
  test?: TestKind;
}

const QUICK_IDS = Object.keys(QUICK_TESTS) as QuickTestId[];

const stamp = (ts: number) => {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

/**
 * ВРЕМЕННО: журнал датчиков. Один обход всех PID на чтение → текстовый отчёт для анализа.
 * Последний журнал хранится в браузере, пока не записан новый.
 */
export function SensorLogCard({
  runExclusive,
  linkReady,
}: {
  runExclusive: <T>(fn: (t: ObdTransport, demo: boolean) => Promise<T>) => Promise<T>;
  linkReady: boolean;
}) {
  const [saved, setSaved] = useState<SavedLog>();
  const [busy, setBusy] = useState<'all' | TestKind | false>(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string }>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    storage.getItem(SENSOR_LOG_KEY).then((raw) => {
      try {
        if (raw) setSaved(JSON.parse(raw) as SavedLog);
      } catch {
        // повреждённая запись — просто нет журнала
      }
    });
  }, []);

  const record = async (kind: 'all' | TestKind) => {
    setBusy(kind);
    setError(undefined);
    setProgress(undefined);
    try {
      const onProgress = (done: number, total: number, label: string) => setProgress({ done, total, label });
      const r: SurveyReport = await runExclusive((t, demo) =>
        kind === 'all'
          ? runSensorSurvey(t, { demo, onProgress })
          : kind === 'modules'
            ? runModuleScan(t, { demo, onProgress })
            : runQuickTest(t, kind, { demo, onProgress }),
      );
      const uds = r.entries.filter((e) => e.section !== 'adapter');
      const log: SavedLog = {
        text: surveyToText(r),
        startedAt: r.startedAt,
        demo: r.demo,
        ok: uds.filter((e) => e.status === 'ok').length,
        total: uds.length,
        alive: r.aliveModules,
        ...(kind !== 'all' ? { test: kind } : {}),
      };
      setSaved(log);
      await storage.setItem(SENSOR_LOG_KEY, JSON.stringify(log));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setProgress(undefined);
    }
  };

  const exportLog = async () => {
    if (!saved) return;
    setError(undefined);
    try {
      await shareTextFile(`mazda3obd-sensors-${saved.test ? `${saved.test}-` : ''}${stamp(saved.startedAt)}.txt`, saved.text, 'text/plain');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const pct = progress ? Math.round((progress.done / Math.max(progress.total, 1)) * 100) : 0;

  return (
    <Panel>
      <SectionTitle>Журнал датчиков · временно</SectionTitle>
      <Text style={styles.help}>
        «Записать» опрашивает всё, что машина отдаёт на чтение: стандартные PID и блоки двигателя, АКПП, AWD, приборки, ABS и других —
        около минуты. «Поиск блоков» проверяет, какие ещё блоки есть в машине, на обеих шинах, 2–4 минуты, запускать стоя. Тесты ниже перебирают параметры одного блока в расширенной сессии, 1–3 минуты каждый. Ничего не записывается и не
        стирается. Двигатель заведён; потом «Экспорт» и пришлите файл.
      </Text>

      {busy && progress ? (
        <View style={{ gap: 6 }}>
          <View style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%` }]} />
          </View>
          <Text style={[styles.help, num]} numberOfLines={1}>
            {pct}% · {progress.label}
          </Text>
        </View>
      ) : null}

      {saved && !busy ? (
        <Text style={[styles.summary, num]}>
          {new Date(saved.startedAt).toLocaleString('ru-RU')}
          {saved.test ? ` · ${testTitle(saved.test)}` : ''}
          {saved.demo ? ' · демо' : ''} · ответили {saved.ok} из {saved.total} · блоки: {saved.alive.join(', ') || 'нет'}
        </Text>
      ) : null}

      <View style={styles.buttons}>
        <Pressable
          onPress={() => void record('all')}
          disabled={!linkReady || !!busy}
          accessibilityRole="button"
          accessibilityLabel="Записать журнал датчиков"
          accessibilityState={{ disabled: !linkReady || !!busy, busy: busy === 'all' }}
          style={({ pressed }) => [styles.btn, styles.btnLight, pressed && { opacity: 0.85 }, (!linkReady || !!busy) && { opacity: 0.5 }]}
        >
          {busy === 'all' ? <ActivityIndicator size="small" color={colors.bg} /> : null}
          <Text style={[styles.btnText, { color: colors.bg, fontWeight: '800' }]}>{busy === 'all' ? 'Запись…' : 'Записать'}</Text>
        </Pressable>
        <Pressable
          onPress={() => void exportLog()}
          disabled={!saved || !!busy}
          accessibilityRole="button"
          accessibilityLabel="Экспорт журнала датчиков"
          style={({ pressed }) => [styles.btn, styles.btnDark, pressed && { opacity: 0.8 }, (!saved || !!busy) && { opacity: 0.5 }]}
        >
          <Text style={styles.btnText}>Экспорт</Text>
        </Pressable>
      </View>
      <Pressable
        onPress={() => void record('modules')}
        disabled={!linkReady || !!busy}
        accessibilityRole="button"
        accessibilityLabel="Поиск блоков"
        accessibilityState={{ disabled: !linkReady || !!busy, busy: busy === 'modules' }}
        style={({ pressed }) => [styles.scanBtn, pressed && { opacity: 0.8 }, (!linkReady || !!busy) && busy !== 'modules' && { opacity: 0.5 }]}
      >
        {busy === 'modules' ? <ActivityIndicator size="small" color={colors.text} /> : null}
        <Text style={styles.btnText}>{busy === 'modules' ? 'Ищу блоки…' : 'Поиск блоков'}</Text>
      </Pressable>
      <View style={styles.quick}>
        {QUICK_IDS.map((id) => (
          <Pressable
            key={id}
            onPress={() => void record(id)}
            disabled={!linkReady || !!busy}
            accessibilityRole="button"
            accessibilityLabel={QUICK_TESTS[id].title}
            accessibilityState={{ disabled: !linkReady || !!busy, busy: busy === id }}
            style={({ pressed }) => [styles.quickBtn, pressed && { opacity: 0.8 }, (!linkReady || !!busy) && busy !== id && { opacity: 0.5 }]}
          >
            {busy === id ? <ActivityIndicator size="small" color={colors.text} /> : null}
            <Text style={styles.quickText} numberOfLines={2}>
              {QUICK_TESTS[id].title}
            </Text>
          </Pressable>
        ))}
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Panel>
  );
}

const styles = StyleSheet.create({
  help: { fontSize: 13, lineHeight: 19, color: colors.textSecondary },
  summary: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.textSecondary },
  buttons: { flexDirection: 'row', gap: 10 },
  btn: { flex: 1, height: 44, borderRadius: 22, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  btnLight: { backgroundColor: colors.text },
  btnDark: { backgroundColor: colors.cardInner, borderWidth: 1, borderColor: colors.borderStrong },
  btnText: { fontSize: 14, fontWeight: '700', color: colors.text },
  scanBtn: {
    height: 44,
    borderRadius: 22,
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardInner,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  quick: { flexDirection: 'row', gap: 8 },
  quickBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 6,
    borderRadius: 14,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardInner,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  quickText: { fontSize: 12, fontWeight: '700', color: colors.text, textAlign: 'center' },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: colors.accentText },
  error: { fontSize: 12, fontWeight: '600', color: colors.accentText },
});
