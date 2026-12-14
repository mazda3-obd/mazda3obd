import { describeDtc, dtcCategory } from '../config/dtcDictionary';
import { UDS_MODULES, UdsModule } from '../config/udsModules';
import { cleanLines, parseVoltage } from './obdParser';
import { ObdTransport } from './transport';

/**
 * Карманная диагностика OBD-II: Mode 01 PID 01 (MIL + мониторы готовности),
 * Mode 03 / 07 / 0A (подтверждённые / отложенные / постоянные DTC), Mode 04 (сброс).
 *
 * Запросы идут broadcast-ом (7DF), поэтому отвечают все блоки, поддерживающие OBD-II
 * (двигатель 7E8, АКПП 7E9 и т.д.). На время сканирования включаем заголовки (ATH1),
 * чтобы разделить ответы по блокам, и возвращаем ATH0 для фонового опроса.
 */

// ───────────── Типы ─────────────

/** stored/pending/permanent — OBD-II (03/07/0A); history — UDS: подтверждён, но сейчас не активен. */
export type DtcKind = 'stored' | 'pending' | 'permanent' | 'history';

export interface DtcEntry {
  code: string;
  kind: DtcKind;
  /** CAN-адрес ответившего блока, например 7E8. */
  ecu: string;
  ecuName: string;
  /** UDS: байт типа неисправности (FTB), например «64» → код «C0051-64». */
  failureType?: string;
  /** UDS: байт статуса DTC (ISO 14229). */
  status?: number;
  source: 'obd' | 'uds';
  description?: string;
  /** Для кодов не из словаря: система и подсистема. */
  category: string;
  demo?: boolean;
}

export type MonitorKey =
  | 'misfire'
  | 'fuelSystem'
  | 'components'
  | 'catalyst'
  | 'heatedCatalyst'
  | 'evap'
  | 'secondaryAir'
  | 'o2Sensor'
  | 'o2Heater'
  | 'egrVvt';

export interface MonitorStatus {
  key: MonitorKey;
  label: string;
  complete: boolean;
}

export interface MilStatus {
  milOn: boolean;
  /** Число подтверждённых DTC, которые блок сам сообщает в PID 01. */
  storedCount: number;
  ignition: 'spark' | 'compression';
  /** Только поддерживаемые блоком мониторы. */
  monitors: MonitorStatus[];
}

export interface DtcScanResult {
  at: number;
  voltage?: number;
  /** MIL горит, если его включил хотя бы один блок. */
  milOn: boolean;
  storedCount: number;
  /** Мониторы от блока двигателя (или первого ответившего). */
  monitors: MonitorStatus[];
  dtcs: DtcEntry[];
  /** Ответившие блоки. */
  ecus: string[];
  /** Режимы, на которые не было ответа (например, 0A у старых блоков). */
  unsupported: DtcKind[];
  /** Опрос блоков по UDS: кто ответил и сколько кодов. */
  modules: ModuleStatus[];
  demo: boolean;
}

export interface ModuleStatus {
  tx: string;
  name: string;
  responded: boolean;
  count: number;
  /** Отказ блока (NRC) или ошибка адаптера. */
  error?: string;
}

export const DTC_KIND_LABEL: Record<DtcKind, string> = {
  history: 'В памяти',
  stored: 'Активная',
  pending: 'Отложенная',
  permanent: 'Постоянная',
};

const ECU_NAMES: Record<string, string> = {
  '7E8': 'Двигатель (PCM)',
  '7E9': 'АКПП (TCM)',
  '7EA': 'Блок 7EA',
  '7EB': 'Блок 7EB',
};
for (const m of UDS_MODULES) ECU_NAMES[m.rx] ??= m.name;
export const ecuName = (addr: string) => ECU_NAMES[addr] ?? `Блок ${addr}`;

const SCAN_TIMEOUT_MS = 4_000;
const CLEAR_TIMEOUT_MS = 6_000;

// ───────────── Декодер кодов ─────────────

const DTC_LETTER = ['P', 'C', 'B', 'U'];

