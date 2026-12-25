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
  /** Вторая шина MS-CAN; нет — основная HS-CAN. */
  bus?: 'ms';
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
  /** Быстрый тест одного блока (название кнопки); нет — общий тест. */
  test?: string;
  /** Поиск блоков: сколько адресов опрошено. */
  scannedAddresses?: number;
  /** Поиск блоков на второй шине: чем закончился и что ответил адаптер на переключение. */
  msCan?: { result: string; adapter: string[]; scanned: number };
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
  /** Причины отказа: код из 7F 22 XX → на каких DID. Нет у журналов до 25.12.2026. */
  nrcDids?: Record<string, string[]>;
  none: number;
  /** Сколько из none — таймаут самого адаптера (связь), а не молчание блока. */
  timeouts?: number;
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
 * Быстрые тесты по одному блоку (отдельные кнопки): блок переводится в расширенную сессию 10 03,
 * перебирается диапазон DID, в конце — возврат 10 01. Общий тест перебор больше не делает.
 * Уже сняты и пусты в обычной сессии (кроме служебного 220202): 221E00–221EFF у АКПП и AWD (15.12.2026);
 * 220200–2203FF и 222000–2223FF у AWD, 220200–2202FF и 222A00–222BFF у приборки и BCM (19.12.2026).
 */
export type QuickTestId = 'awd' | 'tpms' | 'bcm';
export const QUICK_TESTS: Record<QuickTestId, { title: string; tx: string; name: string; ranges: [number, number][] }> = {
  awd: { title: 'Тест AWD (7B7)', tx: ECUS.AWD.tx, name: 'i-Activ AWD', ranges: [[0x1100, 0x13ff], [0x2400, 0x26ff]] },
  tpms: { title: 'Тест TPMS (720)', tx: ECUS.IC.tx, name: 'Приборка / TPMS', ranges: [[0x2a00, 0x2aff], [0x2b00, 0x2bff]] },
  bcm: { title: 'Тест BCM (726)', tx: '726', name: 'Блок кузова (BCM)', ranges: [[0x2a00, 0x2aff], [0x2b00, 0x2bff]] },
};
/** Tester Present между запросами перебора — чтобы блок не вышел из расширенной сессии. */
const TESTER_PRESENT_EVERY = 100;
const SWEEP_SILENCE_LIMIT = 8;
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

const NRC_PENDING = '78';
/** Самый частый код — «такого DID нет»: по нему список DID не нужен. */
const NRC_NO_DID = '31';
const NRC_TEXT: Record<string, string> = {
  '10': 'общий отказ',
  '11': 'сервис не поддерживается',
  '12': 'подфункция не поддерживается',
  '13': 'неверная длина запроса',
  '14': 'ответ слишком длинный',
  '21': 'блок занят',
  '22': 'условия не выполнены',
  '31': 'такого номера нет',
  '33': 'нужен доступ безопасности',
  '78': 'ответ отложен',
  '7E': 'не в этой сессии',
  '7F': 'не в этой сессии',
};

/** Код отказа из ответа блока: «7F 22 31» → «31». */
function nrcOf(raw: string, rx: string): string {
  const p = collectByEcu(raw, [rx]).get(rx);
  return p && p[0] === 0x7f && p[2] !== undefined ? hexBytes([p[2]]) : '??';
}

/** «222405, 222410–222417»: подряд идущие DID — диапазоном. */
export function compactDids(list: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < list.length; ) {
    let j = i;
    while (j + 1 < list.length && parseInt(list[j + 1], 16) === parseInt(list[j], 16) + 1) j++;
    out.push(i === j ? list[i] : `${list[i]}–${list[j]}`);
    i = j + 1;
  }
  return out.join(', ');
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
  let total = 4 + 8 + 40 + modules.reduce((n, m) => n + 1 + ID_DIDS.length + m.dids.length, 0);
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
    await resetAdapter(t);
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
        total -= m.dids.length;
        continue;
      }
      alive.add(m.rx);
      const known = (cmd: string) => PIDS.find((p) => p.command === cmd)?.label;
      for (const d of m.dids) await ask('uds', m.tx, d, `${m.name}: ${known(d) ?? 'кандидат'}`, m.rx);
    }
    return { startedAt, finishedAt: Date.now(), demo: !!opts.demo, voltage, supported01, aliveModules: [...alive], sweeps, entries };
  } finally {
    await restoreAdapter(t);
  }
}

