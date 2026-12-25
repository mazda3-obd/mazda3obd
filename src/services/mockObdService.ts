import {
  ABS_TX,
  ECUS,
  EcuId,
  FINAL_DRIVES,
  GEAR_BYTE_MAP,
  GEAR_RATIOS,
  AWD_PROBE_PIDS,
  PIDS,
  TCC_BYTE_MAP,
  TccState,
  TIRE_CIRCUMFERENCE_M,
} from '../config/mazdaPids';
import { AIR_FUEL_RATIO, rxFor } from '../config/mazdaPids';
import { ECU_FIRMWARE_LIST } from '../config/udsModules';
import { encodeDtc } from './dtcService';
import { ObdTransport } from './transport';

/**
 * Симулятор ELM327 + Mazda 3 AWD. Отвечает «сырыми» HEX-строками в формате
 * адаптера после ATE0/ATS0/ATH0 (например "410D3C\r\r>"), поэтому весь путь
 * разбора (obdParser / obdPoller) работает так же, как с реальной машиной.
 *
 * Сценарий (~70 с, по кругу): стоянка P → старт с места с перебросом тяги назад →
 * разгон D1–D6 → круиз с блокировкой ГДТ → серия поворотов → торможение → остановка →
 * двигатель заглушен 13 с (журнал поездок закрывает поездку после 10 с с rpm = 0).
 *
 * Диагностика (Mode 01 PID 01 / 03 / 07 / 0A / 04): MIL выключен, одна отложенная
 * тестовая ошибка P0420, EVAP-монитор не пройден. После сброса (04) коды исчезают,
 * а мониторы становятся «не пройден», как на реальной машине.
 */

type Phase = 'park' | 'launch' | 'cruise' | 'corners' | 'brake' | 'stop' | 'off';

const SCENARIO: { phase: Phase; duration: number; targetKmh: number }[] = [
  { phase: 'park', duration: 5, targetKmh: 0 },
  { phase: 'launch', duration: 16, targetKmh: 105 },
  { phase: 'cruise', duration: 18, targetKmh: 105 },
  { phase: 'corners', duration: 14, targetKmh: 60 },
  { phase: 'brake', duration: 10, targetKmh: 0 },
  { phase: 'stop', duration: 6, targetKmh: 0 },
  { phase: 'off', duration: 13, targetKmh: 0 },
];
const SCENARIO_LEN = SCENARIO.reduce((s, p) => s + p.duration, 0);

/** Скорости переключений вверх (км/ч) при разгоне: D1→D2 на 20 и т.д. */
const UPSHIFT_KMH = [20, 38, 58, 78, 95];
const DOWNSHIFT_HYST_KMH = 6;

const inverse = <T extends string>(m: Record<number, T>) => {
  const r = {} as Record<T, number>;
  for (const [k, v] of Object.entries(m)) r[v] = Number(k);
  return r;
};
const GEAR_TO_BYTE = inverse(GEAR_BYTE_MAP);
const TCC_TO_BYTE = inverse<TccState>(TCC_BYTE_MAP);

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const approach = (cur: number, target: number, maxStep: number) =>
  cur + clamp(target - cur, -maxStep, maxStep);
const hex = (n: number, bytes = 1) =>
  clamp(Math.round(n), 0, 256 ** bytes - 1).toString(16).toUpperCase().padStart(bytes * 2, '0');
const noise = (amp: number) => (Math.random() - 0.5) * 2 * amp;

interface SimState {
  t: number; // время сценария, с
  phase: Phase;
  speed: number; // км/ч
  /** Одометр, км (PID 01A6). */
  odoKm: number;
  accel: number; // м/с²
  gear: number; // 0 = P/N, 1..6
  selector: 'P' | 'R' | 'N' | 'D';
  rpm: number;
  throttle: number; // 0..1
  tcc: TccState;
  shiftTimer: number;
  awdDuty: number; // % на заднюю ось
  coolant: number;
  oil: number;
  atf: number;
  awdOil: number;
  iat: number;
  fuelPct: number;
  /** Время работы двигателя, с (PID 011F). */
  runtime: number;
  tireP: [number, number, number, number]; // кПа
  tireT: [number, number, number, number]; // °C
}