/**
 * 2 байта → «P0420». Первый полубайт: 0–3 → P0–P3, 4–7 → C0–C3, 8–B → B0–B3, C–F → U0–U3.
 * Пара 0000 — заполнитель, возвращает null.
 */
export function decodeDtc(b1: number, b2: number): string | null {
  if (b1 === 0 && b2 === 0) return null;
  const letter = DTC_LETTER[b1 >> 6];
  const d1 = (b1 >> 4) & 0x3;
  const rest = (((b1 & 0x0f) << 8) | b2).toString(16).toUpperCase().padStart(3, '0');
  return `${letter}${d1}${rest}`;
}

/** Обратное преобразование — для симулятора и тестов. */
export function encodeDtc(code: string): [number, number] {
  const letter = DTC_LETTER.indexOf(code[0].toUpperCase());
  const d1 = Number(code[1]);
  const rest = parseInt(code.slice(2), 16);
  return [(letter << 6) | (d1 << 4) | (rest >> 8), rest & 0xff];
}

// ───────────── Разбор ответов ISO-TP ─────────────

/**
 * Собирает полезные данные по блокам. Понимает ответы с заголовками (ATH1, "7E8 06 43 01 04 20 00 00")
 * и без них (ATH0: одиночный кадр "430104200000" или multi-frame "00A" / "0: …" / "1: …").
 */
export function collectByEcu(raw: string, rxIds?: string[]): Map<string, number[]> {
  const lines = cleanLines(raw).map((l) => l.replace(/\s+/g, ''));
  const out = new Map<string, number[]>();
  const expected = new Map<string, number>();
  const bytesOf = (hex: string) => (hex.match(/../g) ?? []).map((h) => parseInt(h, 16));

  const isRx = rxIds ? (l: string) => rxIds.includes(l.slice(0, 3)) && /^[0-9A-F]{5,}$/.test(l) : (l: string) => /^7E[8-F][0-9A-F]{2,}$/.test(l);
  const withHeaders = lines.filter(isRx);
  if (withHeaders.length > 0) {
    for (const l of withHeaders) {
      const ecu = l.slice(0, 3);
      const frame = bytesOf(l.slice(3));
      const pci = frame[0] >> 4;
      const acc = out.get(ecu) ?? [];
      if (pci === 0) {
        // Новое сообщение заменяет прежнее: «7F 19 78» (ждите) → затем настоящий ответ.
        acc.length = 0;
        expected.delete(ecu);
        acc.push(...frame.slice(1, 1 + (frame[0] & 0x0f)));
      } else if (pci === 1) {
        expected.set(ecu, ((frame[0] & 0x0f) << 8) | frame[1]);
        acc.length = 0;
        acc.push(...frame.slice(2));
      } else if (pci === 2) {
        acc.push(...frame.slice(1));
      }
      out.set(ecu, acc);
    }
    for (const [ecu, len] of expected) out.set(ecu, out.get(ecu)!.slice(0, len));
    return out;
  }

  // Без заголовков: блоки не различить — считаем, что ответ один (от «OBD»).
  const isLen = (l: string) => /^[0-9A-F]{3}$/.test(l);
  const lenLine = lines.find(isLen);
  const hex = lines
    .filter((l) => !isLen(l))
    .map((l) => l.replace(/^[0-9A-F]:/, ''))
    .filter((l) => /^[0-9A-F]+$/.test(l))
    .join('');
  if (!hex) return out;
  const bytes = bytesOf(hex);
  out.set('OBD', lenLine ? bytes.slice(0, parseInt(lenLine, 16)) : bytes);
  return out;
}

/** Ошибки ELM в ответе (NO DATA, CAN ERROR…) — режим не поддержан или нет связи с шиной. */
const isElmError = (raw: string) => /NO DATA|UNABLE|CAN ERROR|BUS|STOPPED|\?|ERROR/.test(cleanLines(raw).join(' '));

