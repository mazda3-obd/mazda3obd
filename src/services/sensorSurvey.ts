/**
 * ВРЕМЕННО: журнал датчиков — однократный обход всего, что машина отдаёт на чтение,
 * чтобы по сырым ответам понять, с какими PID-ами можно работать.
 *
 * Только чтение: Mode 01 (поддерживаемые PID и их значения), UDS 3E 00 (блок на связи),
 * UDS 22 (чтение DID). Ничего не пишет и не стирает. VIN и серийные номера не читаются.
 */
import { AWD_PROBE_PIDS, ECUS, ELM_INIT_SEQUENCE, PIDS, rxFor } from '../config/mazdaPids';
import { UDS_MODULES } from '../config/udsModules';
import { collectByEcu } from './dtcService';
import { cleanLines, parseVoltage } from './obdParser';
import { ObdTransport } from './transport';

export type SurveyStatus = 'ok' | 'negative' | 'none' | 'error';

export interface SurveyEntry {
  section: 'adapter' | 'mode01' | 'uds';
  /** Блок-адресат (tx) или 7DF. */
  tx: string;
  cmd: string;
  label?: string;
  /** Сырой ответ адаптера (с заголовками ATH1). */
  raw: string;
  status: SurveyStatus;
  /** Ответ блока: «7E8: 41 05 7B», «7BF: 7F 22 31». */
  detail?: string;
}

export interface SurveyReport {
  startedAt: number;
  finishedAt: number;
  demo: boolean;
  voltage?: number;
  /** Поддерживаемые PID Mode 01 по блокам: { '7E8': ['01', '05', …] }. */
  supported01: Record<string, string[]>;
  /** Блоки, ответившие хоть на что-то. */
  aliveModules: string[];
  /** Итоги переборов диапазонов: в entries попадают только положительные ответы 62 …. */
  sweeps?: SweepSummary[];
  entries: SurveyEntry[];
}

export interface SweepSummary {
  tx: string;
  /** «220200–2203FF». */
  range: string;
  ok: number;
  nrc: number;
  none: number;
  /** Блок замолчал подряд SWEEP_SILENCE_LIMIT раз — перебор прерван. */
  stopped?: boolean;
}

export const SENSOR_LOG_KEY = 'mazda3obd.sensorLog.v1';

const TIMEOUT_MS = 2_500;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const did = (n: number) => '22' + n.toString(16).toUpperCase().padStart(4, '0');
/** Диапазон DID [from, to] включительно. */
export const didRange = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => did(from + i));

/**
 * Переборы для поиска PID блоков Mazda BP (BEMD / BDGF). Уже сняты и пусты (кроме служебного 220202):
 * 221E00–221EFF у АКПП и AWD (15.12.2026); 220200–2203FF и 222000–2223FF у AWD, 220200–2202FF и
 * 222A00–222BFF у приборки и BCM (19.12.2026). Здесь — следующие диапазоны.
 */
export const SWEEPS: Record<string, [number, number][]> = {
  [ECUS.AWD.tx]: [[0x1100, 0x13ff], [0x2400, 0x26ff]],
  [ECUS.IC.tx]: [[0x2400, 0x29ff], [0x2c00, 0x2fff]],
  '726': [[0x2400, 0x29ff], [0x2c00, 0x2fff]],
};
/**
 * Блоки, у которых перед чтением DID открывается расширенная диагностическая сессия (10 03):
 * часть DID у блоков Mazda закрыта в сессии по умолчанию. Только чтение; в конце — возврат 10 01.
 */
export const EXTENDED_SESSION_TX = new Set<string>([ECUS.AWD.tx, ECUS.IC.tx, '726']);
/** Столько тишины подряд — блок перестал отвечать, перебор этого диапазона прерывается. */
const SWEEP_SILENCE_LIMIT = 8;
const sweepSize = (tx: string) => (SWEEPS[tx] ?? []).reduce((n, [a, b]) => n + b - a + 1, 0);
const sweepLabel = (r: [number, number]) => `${did(r[0])}–${did(r[1])}`;
/** Идентификация блока (номер детали, версия ПО, номер железа) — без VIN и серийного номера. */
const ID_DIDS = ['22F187', '22F188', '22F191'];

const hexBytes = (b: number[]) => b.map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');

interface Module {
  tx: string;
  rx: string;
  name: string;
  dids: string[];
}