export class MockObdService implements ObdTransport {
  private header: EcuId | 'OTHER' = 'BROADCAST';
  /** Сырой заголовок ATSH — для UDS-блоков, которых нет в ECUS. */
  private rawTx = '7DF';
  private lastTick = Date.now();
  private connected = true;
  /** ATH1: показывать CAN-заголовки и PCI-байты (нужно диагностике для разделения блоков). */
  private headers = false;
  private dtc = {
    stored: [] as string[],
    pending: ['P0420'],
    permanent: [] as string[],
    /** Биты «не завершён» для байта D PID 01 (катализатор, EVAP, O₂, подогрев O₂, EGR/VVT). */
    incomplete: 0x04,
  };
  private s: SimState = {
    t: 0,
    phase: 'park',
    speed: 0,
    odoKm: 41_250.3,
    accel: 0,
    gear: 0,
    selector: 'P',
    rpm: 780,
    throttle: 0,
    tcc: 'OPEN',
    shiftTimer: 0,
    awdDuty: 0,
    coolant: 22,
    oil: 18,
    atf: 16,
    awdOil: 15,
    iat: 24,
    fuelPct: 72,
    runtime: 754,
    // Холодные шины; RR чуть спущена, чтобы показать предупреждение.
    tireP: [235, 236, 233, 212],
    tireT: [16, 16, 15, 15],
  };

  isConnected() {
    return this.connected;
  }

  disconnect() {
    this.connected = false;
  }

  async send(cmd: string): Promise<string> {
    this.tick();
    // Имитация задержки BLE + шины CAN.
    await new Promise((r) => setTimeout(r, 12 + Math.random() * 18));
    // «221100 1» — запрос с числом ожидаемых ответов (ELM327): число отбрасывается.
    const c = cmd.trim().toUpperCase();
    return this.respond((/^AT/.test(c) ? c : c.replace(/\s+[1-9]$/, '')).replace(/\s+/g, '')) + '\r\r>';
  }

  // ───────────── AT-команды и PID-ы ─────────────

