/**
 * Редактируемая конфигурация: CAN-заголовки блоков, PID-ы и формулы.
 *
 * ВНИМАНИЕ: стандартные PID-ы Mode 01 (7DF) определены SAE J1979 и надёжны.
 * Mazda-специфичные UDS PID-ы (Mode 22) и их кодировки взяты из ТЗ и сообществ —
 * их нужно проверить на конкретном автомобиле (например, сверить с ForScan),
 * поэтому всё вынесено сюда: меняйте адрес, блок или формулу без правки логики.
 */

// ───────────────────────── Константы автомобиля ─────────────────────────

/** Объём топливного бака Mazda 3 AWD (BP, рынок США), л. */
export const FUEL_TANK_LITERS = 48;
/**
 * Остаток, при котором штатный запас хода Mazda показывает 0, л. Подобран по приборке:
 * 20.9 л в баке, средний 14.2 л/100 → Mazda 90 км ⇒ (20.9 − 8.1) / 14.2 × 100.
 */
export const FUEL_RESERVE_L = 8;
/**
 * Расход для запаса хода — как у Mazda: всё сожжённое топливо (прогрев и холостой ход тоже)
 * на пройденные километры, скользящим средним по отрезкам segmentKm.
 */
export const RANGE_CONSUMPTION = {
  /** Старт до обучения: зима, короткие поездки. */
  defaultL100: 12,
  minL100: 5.5,
  maxL100: 20,
  /** Один отрезок с долгим прогревом может быть «дорогим» — ограничиваем, чтобы не дёргал среднее. */
  maxSegmentL100: 30,
  /** Длина отрезка, после которого среднее обновляется, км. Набирается и через несколько коротких поездок. */
  segmentKm: 5,
  /** Вес нового отрезка: память ~25 км. */
  alpha: 0.2,
};
/** Стехиометрическое соотношение воздух/топливо для бензина. */
export const AIR_FUEL_RATIO = 14.7;
/** Плотность бензина, г/л. */
export const FUEL_DENSITY_G_PER_L = 745;

/** Передаточные числа 6-ступенчатой АКПП Mazda FW6A-EL (Skyactiv-Drive). */
export const GEAR_RATIOS = [3.552, 2.022, 1.452, 1.0, 0.708, 0.599] as const;
/** Возможные главные пары (проверяются обе, выбирается лучшее совпадение). */
export const FINAL_DRIVES = [4.325, 4.09] as const;
/** Длина окружности колеса, м (215/45 R18: Ø ≈ 650.7 мм → 2.044 м). */
export const TIRE_CIRCUMFERENCE_M = 2.044;
/** Допустимое отклонение при подборе передачи по RPM/Speed. */
export const GEAR_MATCH_TOLERANCE = 0.12;

// ───────────────────────── Пороги предупреждений ─────────────────────────

export const LIMITS = {
  awdOilOverheatC: 110,
  engineOil: { coldBelow: 60, normalMax: 115, hotAbove: 120 },
  atf: { coldBelow: 40, normalMax: 100, hotAbove: 105 },
  /** Правдоподобный диапазон температуры масла АКПП; всё вне его — сбой датчика или заглушка. */
  atfValid: { min: -40, max: 180 },
  coolant: { coldBelow: 70, hotAbove: 105 },
  tpms: { lowBar: 2.2, highBar: 2.7 },
  /** Долгосрочная коррекция топлива: за пределами ±12 % — повод проверить подсос воздуха или форсунки. */
  ltftWarnPct: 12,
};

// ───────────────────────── Блоки (CAN-заголовки) ─────────────────────────

export type EcuId = 'BROADCAST' | 'PCM' | 'TCM' | 'AWD' | 'IC';

export interface EcuConfig {
  label: string;
  /** Заголовок запроса (ATSH). */
  tx: string;
  /** ID ответа для фильтра ATCRA. undefined → ATAR (автоприём, для 7DF). */
  rx?: string;
}

/**
 * 7B7 на этой машине, вероятно, задний кузовной блок (RBCM), а не AWD: адрес муфты ещё не найден.
 * Альтернативные адреса модуля AWD: подставьте рабочий в ECUS.AWD.tx. Ответ — на адрес + 8 (7B7 → 7BF).
 */
export const AWD_HEADER_ALTERNATIVES = ['7B7', '760', '761', '703'] as const;
/** ABS / DSC — отдельный блок, коды читаются по UDS. */
export const ABS_TX = '760';

/** Ответ UDS-блока на 11-битной шине обычно приходит на ID = запрос + 8. */
export const rxFor = (tx: string): string =>
  (parseInt(tx, 16) + 8).toString(16).toUpperCase().padStart(3, '0');