/** Блоки и DID-ы для обхода: всё из конфигурации + кандидаты AWD + идентификация. */
export function surveyModules(): Module[] {
  const mode22 = PIDS.filter((p) => p.command.startsWith('22'));
  const byTx = (tx: string) => mode22.filter((p) => ECUS[p.ecu].tx === tx || (p.fallbackEcu && ECUS[p.fallbackEcu].tx === tx)).map((p) => p.command);
  const list: Module[] = [
    { tx: ECUS.PCM.tx, rx: rxFor(ECUS.PCM.tx), name: 'PCM (двигатель)', dids: byTx(ECUS.PCM.tx) },
    { tx: ECUS.TCM.tx, rx: rxFor(ECUS.TCM.tx), name: 'TCM (АКПП)', dids: byTx(ECUS.TCM.tx) },
    { tx: ECUS.AWD.tx, rx: rxFor(ECUS.AWD.tx), name: 'i-Activ AWD', dids: [...AWD_PROBE_PIDS, '221E30', '221E31', ...byTx(ECUS.AWD.tx)] },
    { tx: ECUS.IC.tx, rx: rxFor(ECUS.IC.tx), name: 'Приборка / TPMS', dids: byTx(ECUS.IC.tx) },
    ...UDS_MODULES.map((m) => ({ tx: m.tx, rx: m.rx, name: m.name, dids: [] as string[] })),
  ];
  const seen = new Map<string, Module>();
  for (const m of list) {
    const prev = seen.get(m.tx);
    if (prev) {
      prev.dids = [...new Set([...prev.dids, ...m.dids])];
    } else seen.set(m.tx, { ...m, dids: [...new Set(m.dids)] });
  }
  return [...seen.values()];
}

/** Разбор ответа блока: положительный (сервис + 0x40), отказ 7F или тишина. */
function judge(raw: string, cmd: string, rx?: string): { status: SurveyStatus; detail?: string } {
  const lines = cleanLines(raw);
  const frames = collectByEcu(raw, rx ? [rx] : undefined);
  if (frames.size === 0) {
    const silent = lines.length === 0 || lines.some((l) => /NO DATA/.test(l));
    return { status: silent ? 'none' : 'error', detail: lines.join(' ') || undefined };
  }
  const service = parseInt(cmd.slice(0, 2), 16);
  const parts: string[] = [];
  let ok = false;
  let neg = false;
  for (const [ecu, p] of frames) {
    parts.push(`${ecu}: ${hexBytes(p)}`);
    if (p[0] === service + 0x40) ok = true;
    else if (p[0] === 0x7f) neg = true;
  }
  return { status: ok ? 'ok' : neg ? 'negative' : 'error', detail: parts.join(' | ') };
}

/** Битовая карта поддерживаемых PID: ответ 41 XX A B C D → номера PID. */
export function parseSupported(payload: number[], base: number): number[] {
  const out: number[] = [];
  const bits = payload.slice(2, 6);
  bits.forEach((byte, i) => {
    for (let b = 0; b < 8; b++) if (byte & (0x80 >> b)) out.push(base + i * 8 + b + 1);
  });
  return out;
}

/**
 * Обход. Транспорт должен быть свободен (фоновый опрос на паузе).
 * В начале адаптер сбрасывается (ATPC, ATZ и настройки подключения); в конце возвращается в режим опроса.
 */
