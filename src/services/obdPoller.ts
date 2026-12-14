import {
  ECU_ORDER,
  ECUS,
  EcuId,
  ELM_INIT_SEQUENCE,
  LIMITS,
  ODOMETER_PID,
  ODOMETER_POLL_MS,
  PID_BACKOFF_CYCLES,
  PID_FAIL_THRESHOLD,
  PidDef,
  PidKey,
  PIDS,
  RATE_DIVIDER,
  TccState,
  VOLTAGE_EVERY_N_CYCLES,
} from '../config/mazdaPids';
import {
  decodeGearByte,
  decodePid,
  decodeTcc,
  fuelLiters,
  gearFromRatio,
  InstantFuel,
  instantConsumption,
  kpaToBar,
  kpaToPsi,
  parseVoltage,
  TripComputer,
  TripSnapshot,
} from './obdParser';
import { ObdTransport } from './transport';

export interface WheelData {
  pressureBar?: number;
  pressurePsi?: number;
  tempC?: number;
  warn: boolean;
}

export interface ObdSnapshot {
  values: Partial<Record<PidKey, number>>;
  voltage?: number;
  gear?: string;
  gearSource: 'uds' | 'calc' | 'none';
  tcc?: TccState;
  awd: { rearPct?: number; frontPct?: number; currentA?: number; oilTempC?: number; overheat: boolean };
  fuel: {
    instant?: InstantFuel;
    levelPct?: number;
    levelL?: number;
    trip: TripSnapshot['trip'];
    total: TripSnapshot['total'];
  };
  tpms: { FL: WheelData; FR: WheelData; RL: WheelData; RR: WheelData };
  cycleMs?: number;
  /** Пробег по одометру (PID 01A6), если блок его отдаёт. */
  odometerKm?: number;
  /** Когда пробег был прочитан последний раз (мс). */
  odometerAt?: number;
  updatedAt: number;
}

interface PidState {
  fails: number;
  useFallback: boolean;
  skipUntilCycle: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Цикл опроса ELM327: инициализация, header batching (ATSH переключается только при смене
 * блока, порядок групп начинается с текущего заголовка), backoff для не отвечающих PID-ов,
 * производные величины (передача, расход, бортовой компьютер).
 */
export class ObdPoller {
  private running = false;
  /** Запрос паузы (например, на время сканирования DTC): ack — цикл остановился, release — продолжить. */
  private pauseState?: { ack: () => void; release: Promise<void>; releaseFn: () => void };
  private cycle = 0;
  private currentEcu?: EcuId;
  private values: Partial<Record<PidKey, number>> = {};
  private stamps: Partial<Record<PidKey, number>> = {};
  private pidState = new Map<PidKey, PidState>();
  private voltage?: number;
  private lastCycleMs?: number;
  private odometerKm?: number;
  private odometerAt?: number;
  /** Когда последний раз спрашивали 01A6 (успешно или нет); 0 — сразу после подключения. */
  private odometerAskedAt = 0;
  private listeners = new Set<(s: ObdSnapshot) => void>();
  private errorListeners = new Set<(e: string) => void>();

  constructor(private transport: ObdTransport, private trip: TripComputer) {}

  onSnapshot(cb: (s: ObdSnapshot) => void) {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  onError(cb: (e: string) => void) {
    this.errorListeners.add(cb);
    return () => this.errorListeners.delete(cb);
  }

  private fail(msg: string) {
    this.errorListeners.forEach((cb) => cb(msg));
  }

  async initAdapter(): Promise<void> {
    for (const step of ELM_INIT_SEQUENCE) {
      const resp = await this.transport.send(step.cmd, step.timeoutMs);
      if (step.cmd !== 'ATZ' && !/OK|ELM/i.test(resp)) {
        // ATAT1 поддерживают не все клоны — не критично.
        if (step.cmd === 'ATAT1') continue;
        throw new Error(`Адаптер не принял ${step.cmd}: ${resp.trim()}`);
      }
    }
    this.currentEcu = undefined;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.initAdapter();
    } catch (e) {
      this.running = false;
      this.fail(e instanceof Error ? e.message : String(e));
      return;
    }
    void this.loop();
  }