/** Коды DTC из ответа режима 03/07/0A конкретного блока. */
export function parseDtcPayload(payload: number[], mode: number): string[] | null {
  const respMode = mode + 0x40;
  const i = payload.indexOf(respMode);
  if (i !== 0) return null;
  let data = payload.slice(1);
  // На CAN после байта режима идёт количество кодов; у K-Line/J1850 его нет (тогда длина чётная).
  if (data.length % 2 === 1) {
    const count = data[0];
    data = count * 2 <= data.length - 1 ? data.slice(1, 1 + count * 2) : data.slice(1);
  }
  const codes: string[] = [];
  for (let k = 0; k + 1 < data.length; k += 2) {
    const c = decodeDtc(data[k], data[k + 1]);
    if (c && !codes.includes(c)) codes.push(c);
  }
  return codes;
}

const MONITOR_LABEL: Record<MonitorKey, string> = {
  misfire: 'Пропуски воспламенения',
  fuelSystem: 'Топливная система',
  components: 'Компоненты',
  catalyst: 'Катализатор',
  heatedCatalyst: 'Подогрев катализатора',
  evap: 'Система EVAP',
  secondaryAir: 'Вторичный воздух',
  o2Sensor: 'Кислородные датчики',
  o2Heater: 'Подогрев O₂-датчиков',
  egrVvt: 'EGR / VVT',
};

/** Mode 01 PID 01: 41 01 A B C D. Бит «incomplete» = 1 — монитор ещё не пройден. */
export function parseMilStatus(payload: number[]): MilStatus | null {
  if (payload[0] !== 0x41 || payload[1] !== 0x01 || payload.length < 6) return null;
  const [, , A, B, C, D] = payload;
  const mons: MonitorStatus[] = [];
  const push = (key: MonitorKey, availBit: boolean, incompleteBit: boolean) => {
    if (availBit) mons.push({ key, label: MONITOR_LABEL[key], complete: !incompleteBit });
  };
  const bit = (v: number, n: number) => ((v >> n) & 1) === 1;
  push('misfire', bit(B, 0), bit(B, 4));
  push('fuelSystem', bit(B, 1), bit(B, 5));
  push('components', bit(B, 2), bit(B, 6));
  const compression = bit(B, 3);
  if (!compression) {
    push('catalyst', bit(C, 0), bit(D, 0));
    push('heatedCatalyst', bit(C, 1), bit(D, 1));
    push('evap', bit(C, 2), bit(D, 2));
    push('secondaryAir', bit(C, 3), bit(D, 3));
    push('o2Sensor', bit(C, 5), bit(D, 5));
    push('o2Heater', bit(C, 6), bit(D, 6));
    push('egrVvt', bit(C, 7), bit(D, 7));
  }
  return { milOn: bit(A, 7), storedCount: A & 0x7f, ignition: compression ? 'compression' : 'spark', monitors: mons };
}

// ───────────── Сценарии ─────────────

async function withHeaders<T>(t: ObdTransport, fn: () => Promise<T>): Promise<T> {
  // Broadcast + автоприём, заголовки для разделения ответов по блокам.
  await t.send('ATSH 7DF');
  await t.send('ATAR');
  await t.send('ATH1');
  try {
    return await fn();
  } finally {
    if (t.isConnected()) await t.send('ATH0').catch(() => undefined);
  }
}

function entry(code: string, kind: DtcKind, ecu: string, demo: boolean): DtcEntry {
  return { code, kind, ecu, ecuName: ecuName(ecu), description: describeDtc(code), category: dtcCategory(code), demo, source: 'obd' };
}

// ───────────── UDS 0x19 02 ─────────────

export interface UdsDtc {
  code: string;
  failureType: string;
  status: number;
}

/** Ответ 59 02 <маска доступности> [DTC_hi DTC_mid FTB status]×N. */
export function parseUdsDtcs(payload: number[]): UdsDtc[] | null {
  if (payload[0] !== 0x59 || payload[1] !== 0x02) return null;
  const out: UdsDtc[] = [];
  for (let i = 3; i + 3 < payload.length; i += 4) {
    const code = decodeDtc(payload[i], payload[i + 1]);
    const status = payload[i + 3];
    if (!code || status === 0) continue;
    out.push({ code, failureType: payload[i + 2].toString(16).toUpperCase().padStart(2, '0'), status });
  }
  return out;
}