export async function runSensorSurvey(
  t: ObdTransport,
  opts: { demo?: boolean; onProgress?: (done: number, total: number, label: string) => void } = {},
): Promise<SurveyReport> {
  const startedAt = Date.now();
  const entries: SurveyEntry[] = [];
  const supported01: Record<string, string[]> = {};
  const alive = new Set<string>();
  const sweeps: SweepSummary[] = [];
  const modules = surveyModules();
  // Оценка объёма для прогресса: адаптер + карта PID + значения + блоки.
  let total = 4 + 8 + 40 + modules.reduce((n, m) => n + 1 + ID_DIDS.length + m.dids.length + sweepSize(m.tx) + (EXTENDED_SESSION_TX.has(m.tx) ? 2 : 0), 0);
  let done = 0;
  const step = (label: string) => opts.onProgress?.(Math.min(++done, total), total, label);

  /** Сырые ответы — для разбора карты PID (в записи они склеены в одну строку). */
  const rawOf = new WeakMap<SurveyEntry, string>();
  const ask = async (section: SurveyEntry['section'], tx: string, cmd: string, label?: string, rx?: string) => {
    let raw = '';
    let res: { status: SurveyStatus; detail?: string };
    try {
      raw = await t.send(cmd, TIMEOUT_MS);
      res = section === 'adapter' ? { status: 'ok', detail: cleanLines(raw).join(' ') } : judge(raw, cmd, rx);
    } catch (e) {
      if (!t.isConnected()) throw e;
      res = { status: 'error', detail: e instanceof Error ? e.message : String(e) };
    }
    const entry: SurveyEntry = { section, tx, cmd, label, raw: cleanLines(raw).join(' / '), ...res };
    entries.push(entry);
    rawOf.set(entry, raw);
    step(label ?? cmd);
    return entry;
  };

  try {
    // ── Адаптер: полный сброс, чтобы хвосты прошлых ответов не сдвигали новые ──
    await t.send('ATPC').catch(() => undefined);
    await sleep(200);
    for (const step of ELM_INIT_SEQUENCE) await t.send(step.cmd, step.timeoutMs).catch(() => undefined);
    for (const c of ['ATI', 'AT@1', 'ATDP']) await ask('adapter', '-', c);
    const rv = await ask('adapter', '-', 'ATRV');
    const voltage = parseVoltage(rv.raw);

    // ── Mode 01: карта поддерживаемых PID по блокам, затем значения ──
    await t.send('ATH1');
    await t.send('ATSH 7DF');
    await t.send('ATCRA');
    const perEcu = new Map<string, Set<number>>();
    for (let base = 0x00; base <= 0xe0; base += 0x20) {
      const cmd = '01' + base.toString(16).toUpperCase().padStart(2, '0');
      const e = await ask('mode01', '7DF', cmd, `Поддерживаемые PID ${cmd}`);
      if (e.status !== 'ok') break;
      let next = false;
      for (const [ecu, p] of collectByEcu(rawOf.get(e) ?? '')) {
        if (p[0] !== 0x41) continue;
        const pids = parseSupported(p, base);
        const set = perEcu.get(ecu) ?? new Set<number>();
        pids.forEach((x) => set.add(x));
        perEcu.set(ecu, set);
        if (pids.includes(base + 0x20)) next = true;
      }
      if (!next) break;
    }
    const all = new Set<number>();
    for (const [ecu, set] of perEcu) {
      supported01[ecu] = [...set].sort((a, b) => a - b).map((x) => x.toString(16).toUpperCase().padStart(2, '0'));
      set.forEach((x) => all.add(x));
      if (ecu !== 'OBD') alive.add(ecu);
    }
    const values = [...all].filter((x) => x % 0x20 !== 0).sort((a, b) => a - b);
    total += values.length - 40;
    for (const pid of values) {
      const cmd = '01' + pid.toString(16).toUpperCase().padStart(2, '0');
      const known = PIDS.find((p) => p.command === cmd);
      await ask('mode01', '7DF', cmd, known?.label);
    }

    // ── UDS: каждый блок — на связи ли, идентификация, DID-ы ──
    for (const m of modules) {
      await t.send(`ATSH ${m.tx}`);
      await t.send('ATCRA');
      await t.send(`ATFCSH ${m.tx}`);
      await t.send('ATFCSD 300000');
      await t.send('ATFCSM 1');
      const tp = await ask('uds', m.tx, '3E00', `${m.name}: на связи?`, m.rx);
      const ids: SurveyEntry[] = [];
      for (const d of ID_DIDS) ids.push(await ask('uds', m.tx, d, `${m.name}: идентификация`, m.rx));
      const responded = [tp, ...ids].some((e) => e.status === 'ok' || e.status === 'negative');
      if (!responded) {
        // Блок молчит — остальные запросы к нему только тратят время.
        total -= m.dids.length + sweepSize(m.tx) + (EXTENDED_SESSION_TX.has(m.tx) ? 2 : 0);
        continue;
      }
      alive.add(m.rx);
      const extended = EXTENDED_SESSION_TX.has(m.tx);
      if (extended) await ask('uds', m.tx, '1003', `${m.name}: расширенная сессия`, m.rx);
      const known = (cmd: string) => PIDS.find((p) => p.command === cmd)?.label;
      for (const d of m.dids) await ask('uds', m.tx, d, `${m.name}: ${known(d) ?? 'кандидат'}`, m.rx);
      for (const r of SWEEPS[m.tx] ?? []) {
        const sum: SweepSummary = { tx: m.tx, range: sweepLabel(r), ok: 0, nrc: 0, none: 0 };
        sweeps.push(sum);
        const list = didRange(r[0], r[1]);
        let silent = 0;
        for (let i = 0; i < list.length; i++) {
          const d = list[i];
          if (m.dids.includes(d)) {
            step(d);
            continue;
          }
          // В журнал — только положительные ответы, отказы и тишина идут в счётчики.
          let raw = '';
          let res: { status: SurveyStatus; detail?: string };
          try {
            raw = await t.send(d, TIMEOUT_MS);
            res = judge(raw, d, m.rx);
          } catch (e) {
            if (!t.isConnected()) throw e;
            res = { status: 'error' };
          }
          step(`${m.name}: ${d}`);
          if (res.status === 'ok') {
            sum.ok++;
            entries.push({ section: 'uds', tx: m.tx, cmd: d, label: `${m.name}: перебор`, raw: cleanLines(raw).join(' / '), ...res });
            silent = 0;
          } else if (res.status === 'negative') {
            sum.nrc++;
            silent = 0;
          } else {
            sum.none++;
            if (++silent >= SWEEP_SILENCE_LIMIT) {
              sum.stopped = true;
              for (let j = i + 1; j < list.length; j++) step(list[j]);
              break;
            }
          }
        }
      }
      if (extended) await ask('uds', m.tx, '1001', `${m.name}: обычная сессия`, m.rx);
    }
    return { startedAt, finishedAt: Date.now(), demo: !!opts.demo, voltage, supported01, aliveModules: [...alive], sweeps, entries };
  } finally {
    if (t.isConnected()) {
      // Настройки как после подключения (сброс в начале их стёр), затем заголовок опроса.
      for (const step of ELM_INIT_SEQUENCE) if (step.cmd !== 'ATZ') await t.send(step.cmd, step.timeoutMs).catch(() => undefined);
      for (const c of ['ATFCSM 0', 'ATSH 7DF', 'ATCRA']) await t.send(c).catch(() => undefined);
    }
  }
}

