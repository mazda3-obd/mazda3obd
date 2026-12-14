import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { runSensorSurvey, SENSOR_LOG_KEY, surveyToText } from '../services/sensorSurvey';
import { ObdTransport } from '../services/transport';
import { colors, num, sectionTitle } from '../theme';
import { shareTextFile } from '../utils/shareFile';
import { storage } from '../utils/storage';
import { Button } from './ui/Button';
import { Card } from './ui/Card';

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
    <Card style={styles.card}>
      <Text style={sectionTitle} accessibilityRole="header">Журнал датчиков · временно</Text>
      <Text style={styles.help}>
        Опрашивает всё, что машина отдаёт на чтение: стандартные PID, блоки двигателя, АКПП, AWD, приборки, ABS и других. Ничего не
        записывает и не стирает. Зажигание включено (лучше — двигатель заведён), займёт 1–3 минуты. Потом нажмите «Экспорт» и пришлите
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
        <Button
          label={busy ? 'Запись…' : 'Записать'}
          variant="primary"
          busy={busy}
          disabled={!linkReady || busy}
          onPress={() => void record()}
          style={{ flex: 1 }}
          a11y="Записать журнал датчиков"
        />
        <Button label="Экспорт" icon="share" disabled={!saved || busy} onPress={() => void exportLog()} style={{ flex: 1 }} a11y="Экспорт журнала датчиков" />
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 10 },
  help: { fontSize: 12, lineHeight: 17, color: colors.textMuted },
  summary: { fontSize: 12, lineHeight: 17, fontWeight: '600', color: colors.textSecondary },
  buttons: { flexDirection: 'row', gap: 10 },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 3, backgroundColor: colors.accentText },
  error: { fontSize: 12, fontWeight: '600', color: colors.accentText },
});