/**
 * Статус DTC (ISO 14229-1): bit0 testFailed, bit2 pendingDTC, bit3 confirmedDTC.
 * Подтверждён и падает сейчас → «Активная»; подтверждён, но сейчас в норме → «В памяти»; иначе — «Отложенная».
 */
export function udsKind(status: number): DtcKind | null {
  const failed = (status & 0x01) !== 0;
  const pending = (status & 0x04) !== 0;
  const confirmed = (status & 0x08) !== 0;
  if (confirmed) return failed ? 'stored' : 'history';
  if (pending || failed) return 'pending';
  return null;
}

const NRC_TEXT: Record<number, string> = {
  0x11: 'сервис не поддерживается',
  0x12: 'функция не поддерживается',
  0x22: 'условия не выполнены',
  0x31: 'запрос вне диапазона',
  0x7f: 'не поддерживается в текущей сессии',
};

async function readUdsModule(t: ObdTransport, m: UdsModule, demo: boolean): Promise<{ status: ModuleStatus; dtcs: DtcEntry[] }> {
  // Фильтр приёма на ответ блока и явный Flow Control на его адрес — для многокадровых ответов.
  await t.send(`ATSH ${m.tx}`);
  await t.send(`ATCRA ${m.rx}`);
  await t.send(`ATFCSH ${m.tx}`);
  await t.send('ATFCSD 300000');
  await t.send('ATFCSM 1');
  const ask = async (cmd: string) => collectByEcu(await t.send(cmd, SCAN_TIMEOUT_MS), [m.rx]).get(m.rx);

  let p = await ask('19020D'); // testFailed | pending | confirmed
  if (p?.[0] === 0x7f && p[2] === 0x31) p = await ask('1902FF'); // часть блоков принимает только «все биты»
  const base: ModuleStatus = { tx: m.tx, name: m.name, responded: false, count: 0 };
  if (!p) return { status: base, dtcs: [] };
  if (p[0] === 0x7f) {
    return { status: { ...base, responded: true, error: NRC_TEXT[p[2]] ?? `отказ 0x${p[2]?.toString(16).toUpperCase()}` }, dtcs: [] };
  }
  const list = parseUdsDtcs(p);
  if (!list) return { status: { ...base, responded: true, error: 'неожиданный ответ' }, dtcs: [] };
  const dtcs: DtcEntry[] = [];
  for (const d of list) {
    const kind = udsKind(d.status);
    if (!kind) continue;
    dtcs.push({
      code: d.code,
      kind,
      ecu: m.rx,
      ecuName: m.name,
      failureType: d.failureType,
      status: d.status,
      description: describeDtc(d.code),
      category: dtcCategory(d.code),
      demo,
      source: 'uds',
    });
  }
  return { status: { ...base, responded: true, count: dtcs.length }, dtcs };
}

/** Обход блоков по UDS. Ошибка одного блока не прерывает остальные. */
export async function scanUdsModules(
  t: ObdTransport,
  opts: { demo?: boolean; modules?: UdsModule[]; onProgress?: (text: string) => void } = {},
): Promise<{ modules: ModuleStatus[]; dtcs: DtcEntry[] }> {
  const modules: ModuleStatus[] = [];
  const dtcs: DtcEntry[] = [];
  try {
    for (const m of opts.modules ?? UDS_MODULES) {
      opts.onProgress?.(m.name);
      try {
        const r = await readUdsModule(t, m, !!opts.demo);
        modules.push(r.status);
        dtcs.push(...r.dtcs);
      } catch (e) {
        if (!t.isConnected()) throw e;
        modules.push({ tx: m.tx, name: m.name, responded: false, count: 0, error: e instanceof Error ? e.message : String(e) });
      }
    }
  } finally {
    if (t.isConnected()) {
      await t.send('ATFCSM 0').catch(() => undefined);
      await t.send('ATSH 7DF').catch(() => undefined);
      await t.send('ATAR').catch(() => undefined);
    }
  }
  return { modules, dtcs };
}