export const ECUS: Record<EcuId, EcuConfig> = {
  BROADCAST: { label: 'OBD-II broadcast', tx: '7DF' },
  PCM: { label: 'PCM (двигатель)', tx: '7E0', rx: rxFor('7E0') },
  TCM: { label: 'TCM (АКПП)', tx: '7E1', rx: rxFor('7E1') },
  AWD: { label: '4WD / i-Activ AWD', tx: AWD_HEADER_ALTERNATIVES[0], rx: rxFor(AWD_HEADER_ALTERNATIVES[0]) },
  IC: { label: 'IC (приборка / TPMS)', tx: '720', rx: rxFor('720') },
};

/** Порядок обхода групп внутри цикла опроса (header batching). */
export const ECU_ORDER: EcuId[] = ['BROADCAST', 'PCM', 'TCM', 'AWD', 'IC'];

// ───────────────────────── Инициализация ELM327 ─────────────────────────

export const ELM_INIT_SEQUENCE: { cmd: string; timeoutMs?: number }[] = [
  { cmd: 'ATZ', timeoutMs: 4000 },
  { cmd: 'ATE0' },
  { cmd: 'ATL0' },
  { cmd: 'ATS0' },
  { cmd: 'ATH0' },
  { cmd: 'ATSP6' },
  { cmd: 'ATAT1' }, // адаптивный таймаут ответа
];

// ───────────────────────── Кодировки статусов ─────────────────────────

/** Байт UDS 221E12 → передача. Проверьте на своём авто и поправьте. */
export const GEAR_BYTE_MAP: Record<number, string> = {
  0x00: 'P',
  0x01: '1',
  0x02: '2',
  0x03: '3',
  0x04: '4',
  0x05: '5',
  0x06: '6',
  0x0a: 'R',
  0x0b: 'N',
  // Mazda 3 BP 2.5 AWD (2019): в Park блок отдаёт 0x46 (дамп 15.12.2026).
  0x46: 'P',
};

export type TccState = 'LOCKED' | 'SLIP' | 'OPEN';
/** Байт UDS 221E1F → состояние гидротрансформатора. */
export const TCC_BYTE_MAP: Record<number, TccState> = {
  0x00: 'OPEN',
  0x01: 'SLIP',
  0x02: 'LOCKED',
};

// ───────────────────────── PID-ы ─────────────────────────

export type PidKey =
  | 'speed'
  | 'rpm'
  | 'coolant'
  | 'iat'
  | 'fuelLevel'
  | 'maf'
  | 'fuelRate'
  | 'runtime'
  | 'railPressure'
  | 'ltft'
  | 'oilTemp'
  | 'atfTemp'
  | 'gearRaw'
  | 'tccRaw'
  | 'awdDuty'
  | 'awdCurrent'
  | 'awdOilTemp'
  | 'tpPressFL'
  | 'tpPressFR'
  | 'tpPressRL'
  | 'tpPressRR'
  | 'tpTempFL'
  | 'tpTempFR'
  | 'tpTempRL'
  | 'tpTempRR'
  | 'odometer';

/** fast — каждый цикл, medium — каждый 5-й, slow — каждый 15-й. */
export type PollRate = 'fast' | 'medium' | 'slow';
export const RATE_DIVIDER: Record<PollRate, number> = { fast: 1, medium: 5, slow: 15 };

export interface PidDef {
  key: PidKey;
  label: string;
  ecu: EcuId;
  /** Блок, на который переключиться, если основной не отвечает. */
  fallbackEcu?: EcuId;
  /** Полная команда: режим + PID, напр. '010D' или '221310'. */
  command: string;
  /** Минимальное число байт данных после эха режима/PID. */
  bytes: number;
  unit: string;
  rate: PollRate;
  decode: (d: number[]) => number;
  /** Проверка правдоподобия: блок ответил, но значение — заглушка или вне диапазона → значения нет. */
  valid?: (v: number) => boolean;
}

const A = (d: number[]) => d[0];
const AB = (d: number[]) => d[0] * 256 + d[1];

/** Знаковое 16-битное: 0xFFFE → -2, а не 65534 (холодный пуск). */
export const toInt16 = (raw: number) => (raw > 32767 ? raw - 65536 : raw);

/**
 * Температура масла АКПП: 2 байта, знаковое Int16, signed / 16 °C (без смещения −40).
 * Дампы Mazda 3 BP: FF E2 → −1.9 °C при −7 °C на улице; 03 8B → 56.7 °C при ОЖ 68 °C и масле ДВС 65 °C.
 * Прежнее деление на 10 давало для 03 8B 90.7 °C. Шкала 1/16 — как в формулах 221E1C для Ford и Mazda CX-9.
 * 0x7FFF — служебная заглушка блока («нет значения»).
 */