/** Полный сброс адаптера, чтобы хвосты прошлых ответов не сдвигали новые. */
async function resetAdapter(t: ObdTransport) {
  await t.send('ATPC').catch(() => undefined);
  await sleep(200);
  for (const step of ELM_INIT_SEQUENCE) await t.send(step.cmd, step.timeoutMs).catch(() => undefined);
}

/** Настройки как после подключения (сброс их стёр), затем заголовок фонового опроса. */
async function restoreAdapter(t: ObdTransport) {
  if (!t.isConnected()) return;
  for (const step of ELM_INIT_SEQUENCE) if (step.cmd !== 'ATZ') await t.send(step.cmd, step.timeoutMs).catch(() => undefined);
  for (const c of ['ATFCSM 0', 'ATSH 7DF', 'ATCRA']) await t.send(c).catch(() => undefined);
}

/**
 * Быстрый тест одного блока: 3E 00, расширенная сессия 10 03, перебор DID (в журнал — только 62 …),
 * Tester Present каждые 100 запросов и строго в конце — 10 01.
 * Запросы перебора уходят с числом ожидаемых ответов («221100 1»): адаптер отдаёт ответ сразу,
 * не дожидаясь своего таймаута, — это и есть основное ускорение. Положительный ответ перечитывается целиком.
 */