  private respond(c: string): string {
    if (c === 'ATZ') return '\r\rELM327 v1.5';
    if (c === 'ATRV') return (this.s.rpm > 400 ? 14.1 + noise(0.15) : 12.5 + noise(0.05)).toFixed(1) + 'V';
    if (c === 'ATH1' || c === 'ATH0') {
      this.headers = c === 'ATH1';
      return 'OK';
    }
    if (c.startsWith('ATSH')) {
      const tx = c.slice(4);
      if (!/^[0-7][0-9A-F]{2}$/.test(tx)) return '?';
      this.rawTx = tx;
      this.header = (Object.keys(ECUS) as EcuId[]).find((k) => ECUS[k].tx === tx) ?? 'OTHER';
      return 'OK';
    }
    if (c.startsWith('AT')) return 'OK';

    if (c.startsWith('1902')) return this.udsDtc(c);
    const sup = this.supportedPids(c);
    if (sup !== undefined) return sup;
    if (c === '1003' || c === '1001') {
      // Смена диагностической сессии: отвечают те же блоки, что и на Tester Present.
      const alive = ['PCM', 'TCM', 'AWD', 'IC'].includes(this.header) || this.rawTx === ABS_TX;
      if (!alive) return 'NO DATA';
      const data = [0x50, parseInt(c.slice(2), 16), 0x00, 0x32, 0x01, 0xf4];
      return (this.headers ? this.isoTp(rxFor(this.rawTx), data) : this.isoTp('', data)).join('\r');
    }
    if (c === '3E00') {
      // Tester Present: отвечают двигатель, АКПП, AWD, приборка и ABS.
      const alive = ['PCM', 'TCM', 'AWD', 'IC'].includes(this.header) || this.rawTx === ABS_TX;
      if (!alive) return 'NO DATA';
      return (this.headers ? this.isoTp(rxFor(this.rawTx), [0x7e, 0x00]) : ['7E00']).join('\r');
    }
    if (c === '22F188') {
      // Номер калибровки: многокадровый ответ 62 F1 88 + ASCII, добитый нулями.
      const fw = ECU_FIRMWARE_LIST.find((m) => m.tx === this.rawTx)?.demo;
      if (!fw) return 'NO DATA';
      const data = [0x62, 0xf1, 0x88, ...[...fw].map((ch) => ch.charCodeAt(0)), ...Array(24 - fw.length).fill(0)];
      return (this.headers ? this.isoTp(rxFor(this.rawTx), data) : this.isoTp('', data)).join('\r');
    }
    // «Разведка»: несколько номеров в одном запросе и несуществующие номера у блоков на связи.
    if (/^22([0-9A-F]{4})+$/.test(c)) {
      const dids = c.slice(2).match(/.{4}/g) ?? [];
      const alive = ['PCM', 'TCM', 'AWD', 'IC'].includes(this.header) || this.rawTx === ABS_TX;
      if (dids.length > 1) {
        const hit = dids.find((d) => !/7F22|NO DATA/.test(this.respond('22' + d)));
        return alive ? this.respond('22' + (hit ?? 'FFFF')) : 'NO DATA';
      }
      const known = PIDS.some((p) => p.command === c) || (AWD_PROBE_PIDS as readonly string[]).includes(c);
      if (alive && !known) return (this.headers ? this.isoTp(rxFor(this.rawTx), [0x7f, 0x22, 0x31]) : ['7F2231']).join('\r');
    }
    const diag = this.diagnostics(c);
    if (diag !== undefined) return diag;

    if (c === '01A6') {
      if (this.header !== 'BROADCAST' && this.header !== 'PCM') return 'NO DATA';
      const v = Math.round(this.s.odoKm * 10);
      return '41A6' + [v >>> 24, (v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff].map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join('');
    }
    // Блок AWD (7B7): из кандидатов автоподбора отвечает только 221E22 — ток соленоида, мА.
    if ((AWD_PROBE_PIDS as readonly string[]).includes(c)) {
      if (this.header !== 'AWD' || c !== '221E22') return 'NO DATA';
      return '621E22' + hex(this.awdCurrent() * 1000, 2);
    }
    const def = PIDS.find((p) => p.command === c);
    if (!def) return 'NO DATA';
    // Mode 01 отвечает только на broadcast/PCM, UDS — только свой блок (TCM дублирует PCM).
    const mode01 = c.startsWith('01');
    const accepts = mode01
      ? this.header === 'BROADCAST' || this.header === 'PCM'
      : this.header === def.ecu || (def.fallbackEcu !== undefined && this.header === def.fallbackEcu);
    if (!accepts) return 'NO DATA';

    const data = this.encode(def.key);
    if (data === undefined) return 'NO DATA';
    const prefix = (parseInt(c.slice(0, 2), 16) + 0x40).toString(16).toUpperCase() + c.slice(2);
    return prefix + data;
  }

  /** Mode 01 PID 00/20/40…: битовая карта поддерживаемых PID (двигатель; АКПП — только 01). */
  private supportedPids(c: string): string | undefined {
    const m = c.match(/^01([02468ACE]0)$/);
    if (!m) return undefined;
    if (this.header !== 'BROADCAST' && this.header !== 'PCM') return 'NO DATA';
    const base = parseInt(m[1], 16);
    const own = [0x01, 0xa6, ...PIDS.filter((p) => p.command.startsWith('01')).map((p) => parseInt(p.command.slice(2), 16))];
    const inRange = own.filter((x) => x > base && x <= base + 0x20);
    if (own.some((x) => x > base + 0x20)) inRange.push(base + 0x20);
    if (inRange.length === 0) return 'NO DATA';
    const bits = [0, 0, 0, 0];
    for (const x of inRange) {
      const i = x - base - 1;
      bits[i >> 3] |= 0x80 >> (i & 7);
    }
    const pcm = [0x41, base, ...bits];
    if (!this.headers) return hex(0x41) + hex(base) + bits.map((b) => hex(b)).join('');
    const lines = this.isoTp('7E8', pcm);
    if (base === 0) lines.push(...this.isoTp('7E9', [0x41, 0x00, 0x80, 0x00, 0x00, 0x00]));
    return lines.join('\r');
  }

  // ───────────── Диагностика ─────────────

  private diagnostics(c: string): string | undefined {
    if (!['0101', '03', '07', '0A', '04'].includes(c)) return undefined;
    if (this.header !== 'BROADCAST' && this.header !== 'PCM') return 'NO DATA';
    const d = this.dtc;
    const codes = (list: string[]) => [list.length, ...list.flatMap(encodeDtc)];
    // PCM: двигатель. TCM: только монитор «Компоненты», ошибок нет.
    let pcm: number[];
    let tcm: number[];
    switch (c) {
      case '0101':
        pcm = [0x41, 0x01, d.stored.length & 0x7f, 0x07, 0xe5, d.incomplete];
        tcm = [0x41, 0x01, 0x00, 0x04, 0x00, 0x00];
        break;
      case '03':
        pcm = [0x43, ...codes(d.stored)];
        tcm = [0x43, 0x00];
        break;
      case '07':
        pcm = [0x47, ...codes(d.pending)];
        tcm = [0x47, 0x00];
        break;
      case '0A':
        pcm = [0x4a, ...codes(d.permanent)];
        tcm = [0x4a, 0x00];
        break;
      default: // 04
        d.stored = [];
        d.pending = [];
        d.incomplete = 0xe5; // после сброса все мониторы «не пройден»
        pcm = [0x44];
        tcm = [0x44];
    }
    if (!this.headers) return this.isoTp('', pcm).join('\r');
    return [...this.isoTp('7E8', pcm), ...this.isoTp('7E9', tcm)].join('\r');
  }

  /**
   * UDS 19 02 по блокам: AWD/ABS — два демо-кода (многокадровый ответ), приборка — пусто,
   * BCM отвергает маску 0D (NRC 31) и отвечает на FF, остальные адреса молчат.
   * Mode 04 эти коды не стирает — как и на машине.
   */
  private udsDtc(c: string): string {
    const tx = this.rawTx;
    const rec = (code: string, ftb: number, status: number) => [...encodeDtc(code), ftb, status];
    let data: number[] | undefined;
    if (tx === ABS_TX) data = [0x59, 0x02, 0xff, ...rec('U0100', 0x00, 0x28), ...rec('U0401', 0x68, 0x24)];
    else if (tx === ECUS.AWD.tx) data = [0x59, 0x02, 0xff];
    else if (tx === ECUS.IC.tx) data = [0x59, 0x02, 0xff];
    else if (tx === '726') data = c === '19020D' ? [0x7f, 0x19, 0x31] : [0x59, 0x02, 0xff];
    if (!data) return 'NO DATA';
    const rx = rxFor(tx);
    return (this.headers ? this.isoTp(rx, data) : this.isoTp('', data)).join('\r');
  }

  /** Кадры ISO 15765-2 в формате вывода ELM327 (с заголовками или без). */
  private isoTp(ecu: string, data: number[]): string[] {
    const h = (arr: number[]) => arr.map((b) => hex(b)).join('');
    if (data.length <= 7) {
      if (!ecu) return [h(data)];
      return [ecu + h([data.length, ...data, ...Array(7 - data.length).fill(0)])];
    }
    if (!ecu) {
      // ATH0: строка длины и пронумерованные кадры "0:", "1:" …
      const lines = [data.length.toString(16).toUpperCase().padStart(3, '0'), '0:' + h(data.slice(0, 6))];
      for (let i = 6, n = 1; i < data.length; i += 7, n++) lines.push(`${(n % 16).toString(16).toUpperCase()}:` + h(data.slice(i, i + 7)));
      return lines;
    }
    const frames = [ecu + h([0x10 | (data.length >> 8), data.length & 0xff, ...data.slice(0, 6)])];
    for (let i = 6, n = 1; i < data.length; i += 7, n++) {
      const chunk = data.slice(i, i + 7);
      frames.push(ecu + h([0x20 | (n % 16), ...chunk, ...Array(7 - chunk.length).fill(0)]));
    }
    return frames;
  }

  private encode(key: string): string | undefined {
    const s = this.s;
    switch (key) {
      case 'speed': return hex(s.speed);
      case 'rpm': return hex(s.rpm * 4, 2);
      case 'maf': return hex(this.maf() * 100, 2);
      case 'coolant': return hex(s.coolant + 40);
      case 'iat': return hex(s.iat + 40);
      case 'fuelLevel': return hex((s.fuelPct * 255) / 100);
      case 'oilTemp': return hex(Math.round((s.oil + 40) * 100), 2);
      case 'atfTemp': return hex(Math.round(s.atf * 16) & 0xffff, 2);
      case 'runtime': return hex(Math.floor(s.runtime), 2);
      // Рампа GDI: ~134 бар на холостых, до ~200 под нагрузкой; LTFT около −3 %.
      case 'railPressure': return s.rpm > 0 ? hex((134 + 70 * s.throttle + noise(0.6)) * 10, 2) : hex(0, 2);
      case 'ltft': return hex(128 + ((-3.1 + noise(0.2)) * 128) / 100);
      case 'fuelRate': return hex(this.maf() / AIR_FUEL_RATIO / 0.02, 2);
      case 'gearRaw': {
        const g = s.selector === 'D' ? String(s.gear) : s.selector;
        return GEAR_TO_BYTE[g] !== undefined ? hex(GEAR_TO_BYTE[g]) : undefined;
      }
      case 'tccRaw': return hex(TCC_TO_BYTE[s.tcc]);
      case 'awdDuty': return hex((s.awdDuty * 255) / 100);
      case 'awdCurrent': return hex(this.awdCurrent() * 1000, 2);
      case 'awdOilTemp': return hex(s.awdOil + 40);
      case 'tpPressFL': return hex(s.tireP[0] * 10, 2);
      case 'tpPressFR': return hex(s.tireP[1] * 10, 2);
      case 'tpPressRL': return hex(s.tireP[2] * 10, 2);
      case 'tpPressRR': return hex(s.tireP[3] * 10, 2);
      case 'tpTempFL': return hex(s.tireT[0] + 40);
      case 'tpTempFR': return hex(s.tireT[1] + 40);
      case 'tpTempRL': return hex(s.tireT[2] + 40);
      case 'tpTempRR': return hex(s.tireT[3] + 40);
      default: return undefined;
    }
  }

  private maf() {
    if (this.s.rpm === 0) return 0; // двигатель заглушен
    // 4-тактный 2.5 л: (об/с / 2) × 2.5 л × 1.18 г/л воздуха × нагрузка.
    const load = 0.15 + 0.85 * this.s.throttle;
    return Math.max(1.8, (this.s.rpm / 60 / 2) * 2.5 * 1.18 * load + noise(0.15));
  }

  private awdCurrent() {
    // Ток соленоида ~ доле задней оси: 0–50 % назад ↔ 0–2.5 А.
    return clamp((this.s.awdDuty / 50) * 2.5 + noise(0.01), 0, 2.5);
  }

  // ───────────── физика ─────────────

  private tick() {
    const now = Date.now();
    const dt = clamp((now - this.lastTick) / 1000, 0, 0.5);
    this.lastTick = now;
    if (dt <= 0) return;
    const s = this.s;
    s.t = (s.t + dt) % SCENARIO_LEN;

    let acc = 0;
    let phase = SCENARIO[0];
    for (const p of SCENARIO) {
      if (s.t < acc + p.duration) { phase = p; break; }
      acc += p.duration;
    }
    const phaseT = s.t - acc;
    s.phase = phase.phase;

    // Селектор
    if (s.phase === 'park') s.selector = phaseT < 3.5 ? 'P' : 'D';
    else if (s.phase === 'off') s.selector = 'P';
    else s.selector = 'D';

    // Целевая скорость и ускорение
    let target = phase.targetKmh;
    if (s.phase === 'corners') target = 60 + 12 * Math.sin(phaseT * 0.9);
    if (s.phase === 'cruise') target = 105 + 3 * Math.sin(phaseT * 0.3);
    const maxAccel = s.phase === 'launch' ? clamp(4.2 - s.speed / 40, 1.2, 4.2) : s.phase === 'brake' ? 3.5 : 1.2;
    const prevSpeed = s.speed;
    s.speed = clamp(approach(s.speed, target, maxAccel * 3.6 * dt), 0, 220);
    s.accel = ((s.speed - prevSpeed) / 3.6) / dt;
    s.odoKm += (s.speed * dt) / 3600;
    s.runtime = s.rpm > 0 ? s.runtime + dt : 0;
    s.throttle = clamp(s.accel > 0.05 ? 0.25 + s.accel / 4.5 : s.speed > 5 && s.phase !== 'brake' ? 0.24 : 0.02, 0, 1);

    // Передачи
    const prevGear = s.gear;
    if (s.selector !== 'D') s.gear = 0;
    else {
      if (s.gear === 0) s.gear = 1;
      if (s.gear < 6 && s.speed > UPSHIFT_KMH[s.gear - 1]) s.gear++;
      else if (s.gear > 1 && s.speed < UPSHIFT_KMH[s.gear - 2] - DOWNSHIFT_HYST_KMH) s.gear--;
    }
    if (s.gear !== prevGear && s.gear > 0) s.shiftTimer = 0.6;
    s.shiftTimer = Math.max(0, s.shiftTimer - dt);

    // Гидротрансформатор: блокировка с 3-й передачи вне переключений и резкого разгона.
    if (s.gear >= 3 && s.speed > 35 && s.shiftTimer === 0 && s.accel < 2.2) s.tcc = s.accel > 0.6 ? 'SLIP' : 'LOCKED';
    else s.tcc = 'OPEN';

    // Обороты
    const wheelRpm = (s.speed * 1000) / 60 / TIRE_CIRCUMFERENCE_M;
    const idle = s.coolant < 50 ? 1050 : 760;
    let targetRpm = idle;
    if (s.gear > 0 && s.speed > 1) {
      targetRpm = wheelRpm * GEAR_RATIOS[s.gear - 1] * FINAL_DRIVES[0];
      if (s.tcc === 'OPEN') targetRpm += 150 + s.throttle * 900; // проскальзывание ГДТ
      else if (s.tcc === 'SLIP') targetRpm += 60;
      targetRpm = Math.max(targetRpm, idle);
    } else if (s.selector === 'D' && s.phase === 'park') {
      targetRpm = idle - 60; // нагрузка от ГДТ на стоянке в D
    }
    s.rpm = s.phase === 'off' ? 0 : clamp(approach(s.rpm, targetRpm, 6000 * dt) + noise(8), 600, 6500);

    // i-Activ AWD: превентивная блокировка при старте, в поворотах, почти 0 на круизе.
    let awdTarget = 2;
    if (s.selector === 'D' && s.speed < 2 && s.phase === 'park') awdTarget = 30; // предподготовка муфты
    else if (s.phase === 'launch') awdTarget = clamp(50 - s.speed * 0.9, 4, 50) * (0.6 + s.throttle * 0.5);
    else if (s.phase === 'corners') awdTarget = 18 + 14 * Math.abs(Math.sin(phaseT * 0.9)) + s.throttle * 10;
    else if (s.phase === 'cruise') awdTarget = 1 + 3 * s.throttle;
    else if (s.phase === 'brake' || s.phase === 'stop') awdTarget = 0;
    s.awdDuty = clamp(approach(s.awdDuty, awdTarget, 60 * dt) + noise(0.3), 0, 50);

    // Прогрев (экспонента к рабочей температуре, ускоренная для демо)
    const load = 0.3 + s.throttle;
    const warm = (cur: number, target: number, rate: number) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
    s.coolant = warm(s.coolant, 92, 0.012 * load);
    s.oil = warm(s.oil, 100 + s.throttle * 6, 0.006 * load);
    s.atf = warm(s.atf, 82 + (s.tcc === 'OPEN' ? 6 : 0), 0.005 * load);
    s.awdOil = warm(s.awdOil, 45 + s.awdDuty * 0.8, 0.004 + s.awdDuty * 0.0002);
    s.iat = warm(s.iat, 30 + (s.speed < 10 ? 12 : 0), 0.05);

    // Расход топлива из бака (ускорено ×20 для наглядности).
    const lph = (this.maf() * 3600) / (14.7 * 745);
    s.fuelPct = Math.max(3, s.fuelPct - ((lph * dt) / 3600 / 48) * 100 * 20);
    if (s.fuelPct <= 3.5) s.fuelPct = 72;

    // Шины нагреваются от движения, давление растёт ~0.33 кПа/°C.
    for (let i = 0; i < 4; i++) {
      const targetT = 18 + s.speed * 0.16 + (i < 2 ? 3 : 0);
      const prevT = s.tireT[i];
      s.tireT[i] = warm(prevT, targetT, 0.01);
      s.tireP[i] += (s.tireT[i] - prevT) * 0.33;
    }
  }
}