// ───────────── Текстовый отчёт ─────────────

const STATUS_MARK: Record<SurveyStatus, string> = { ok: 'OK ', negative: 'NRC', none: '-- ', error: 'ERR' };

export function surveyToText(r: SurveyReport): string {
  const d = new Date(r.startedAt);
  const out: string[] = [];
  out.push('Mazda3 OBD — журнал датчиков');
  out.push(`Дата: ${d.toLocaleString('ru-RU')} · длительность ${Math.round((r.finishedAt - r.startedAt) / 1000)} с${r.demo ? ' · ДЕМО (симулятор)' : ''}`);
  out.push(`Напряжение: ${r.voltage ?? '—'} V`);
  out.push(`Блоки на связи: ${r.aliveModules.join(', ') || 'нет'}`);
  out.push('');
  out.push('== Адаптер ==');
  for (const e of r.entries.filter((x) => x.section === 'adapter')) out.push(`${e.cmd.padEnd(6)} ${e.detail ?? ''}`);
  out.push('');
  out.push('== OBD-II Mode 01: поддерживаемые PID ==');
  for (const [ecu, pids] of Object.entries(r.supported01)) out.push(`${ecu}: ${pids.join(' ')}`);
  out.push('');
  out.push('== OBD-II Mode 01: ответы ==');
  for (const e of r.entries.filter((x) => x.section === 'mode01')) {
    out.push(`${STATUS_MARK[e.status]} ${e.cmd}  ${e.detail ?? ''}${e.label ? `   [${e.label}]` : ''}`);
  }
  out.push('');
  out.push('== UDS (Mode 22 / 3E) по блокам ==');
  const uds = r.entries.filter((x) => x.section === 'uds');
  const txs = [...new Set(uds.map((e) => e.tx))];
  for (const tx of txs) {
    const list = uds.filter((e) => e.tx === tx);
    const range = list.filter((e) => e.label?.endsWith(': перебор'));
    const rest = list.filter((e) => !range.includes(e));
    out.push(`-- ${tx} → ${rxFor(tx)} · ${rest[0]?.label?.split(':')[0] ?? ''}`);
    for (const e of rest) out.push(`${STATUS_MARK[e.status]} ${e.cmd}  ${e.detail ?? ''}${e.label ? `   [${e.label.split(': ')[1] ?? e.label}]` : ''}`);
    for (const sw of (r.sweeps ?? []).filter((x) => x.tx === tx)) {
      out.push(`   перебор ${sw.range}: ответили ${sw.ok}, отказов ${sw.nrc}, тишина ${sw.none}${sw.stopped ? ' · прерван: блок замолчал' : ''}`);
      const [from, to] = sw.range.split('–');
      for (const e of range) if (e.cmd >= from && e.cmd <= to) out.push(`OK  ${e.cmd}  ${e.detail ?? ''}`);
    }
  }
  out.push('');
  out.push('== Сырые ответы ==');
  for (const e of r.entries) out.push(`${e.tx.padEnd(3)} ${e.cmd.padEnd(7)} ${e.raw}`);
  return out.join('\n');
}