export function decodeAtfTemp(d: number[]): number {
  const raw = AB(d);
  if (raw === 0x7fff) return NaN;
  return toInt16(raw) / 16;
}

/** Пересчёт значений, сохранённых по старой формуле (signed / 10), в signed / 16. */
export const rescaleLegacyAtf = <T extends number | null>(v: T): T => (v === null ? v : (((v as number) * 10) / 16 as T));

export const isValidAtfTemp = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= LIMITS.atfValid.min && v <= LIMITS.atfValid.max;

/** Давление шины: (A*256+B)/10 → кПа. */
const tpPress = (d: number[]) => AB(d) / 10;
const tpTemp = (d: number[]) => A(d) - 40;

export const PIDS: PidDef[] = [
  // ── Базовые (7DF, SAE J1979) ──
  { key: 'speed', label: 'Скорость', ecu: 'BROADCAST', command: '010D', bytes: 1, unit: 'km/h', rate: 'fast', decode: A },
  { key: 'rpm', label: 'Обороты', ecu: 'BROADCAST', command: '010C', bytes: 2, unit: 'rpm', rate: 'fast', decode: (d) => AB(d) / 4 },
  { key: 'maf', label: 'MAF', ecu: 'BROADCAST', command: '0110', bytes: 2, unit: 'g/s', rate: 'fast', decode: (d) => AB(d) / 100 },
  // Engine Fuel Rate (SAE J1979): A,B — двигатель, C,D — автомобиль; 0.02 г/с на единицу. ЭБУ BP отдаёт 019D вместо 015E.
  { key: 'fuelRate', label: 'Расход топлива', ecu: 'BROADCAST', command: '019D', bytes: 2, unit: 'g/s', rate: 'fast', decode: (d) => AB(d) * 0.02, valid: (v) => v >= 0 && v <= 40 },
  { key: 'coolant', label: 'ОЖ', ecu: 'BROADCAST', command: '0105', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },
  { key: 'iat', label: 'Впуск', ecu: 'BROADCAST', command: '010F', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },
  { key: 'runtime', label: 'Работа ДВС', ecu: 'BROADCAST', command: '011F', bytes: 2, unit: 's', rate: 'medium', decode: AB },
  // Fuel rail gauge pressure (GDI): (A*256+B)*10 кПа → бар. Дамп: 05 3E → 134 бар на холостых.
  { key: 'railPressure', label: 'Топливная рампа', ecu: 'BROADCAST', command: '0123', bytes: 2, unit: 'bar', rate: 'medium', decode: (d) => (AB(d) * 10) / 100 },
  // Долгосрочная коррекция топлива, банк 1. Дамп: 76 → −7.8 %.
  { key: 'ltft', label: 'Коррекция LTFT', ecu: 'BROADCAST', command: '0107', bytes: 1, unit: '%', rate: 'medium', decode: (d) => ((A(d) - 128) * 100) / 128 },
  { key: 'fuelLevel', label: 'Топливо', ecu: 'BROADCAST', command: '012F', bytes: 1, unit: '%', rate: 'slow', decode: (d) => (A(d) * 100) / 255 },

  // ── PCM / TCM (UDS Mode 22) ──
  // Масло ДВС: (A*256+B)/100 − 40. Журналы 15–19.12.2026: 10 E8 → 3.3 °C, 12 1D → 6.4 °C (холодный пуск, ОЖ 17–19 °C),
  // 23 62 → 50.6 °C (ОЖ 60 °C). Прежняя формула A − 40 давала −24…−5 °C.
  { key: 'oilTemp', label: 'Масло ДВС', ecu: 'PCM', command: '221310', bytes: 2, unit: '°C', rate: 'medium', decode: (d) => AB(d) / 100 - 40 },
  { key: 'atfTemp', label: 'Масло АКПП', ecu: 'TCM', fallbackEcu: 'PCM', command: '221E1C', bytes: 2, unit: '°C', rate: 'medium', decode: decodeAtfTemp, valid: isValidAtfTemp },
  { key: 'gearRaw', label: 'Передача', ecu: 'TCM', fallbackEcu: 'PCM', command: '221E12', bytes: 1, unit: '', rate: 'fast', decode: A },
  // TCC отдаёт блок двигателя (7E0 → 62 1E 1F …), АКПП отвечает отказом.
  { key: 'tccRaw', label: 'TCC', ecu: 'PCM', command: '221E1F', bytes: 1, unit: '', rate: 'fast', decode: A },

  // ── i-Activ AWD (распределение тяги — PID подбирается автоматически, см. AWD_PROBE_PIDS) ──
  { key: 'awdOilTemp', label: 'Масло муфты', ecu: 'AWD', command: '221E32', bytes: 1, unit: '°C', rate: 'medium', decode: (d) => A(d) - 40 },

  // ── TPMS (IC 720) ──
  { key: 'tpPressFL', label: 'Давл. ПЛ', ecu: 'IC', command: '222A05', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpPressFR', label: 'Давл. ПП', ecu: 'IC', command: '222A06', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpPressRL', label: 'Давл. ЗЛ', ecu: 'IC', command: '222A07', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpPressRR', label: 'Давл. ЗП', ecu: 'IC', command: '222A08', bytes: 2, unit: 'kPa', rate: 'slow', decode: tpPress },
  { key: 'tpTempFL', label: 'Темп. ПЛ', ecu: 'IC', command: '222A0A', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
  { key: 'tpTempFR', label: 'Темп. ПП', ecu: 'IC', command: '222A0B', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
  { key: 'tpTempRL', label: 'Темп. ЗЛ', ecu: 'IC', command: '222A0C', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
  { key: 'tpTempRR', label: 'Темп. ЗП', ecu: 'IC', command: '222A0D', bytes: 1, unit: '°C', rate: 'slow', decode: tpTemp },
];

/**
 * Общий пробег одометра — стандартный PID 01A6 (SAE J1979, 4 байта, 0.1 км).
 * Опрашивается отдельно от циклов: сразу после подключения и затем раз в ODOMETER_POLL_MS.
 * Не все блоки PCM его поддерживают — тогда пробег ведётся по журналу поездок или вручную.
 */
export const ODOMETER_PID: PidDef = {
  key: 'odometer',
  label: 'Пробег',
  ecu: 'BROADCAST',
  command: '01A6',
  bytes: 4,
  unit: 'km',
  rate: 'slow',
  decode: (d) => (d[0] * 16777216 + d[1] * 65536 + d[2] * 256 + d[3]) / 10,
};
export const ODOMETER_POLL_MS = 60_000;

// ───────────────────────── i-Activ AWD: автоподбор PID ─────────────────────────

/**
 * Кандидаты PID блока AWD (7B7 → ответ 7BF). При подключении перебираются по порядку,
 * первый с положительным ответом 62 … запоминается (localStorage) и опрашивается дальше.
 */
export const AWD_PROBE_PIDS = ['221E18', '221E1A', '221E22', '221E24', '222001', '220301'] as const;
export const AWD_PID_STORAGE_KEY = 'mazda3obd.awdPid.v1';
/** Если ни один PID не ответил (зажигание выключено) — повторить перебор через это время. */
export const AWD_REPROBE_MS = 120_000;

/** Что отдаёт найденный PID: 1 байт — % блокировки муфты, 2 байта и больше — ток соленоида (мА). */
export type AwdPidKind = 'lockPct' | 'current';
export interface AwdPidChoice {
  tx: string;
  command: string;
  kind: AwdPidKind;
}
export const awdKindFor = (dataBytes: number): AwdPidKind => (dataBytes >= 2 ? 'current' : 'lockPct');

/** Пересчёт в долю задней оси: блокировка 0–100 % и ток 0–2.5 А → 0–50 % назад. */
export const AWD_SPLIT = { maxRearPct: 50, maxCurrentA: 2.5 };

export function awdPidDef(choice: AwdPidChoice): PidDef {
  return choice.kind === 'current'
    ? { key: 'awdCurrent', label: 'Ток соленоида AWD', ecu: 'AWD', command: choice.command, bytes: 2, unit: 'A', rate: 'fast', decode: (d) => AB(d) / 1000, valid: (v) => v >= 0 && v <= 5 }
    : { key: 'awdDuty', label: 'Блокировка муфты AWD', ecu: 'AWD', command: choice.command, bytes: 1, unit: '%', rate: 'fast', decode: (d) => (A(d) * 100) / 255 };
}

/** Доля тяги на заднюю ось, %. */
export function awdRearPct(lockPct?: number, currentA?: number): number | undefined {
  const { maxRearPct, maxCurrentA } = AWD_SPLIT;
  if (lockPct !== undefined) return Math.min(maxRearPct, Math.max(0, (lockPct / 100) * maxRearPct));
  if (currentA !== undefined) return Math.min(maxRearPct, Math.max(0, (currentA / maxCurrentA) * maxRearPct));
  return undefined;
}

/** Как часто запрашивать напряжение (ATRV), в циклах. */
export const VOLTAGE_EVERY_N_CYCLES = 10;
/** Сколько NO DATA подряд, прежде чем переключиться на fallbackEcu / приостановить PID. */
export const PID_FAIL_THRESHOLD = 3;
/** На сколько циклов «заглушить» не отвечающий PID. */
export const PID_BACKOFF_CYCLES = 50;