export async function runQuickTest(
  t: ObdTransport,
  id: QuickTestId,
  opts: { demo?: boolean; onProgress?: (done: number, total: number, label: string) => void } = {},
): Promise<SurveyReport> {
  const test = QUICK_TESTS[id];
  const rx = rxFor(test.tx);
  const startedAt = Date.now();
  const entries: SurveyEntry[] = [];
  const sweeps: SweepSummary[] = [];
  const total = 4 + test.ranges.reduce((n, [a, b]) => n + b - a + 1, 0);
  let done = 0;
  const step = (label: string) => opts.onProgress?.(Math.min(++done, total), total, label);
  const ask = async (cmd: string, label: string) => {
    let raw = '';
    let res: { status: SurveyStatus; detail?: string };
    try {
      raw = await t.send(cmd, TIMEOUT_MS);
      res = judge(raw, cmd, rx);
    } catch (e) {
      if (!t.isConnected()) throw e;
      res = { status: 'error', detail: e instanceof Error ? e.message : String(e) };
    }
    const entry: SurveyEntry = { section: 'uds', tx: test.tx, cmd, label: `${test.name}: ${label}`, raw: cleanLines(raw).join(' / '), ...res };
    entries.push(entry);
    step(label);
    return entry;
  };

  let session = false;
  let voltage: number | undefined;
  try {
    await resetAdapter(t);
    voltage = parseVoltage(await t.send('ATRV').catch(() => ''));
    for (const c of ['ATH1', `ATSH ${test.tx}`, `ATCRA ${rx}`, `ATFCSH ${test.tx}`, 'ATFCSD 300000', 'ATFCSM 1']) await t.send(c);
    const tp = await ask('3E00', 'на связи?');
    const s1 = await ask('1003', 'расширенная сессия');
    session = s1.status === 'ok';
    if (tp.status === 'none' && s1.status === 'none') {
      return { startedAt, finishedAt: Date.now(), demo: !!opts.demo, test: test.title, voltage, supported01: {}, aliveModules: [], sweeps, entries };
    }
    let sent = 0;
    for (const r of test.ranges) {
      const sum: SweepSummary = { tx: test.tx, range: sweepLabel(r), ok: 0, nrc: 0, nrcDids: {}, none: 0, timeouts: 0 };
      sweeps.push(sum);
      const list = didRange(r[0], r[1]);
      let silent = 0;
      for (let i = 0; i < list.length; i++) {
        const d = list[i];
        if (++sent % TESTER_PRESENT_EVERY === 0) await t.send('3E00 1', TIMEOUT_MS).catch(() => '');
        let raw = '';
        let res: { status: SurveyStatus; detail?: string };
        try {
          raw = await t.send(`${d} 1`, TIMEOUT_MS);
          res = judge(raw, d, rx);
          if (res.status === 'ok') {
            // Длинный ответ мог прийти первым кадром — перечитываем без ограничения числа ответов.
            const full = await t.send(d, TIMEOUT_MS);
            const r2 = judge(full, d, rx);
            if (r2.status === 'ok') [raw, res] = [full, r2];
          } else if (res.status === 'negative' && nrcOf(raw, rx) === NRC_PENDING) {
            // «Ответ отложен»: сам ответ придёт вторым кадром — перечитываем без ограничения.
            const full = await t.send(d, TIMEOUT_MS);
            const r2 = judge(full, d, rx);
            if (r2.status === 'ok' || r2.status === 'negative') [raw, res] = [full, r2];
          }
        } catch (e) {
          if (!t.isConnected()) throw e;
          sum.timeouts = (sum.timeouts ?? 0) + 1;
          res = { status: 'error' };
        }
        step(d);
        if (res.status === 'ok') {
          sum.ok++;
          entries.push({ section: 'uds', tx: test.tx, cmd: d, label: `${test.name}: перебор`, raw: cleanLines(raw).join(' / '), ...res });
          silent = 0;
        } else if (res.status === 'negative') {
          sum.nrc++;
          ((sum.nrcDids ??= {})[nrcOf(raw, rx)] ??= []).push(d);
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
    // Строго после перебора — возврат в обычную сессию.
    if (session) {
      await ask('1001', 'обычная сессия');
      session = false;
    }
    return { startedAt, finishedAt: Date.now(), demo: !!opts.demo, test: test.title, voltage, supported01: {}, aliveModules: [rx], sweeps, entries };
  } finally {
    // Тест прервался посреди перебора — блок всё равно возвращается в обычную сессию.
    if (session && t.isConnected()) await t.send('1001', TIMEOUT_MS).catch(() => undefined);
    await restoreAdapter(t);
  }
}

// ───────────── Поиск блоков ─────────────

export const MODULE_SCAN_TITLE = 'Поиск блоков (700–7F7)';
/**
 * Адреса запросов: у блоков Mazda/Ford ответ приходит на «запрос + 8», поэтому запросы — это только
 * адреса с последней цифрой 0–7. Адреса ответов (…8–…F) и общий 7DF не трогаем.
 */
export const SCAN_ADDRESSES = Array.from({ length: 0xf8 }, (_, i) => 0x700 + i)
  .filter((a) => (a & 0x0f) < 8)
  .map((a) => a.toString(16).toUpperCase());
/** Известные по Ford и Mazda номера давления в шинах — короткая проверка у новых блоков. */
const TPMS_CANDIDATES = ['222813', '222814', '222815', '222816', '222A05', '222A06', '222A07', '222A08'];
/**
 * Команды STN (vLinker их поддерживает): 53 — MS-CAN 125 кбит/с, контакты 3/11, ISO 15765, 11 бит;
 * 33 — то же на основной шине HS-CAN 500 кбит/с. Действуют до сброса, в память адаптера не пишутся.
 */
const MS_CAN_ON = 'STP 53';
const MS_CAN_OFF = 'STP 33';
/** Ошибка самой шины: запрос никто не подтвердил (в отличие от NO DATA — подтвердили, но не ответили). */
const BUS_ERROR = /CAN ERROR|BUS ERROR|BUS BUSY|BUS INIT|UNABLE TO CONNECT|FB ERROR|LV RESET/i;
/** Столько адресов подряд с ошибкой шины — второй шины на разъёме нет. */
const BUS_ERROR_LIMIT = 6;

/**
 * Обход адресов запросом «на связи?» (3E 00, молчащим — повтор) на основной шине, затем на MS-CAN.
 * У ответивших читается номер блока (22 F188), у ранее неизвестных и у всех на MS-CAN — ещё номера
 * давления в шинах. Только чтение, сессия не меняется. Сбой на второй шине не теряет результат первой.
 */
export async function runModuleScan(
  t: ObdTransport,
  opts: { demo?: boolean; onProgress?: (done: number, total: number, label: string) => void } = {},
): Promise<SurveyReport> {
  const startedAt = Date.now();
  const entries: SurveyEntry[] = [];
  const alive: string[] = [];
  const known = new Map(surveyModules().map((m) => [m.tx, m.name]));
  const total = SCAN_ADDRESSES.length * 2;
  let voltage: number | undefined;

  const request = async (tx: string, name: string, cmd: string, label: string, bus?: 'ms'): Promise<SurveyEntry> => {
    let raw = '';
    let res: { status: SurveyStatus; detail?: string };
    try {
      raw = await t.send(cmd, TIMEOUT_MS);
      res = judge(raw, cmd, rxFor(tx));
    } catch (e) {
      if (!t.isConnected()) throw e;
      res = { status: 'error', detail: e instanceof Error ? e.message : String(e) };
    }
    return { section: 'uds', tx, ...(bus ? { bus } : {}), cmd, label: `${name}: ${label}`, raw: cleanLines(raw).join(' / '), ...res };
  };
  const answered = (e: SurveyEntry) => e.status === 'ok' || e.status === 'negative';
  const prepare = async () => {
    for (const c of ['ATH1', 'ATFCSH 7E0', 'ATFCSD 300000', 'ATFCSM 1']) await t.send(c);
  };

  /** Обход одной шины. false — шина не отвечает на электрическом уровне, обход прерван. */
  const scanBus = async (offset: number, bus?: 'ms', onAddress?: () => void): Promise<boolean> => {
    let busErrors = 0;
    for (let i = 0; i < SCAN_ADDRESSES.length; i++) {
      const tx = SCAN_ADDRESSES[i];
      const name = bus ? 'блок на MS-CAN' : known.get(tx) ?? 'НОВЫЙ БЛОК';
      await t.send(`ATSH ${tx}`);
      await t.send(`ATCRA ${rxFor(tx)}`);
      let tp = await request(tx, name, '3E00', 'на связи?', bus);
      if (!answered(tp)) tp = await request(tx, name, '3E00', 'на связи?', bus);
      onAddress?.();
      if (answered(tp)) {
        busErrors = 0;
        alive.push(rxFor(tx) + (bus ? ' (MS-CAN)' : ''));
        entries.push(tp);
        await t.send(`ATFCSH ${tx}`);
        entries.push(await request(tx, name, '22F188', 'идентификация', bus));
        if (bus || !known.has(tx)) for (const d of TPMS_CANDIDATES) entries.push(await request(tx, name, d, 'кандидат', bus));
      } else if (bus && BUS_ERROR.test(tp.raw)) {
        if (++busErrors >= BUS_ERROR_LIMIT) return false;
      } else busErrors = 0;
      opts.onProgress?.(offset + i + 1, total, `${bus ? 'MS-CAN · ' : ''}Адрес ${tx} · найдено ${alive.length}`);
    }
    return true;
  };

  /** Вторая шина: переключение, обход, возврат на основную. */
  const scanMsCan = async (): Promise<NonNullable<SurveyReport['msCan']>> => {
    const out = { result: '', adapter: [] as string[], scanned: 0 };
    const tell = async (c: string) => {
      const r = cleanLines(await t.send(c, TIMEOUT_MS).catch((e) => (e instanceof Error ? e.message : String(e)))).join(' / ');
      out.adapter.push(`${c} → ${r || '—'}`);
      return r;
    };
    const before = alive.length;
    try {
      await tell('STDI');
      if (!/OK/i.test(await tell(MS_CAN_ON))) {
        out.result = 'не проверена: адаптер не принял команду переключения';
        return out;
      }
      try {
        // Название включённого протокола — в журнал; если адаптер называет его HS, ничего не отправляем.
        await tell('STPR');
        if (/\bHS\b/i.test(await tell('STPRS'))) {
          out.result = 'не проверена: адаптер остался на основной шине';
          return out;
        }
        await prepare();
        const alivebus = await scanBus(SCAN_ADDRESSES.length, 'ms', () => out.scanned++);
        out.result = alivebus ? `проверена, ответили блоков: ${alive.length - before}` : 'на разъёме нет или не подключена: ошибка шины';
      } finally {
        if (t.isConnected()) {
          await t.send(MS_CAN_OFF, TIMEOUT_MS).catch(() => undefined);
          await resetAdapter(t);
        }
      }
    } catch (e) {
      out.result = `прервана: ${e instanceof Error ? e.message : String(e)}`;
    }
    return out;
  };

  try {
    await resetAdapter(t);
    voltage = parseVoltage(await t.send('ATRV').catch(() => ''));
    await prepare();
    await scanBus(0);
    const msCan = await scanMsCan();
    opts.onProgress?.(total, total, 'Готово');
    return {
      startedAt, finishedAt: Date.now(), demo: !!opts.demo, test: MODULE_SCAN_TITLE, voltage,
      supported01: {}, aliveModules: alive, scannedAddresses: SCAN_ADDRESSES.length, msCan, entries,
    };
  } finally {
    await restoreAdapter(t);
  }
}

// ───────────── Текстовый отчёт ─────────────

const STATUS_MARK: Record<SurveyStatus, string> = { ok: 'OK ', negative: 'NRC', none: '-- ', error: 'ERR' };

export function surveyToText(r: SurveyReport): string {
  const d = new Date(r.startedAt);
  const out: string[] = [];
  out.push('Mazda3 OBD — журнал датчиков');
  if (r.test) out.push(r.scannedAddresses ? `${r.test} · опрошено адресов: ${r.scannedAddresses}, ответили: ${r.aliveModules.length}` : `${r.test} · расширенная сессия 10 03`);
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
  if (r.msCan) {
    out.push(`Вторая шина MS-CAN: ${r.msCan.result} · опрошено адресов: ${r.msCan.scanned}`);
    for (const a of r.msCan.adapter) out.push(`   ${a}`);
  }
  const groups = [...new Map(uds.map((e) => [`${e.bus ?? ''}${e.tx}`, { tx: e.tx, bus: e.bus }])).values()];
  for (const { tx, bus } of groups) {
    const list = uds.filter((e) => e.tx === tx && e.bus === bus);
    const range = list.filter((e) => e.label?.endsWith(': перебор'));
    const rest = list.filter((e) => !range.includes(e));
    out.push(`-- ${bus ? 'MS-CAN ' : ''}${tx} → ${rxFor(tx)} · ${rest[0]?.label?.split(':')[0] ?? ''}`);
    for (const e of rest) out.push(`${STATUS_MARK[e.status]} ${e.cmd}  ${e.detail ?? ''}${e.label ? `   [${e.label.split(': ')[1] ?? e.label}]` : ''}`);
    for (const sw of (r.sweeps ?? []).filter((x) => x.tx === tx)) {
      out.push(`   перебор ${sw.range}: ответили ${sw.ok}, отказов ${sw.nrc}, тишина ${sw.none}${sw.timeouts ? ` (адаптер не ответил: ${sw.timeouts})` : ''}${sw.stopped ? ' · прерван: блок замолчал' : ''}`);
      for (const [code, dids] of Object.entries(sw.nrcDids ?? {}).sort((a, b) => b[1].length - a[1].length)) {
        out.push(`      7F 22 ${code} (${NRC_TEXT[code] ?? 'другая причина'}): ${dids.length}${code === NRC_NO_DID ? '' : ` — ${compactDids(dids)}`}`);
      }
      const [from, to] = sw.range.split('–');
      for (const e of range) if (e.cmd >= from && e.cmd <= to) out.push(`OK  ${e.cmd}  ${e.detail ?? ''}`);
    }
  }
  out.push('');
  out.push('== Сырые ответы ==');
  for (const e of r.entries) out.push(`${e.bus ? 'MS ' : ''}${e.tx.padEnd(3)} ${e.cmd.padEnd(7)} ${e.raw}`);
  return out.join('\n');
}