  stop() {
    this.running = false;
    this.trip.pause();
    this.releasePause();
  }

  /**
   * Приостанавливает фоновый опрос: промис выполняется, когда текущий цикл дошёл до конца
   * и очередь адаптера свободна для чужих команд (диагностика). Возобновление — resume().
   */
  pause(): Promise<void> {
    if (!this.running) return Promise.resolve();
    if (this.pauseState) return new Promise((r) => r()); // уже на паузе / ставится
    return new Promise<void>((ack) => {
      let releaseFn: () => void = () => undefined;
      const release = new Promise<void>((r) => (releaseFn = r));
      this.pauseState = { ack, release, releaseFn };
    });
  }

  resume() {
    // После чужих команд заголовок адаптера неизвестен — выставим заново.
    this.currentEcu = undefined;
    this.releasePause();
  }

  get isPaused(): boolean {
    return !!this.pauseState;
  }

  private releasePause() {
    const ps = this.pauseState;
    this.pauseState = undefined;
    ps?.ack(); // если цикл так и не дошёл до паузы (остановка) — не оставляем ожидающего висеть
    ps?.releaseFn();
  }

  private ecuFor(def: PidDef): EcuId {
    const st = this.pidState.get(def.key);
    return st?.useFallback && def.fallbackEcu ? def.fallbackEcu : def.ecu;
  }

  private async setHeader(ecu: EcuId) {
    if (this.currentEcu === ecu) return;
    const cfg = ECUS[ecu];
    await this.transport.send(`ATSH ${cfg.tx}`);
    // Фильтр приёма: ответ UDS-блока приходит на tx+8; для 7DF — автоприём.
    await this.transport.send(cfg.rx ? `ATCRA ${cfg.rx}` : 'ATAR');
    this.currentEcu = ecu;
  }

  /** Группирует PID-ы, которые пора опросить в этом цикле, по блокам. */
  private buildBatches(): [EcuId, PidDef[]][] {
    const groups = new Map<EcuId, PidDef[]>();
    for (const def of PIDS) {
      if (this.cycle % RATE_DIVIDER[def.rate] !== 0) continue;
      const st = this.pidState.get(def.key);
      if (st && st.skipUntilCycle > this.cycle) continue;
      const ecu = this.ecuFor(def);
      const arr = groups.get(ecu) ?? [];
      arr.push(def);
      groups.set(ecu, arr);
    }
    // Начинаем с уже выставленного заголовка, чтобы сэкономить одно переключение ATSH.
    const order = [...ECU_ORDER];
    if (this.currentEcu) {
      const i = order.indexOf(this.currentEcu);
      order.unshift(...order.splice(i, 1));
    }
    return order.filter((e) => groups.has(e)).map((e) => [e, groups.get(e)!]);
  }

  private registerFailure(def: PidDef) {
    const st = this.pidState.get(def.key) ?? { fails: 0, useFallback: false, skipUntilCycle: 0 };
    st.fails++;
    if (st.fails >= PID_FAIL_THRESHOLD) {
      st.fails = 0;
      if (def.fallbackEcu && !st.useFallback) {
        st.useFallback = true; // пробуем альтернативный блок (например, TCM совмещён с PCM)
      } else {
        st.useFallback = false;
        st.skipUntilCycle = this.cycle + PID_BACKOFF_CYCLES;
        delete this.values[def.key];
      }
    }
    this.pidState.set(def.key, st);
  }