/** Полное сканирование: ATRV, 0101, 03, 07, 0A. Транспорт должен быть свободен (опрос на паузе). */
export async function scanDtc(
  t: ObdTransport,
  opts: { demo?: boolean; uds?: boolean; onProgress?: (text: string) => void } = {},
): Promise<DtcScanResult> {
  const demo = !!opts.demo;
  const voltage = parseVoltage(await t.send('ATRV'));

  return withHeaders(t, async () => {
    const ecus = new Set<string>();
    let milOn = false;
    let storedCount = 0;
    let monitors: MonitorStatus[] = [];
    let monitorsFrom: string | undefined;

    opts.onProgress?.('OBD-II: двигатель и АКПП');
    const r01 = await t.send('0101', SCAN_TIMEOUT_MS);
    for (const [ecu, p] of collectByEcu(r01)) {
      const st = parseMilStatus(p);
      if (!st) continue;
      ecus.add(ecu);
      milOn ||= st.milOn;
      storedCount += st.storedCount;
      // Мониторы показываем от двигателя (7E8): у АКПП обычно только «Компоненты».
      if (monitorsFrom !== '7E8' && (ecu === '7E8' || st.monitors.length > monitors.length)) {
        monitors = st.monitors;
        monitorsFrom = ecu;
      }
    }
    if (ecus.size === 0 && isElmError(r01)) {
      throw new Error('Блоки не ответили на 0101. Проверьте, что зажигание включено.');
    }

    const dtcs: DtcEntry[] = [];
    const unsupported: DtcKind[] = [];
    const modes: [DtcKind, string][] = [
      ['stored', '03'],
      ['pending', '07'],
      ['permanent', '0A'],
    ];
    for (const [kind, cmd] of modes) {
      const raw = await t.send(cmd, SCAN_TIMEOUT_MS);
      let any = false;
      for (const [ecu, p] of collectByEcu(raw)) {
        const codes = parseDtcPayload(p, parseInt(cmd, 16));
        if (!codes) continue;
        any = true;
        ecus.add(ecu);
        for (const c of codes) dtcs.push(entry(c, kind, ecu, demo));
      }
      if (!any) unsupported.push(kind);
    }

    const uds = opts.uds === false ? { modules: [], dtcs: [] } : await scanUdsModules(t, { demo, onProgress: opts.onProgress });
    dtcs.push(...uds.dtcs);

    return {
      at: Date.now(),
      voltage,
      milOn,
      storedCount,
      monitors,
      dtcs,
      ecus: [...ecus].sort(),
      unsupported,
      modules: uds.modules,
      demo,
    };
  });
}

/** Mode 04: сброс DTC и freeze frame, гасит Check Engine. Возвращает блоки, подтвердившие сброс. */
export async function clearDtc(t: ObdTransport): Promise<string[]> {
  return withHeaders(t, async () => {
    const raw = await t.send('04', CLEAR_TIMEOUT_MS);
    const ok: string[] = [];
    let refused: string | undefined;
    for (const [ecu, p] of collectByEcu(raw)) {
      if (p[0] === 0x44) ok.push(ecu);
      else if (p[0] === 0x7f && p[1] === 0x04) refused = p[2] === 0x22 ? 'условия не выполнены (заглушите двигатель, зажигание ON)' : `код отказа 0x${p[2]?.toString(16)}`;
    }
    if (ok.length === 0) throw new Error(refused ? `Блок отказал в сбросе: ${refused}` : 'Нет подтверждения сброса от блоков');
    return ok;
  });
}

/** Ссылка для поиска расшифровки неизвестного кода. */
export const dtcSearchUrl = (code: string) =>
  `https://www.google.com/search?q=${encodeURIComponent(`${code} Mazda 3 2019 2.5 Skyactiv`)}`;
