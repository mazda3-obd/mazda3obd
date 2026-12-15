import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { runSensorSurvey, SENSOR_LOG_KEY, surveyToText } from '../services/sensorSurvey';
import { ObdTransport } from '../services/transport';
import { colors, num } from '../theme';
import { shareTextFile } from '../utils/shareFile';
import { storage } from '../utils/storage';
import { Panel, SectionTitle } from './ui/Screen';

interface SavedLog {
  text: string;
  startedAt: number;
  demo: boolean;
  ok: number;
  total: number;
  alive: string[];
}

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
  const [busy, setBusy] = useState(false);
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

  const record = async () => {
    setBusy(true);
    setError(undefined);
    setProgress(undefined);
    try {
      const r = await runExclusive((t, demo) => runSensorSurvey(t, { demo, onProgress: (done, total, label) => setProgress({ done, total, label }) }));
      const uds = r.entries.filter((e) => e.section !== 'adapter');
      const log: SavedLog = {
        text: surveyToText(r),
        startedAt: r.startedAt,
        demo: r.demo,
        ok: uds.filter((e) => e.status === 'ok').length,
        total: uds.length,
        alive: r.aliveModules,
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
      await shareTextFile(`mazda3obd-sensors-${stamp(saved.startedAt)}.txt`, saved.text, 'text/plain');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const pct = progress ? Math.round((progress.done / Math.max(progress.total, 1)) * 100) : 0;

  return (
    <Panel>
      <SectionTitle>Журнал датчиков · временно</SectionTitle>
      <Text style={styles.help}>
        Опрашивает всё, что машина отдаёт на чтение: стандартные PID, блоки двигателя, АКПП, AWD, приборки, ABS и других. Ничего не
        записывает и не стирает. Зажигание включено (лучше — двигатель заведён), займёт около 5 минут. Потом нажмите «Экспорт» и пришлите
        файл.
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
          {saved.demo ? ' · демо' : ''} · ответили {saved.ok} из {saved.total} · блоки: {saved.alive.join(', ') || 'нет'}
        </Text>
      ) : null}

      <View style={styles.buttons}>
        <Pressable
          onPress={() => void record()}
          disabled={!linkReady || busy}
          accessibilityRole="button"
          accessibilityLabel="Записать журнал датчиков"
          accessibilityState={{ disabled: !linkReady || busy, busy }}
          style={({ pressed }) => [styles.btn, styles.btnLight, pressed && { opacity: 0.85 }, (!linkReady || busy) && { opacity: 0.5 }]}
        >
          {busy ? <ActivityIndicator size="small" color={colors.bg} /> : null}
          <Text style={[styles.btnText, { color: colors.bg, fontWeight: '800' }]}>{busy ? 'Запись…' : 'Записать'}</Text>
        </Pressable>
        <Pressable
          onPress={() => void exportLog()}
          disabled={!saved || busy}
          accessibilityRole="button"
          accessibilityLabel="Экспорт журнала датчиков"
          style={({ pressed }) => [styles.btn, styles.btnDark, pressed && { opacity: 0.8 }, (!saved || busy) && { opacity: 0.5 }]}
        >
          <Text style={styles.btnText}>Экспорт</Text>
        </Pressable>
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
  track: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: colors.accentText },
  error: { fontSize: 12, fontWeight: '600', color: colors.accentText },
});