  private async loop() {
    while (this.running) {
      if (this.pauseState) {
        const ps = this.pauseState;
        this.trip.pause();
        ps.ack();
        await ps.release;
        continue;
      }
      const t0 = Date.now();
      this.cycle++;
      try {
        for (const [ecu, defs] of this.buildBatches()) {
          if (!this.running) break;
          await this.setHeader(ecu);
          for (const def of defs) {
            if (!this.running) break;
            const raw = await this.transport.send(def.command);
            const r = decodePid(def, raw);
            if (r.ok) {
              this.values[def.key] = r.value;
              this.stamps[def.key] = Date.now();
              const st = this.pidState.get(def.key);
              if (st) st.fails = 0;
            } else {
              this.registerFailure(def);
            }
          }
        }
        if (this.running && Date.now() - this.odometerAskedAt >= ODOMETER_POLL_MS) {
          this.odometerAskedAt = Date.now();
          await this.setHeader(ODOMETER_PID.ecu);
          const r = decodePid(ODOMETER_PID, await this.transport.send(ODOMETER_PID.command));
          if (r.ok && r.value > 0) {
            this.odometerKm = r.value;
            this.odometerAt = Date.now();
          }
        }
        if (this.cycle % VOLTAGE_EVERY_N_CYCLES === 1) {
          this.voltage = parseVoltage(await this.transport.send('ATRV')) ?? this.voltage;
        }
      } catch (e) {
        if (!this.transport.isConnected()) {
          this.running = false;
          this.trip.pause();
          this.releasePause();
          this.fail('Связь с адаптером потеряна');
          return;
        }
        // Таймаут одной команды — сбрасываем заголовок и продолжаем.
        this.currentEcu = undefined;
        this.fail(e instanceof Error ? e.message : String(e));
        await sleep(200);
      }

      const { speed, maf } = this.values;
      if (speed !== undefined && maf !== undefined) {
        this.trip.update(maf, speed, Math.max(this.stamps.speed ?? 0, this.stamps.maf ?? 0));
      }
      this.lastCycleMs = Date.now() - t0;
      const snap = this.snapshot();
      this.listeners.forEach((cb) => cb(snap));
      await sleep(5); // уступаем JS-потоку
    }
  }

  snapshot(): ObdSnapshot {
    const v = this.values;
    const udsGear = decodeGearByte(v.gearRaw);
    const calcGear = udsGear ? undefined : gearFromRatio(v.rpm, v.speed);
    const rear = v.awdDuty;
    const wheel = (p?: number, t?: number): WheelData => {
      const bar = p !== undefined ? kpaToBar(p) : undefined;
      return {
        pressureBar: bar,
        pressurePsi: p !== undefined ? kpaToPsi(p) : undefined,
        tempC: t,
        warn: bar !== undefined && (bar < LIMITS.tpms.lowBar || bar > LIMITS.tpms.highBar),
      };
    };
    const t = this.trip.snapshot();
    return {
      values: { ...v },
      voltage: this.voltage,
      gear: udsGear ?? calcGear,
      gearSource: udsGear ? 'uds' : calcGear ? 'calc' : 'none',
      tcc: decodeTcc(v.tccRaw),
      awd: {
        rearPct: rear,
        frontPct: rear !== undefined ? 100 - rear : undefined,
        currentA: v.awdCurrent,
        oilTempC: v.awdOilTemp,
        overheat: (v.awdOilTemp ?? 0) > LIMITS.awdOilOverheatC,
      },
      fuel: {
        instant: instantConsumption(v.maf, v.speed),
        levelPct: v.fuelLevel,
        levelL: fuelLiters(v.fuelLevel),
        trip: t.trip,
        total: t.total,
      },
      tpms: {
        FL: wheel(v.tpPressFL, v.tpTempFL),
        FR: wheel(v.tpPressFR, v.tpTempFR),
        RL: wheel(v.tpPressRL, v.tpTempRL),
        RR: wheel(v.tpPressRR, v.tpTempRR),
      },
      cycleMs: this.lastCycleMs,
      odometerKm: this.odometerKm,
      odometerAt: this.odometerAt,
      updatedAt: Date.now(),
    };
  }
}
