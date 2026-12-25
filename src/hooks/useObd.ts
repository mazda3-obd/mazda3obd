import { useCallback, useEffect, useRef, useState } from 'react';
import { storage } from '../utils/storage';
import { BleStatus, getBleManager } from '../services/bleManager';
import { MockObdService } from '../services/mockObdService';
import { ObdPoller, ObdSnapshot } from '../services/obdPoller';
import { RangeConsumption, TripComputer } from '../services/obdParser';
import { ObdTransport } from '../services/transport';
import { useMaintenanceStore } from '../store/maintenanceStore';
import { useTripStore } from '../store/tripStore';

const DEMO_KEY = 'mazda3obd.demoMode';
/** Последний снимок с машины — показывается, пока адаптер не подключён. */
const LAST_KEY = 'mazda3obd.lastSnapshot.v1';
const LAST_SAVE_MS = 5_000;

/** Для хранения: без мгновенных значений, которые без связи вводят в заблуждение. */
function toSaved(s: ObdSnapshot): ObdSnapshot {
  const { speed, rpm, ...values } = s.values;
  void speed;
  void rpm;
  return {
    ...s,
    values,
    gear: undefined,
    gearSource: 'none',
    tcc: undefined,
    cycleMs: undefined,
    awd: { ...s.awd, rearPct: undefined, frontPct: undefined, currentA: undefined },
    fuel: { ...s.fuel, instant: undefined },
  };
}

/**
 * Дописывает новый снимок к сохранённому: после выключения зажигания адаптер ещё на связи,
 * блоки молчат, и опрос выбрасывает значения. Пропавшее (топливо, температуры, шины, пробег)
 * остаётся последним известным, а не стирается.
 */
export function mergeSaved(prev: ObdSnapshot | undefined, next: ObdSnapshot): ObdSnapshot {
  if (!prev) return next;
  const keep = <T>(n: T | undefined, p: T | undefined) => (n !== undefined ? n : p);
  const wheel = (k: keyof ObdSnapshot['tpms']) => {
    const n = next.tpms[k];
    const p = prev.tpms[k];
    return n.pressureBar !== undefined || n.tempC !== undefined ? n : p;
  };
  const fuelKnown = next.fuel.levelPct !== undefined;
  return {
    ...next,
    values: { ...prev.values, ...next.values },
    voltage: keep(next.voltage, prev.voltage),
    awd: { ...next.awd, oilTempC: keep(next.awd.oilTempC, prev.awd.oilTempC), pid: keep(next.awd.pid, prev.awd.pid) },
    fuel: {
      ...next.fuel,
      levelPct: fuelKnown ? next.fuel.levelPct : prev.fuel.levelPct,
      levelL: fuelKnown ? next.fuel.levelL : prev.fuel.levelL,
      rangeKm: fuelKnown ? next.fuel.rangeKm : prev.fuel.rangeKm,
      rangeAvgL100: keep(next.fuel.rangeAvgL100, prev.fuel.rangeAvgL100),
    },
    tpms: { FL: wheel('FL'), FR: wheel('FR'), RL: wheel('RL'), RR: wheel('RR') },
    odometerKm: keep(next.odometerKm, prev.odometerKm),
    odometerAt: keep(next.odometerAt, prev.odometerAt),
  };
}

function loadSaved(raw: string | null): ObdSnapshot | undefined {
  try {
    const s = raw ? (JSON.parse(raw) as ObdSnapshot) : undefined;
    return s && typeof s.updatedAt === 'number' && s.values && s.fuel && s.tpms && s.awd ? s : undefined;
  } catch {
    return undefined;
  }
}
const UI_THROTTLE_MS = 200;

export type LinkStatus = BleStatus | 'initializing' | 'demo';

/** Один бортовой компьютер на приложение: переживает переключение Demo/BLE. */
const trip = new TripComputer();
/** Средний расход для запаса хода — тоже один на приложение, хранится между подключениями. */
const rangeAvg = new RangeConsumption();
const tripLoaded = Promise.all([trip.load(), rangeAvg.load()]);

/** Последний снимок для журнала пришёл из симулятора — демо-поездки не прибавляются к пробегу. */
let lastSampleFromDemo = false;

/** Каждый цикл опроса (без троттлинга UI) — в журнал поездок; пробег из OBD — в регламент ТО. */
function feedTripLog(s: ObdSnapshot, demo: boolean) {
  lastSampleFromDemo = demo;
  if (!demo && s.odometerKm !== undefined && s.odometerAt !== undefined) {
    const m = useMaintenanceStore.getState();
    if (m.lastObdAt !== s.odometerAt) m.setObdOdometer(s.odometerKm, s.odometerAt);
  }
  useTripStore.getState().ingest({
    t: s.updatedAt,
    rpm: s.values.rpm,
    speedKmh: s.values.speed,
    fuelLh: s.fuel.instant?.litersPerHour,
    atfTempC: s.values.atfTemp,
    awdRearPct: s.awd.rearPct,
    odometerKm: s.odometerKm,
    odometerAt: s.odometerAt,
    runtimeSec: s.values.runtime,
    runtimeAt: s.runtimeAt,
    avgL100: s.fuel.rangeAvgL100,
    demo,
  });
}

export function useObd() {
  const [demo, setDemoState] = useState<boolean | undefined>(undefined);
  const [status, setStatus] = useState<LinkStatus>('idle');
  const [statusInfo, setStatusInfo] = useState<string | undefined>();
  const [snapshot, setSnapshot] = useState<ObdSnapshot | undefined>();
  const [saved, setSaved] = useState<ObdSnapshot | undefined>();
  /** Последний реальный снимок, ещё не записанный в хранилище. */
  const pendingRef = useRef<ObdSnapshot | undefined>(undefined);
  /** Сохранённый снимок — основа для дописывания (setSaved асинхронный). */
  const savedRef = useRef<ObdSnapshot | undefined>(undefined);
  const lastSaveRef = useRef(0);
  const pollerRef = useRef<ObdPoller | undefined>(undefined);
  /** Канал, по которому идёт текущий опрос (симулятор или BLE) — для диагностики. */
  const transportRef = useRef<ObdTransport | undefined>(undefined);
  const exclusiveRef = useRef(false);
  const lastUi = useRef(0);
  /** Выход из демо ради ручного подключения: эффект режима не должен запускать autoConnect. */
  const manualConnectRef = useRef(false);
  const demoRef = useRef<boolean | undefined>(undefined);
  demoRef.current = demo;

  const flushSaved = useCallback(() => {
    const s = pendingRef.current;
    if (!s) return;
    pendingRef.current = undefined;
    lastSaveRef.current = Date.now();
    const v = mergeSaved(savedRef.current, toSaved(s));
    savedRef.current = v;
    setSaved(v);
    void storage.setItem(LAST_KEY, JSON.stringify(v)).catch(() => undefined);
  }, []);

  const stopPoller = useCallback(() => {
    flushSaved();
    pollerRef.current?.stop();
    pollerRef.current = undefined;
    transportRef.current = undefined;
  }, [flushSaved]);

  const startPoller = useCallback(
    async (transport: ConstructorParameters<typeof ObdPoller>[0]) => {
      stopPoller();
      // Ссылку выставляем до await, чтобы параллельный вызов увидел, что опрос уже запускается.
      const demo = transport instanceof MockObdService;
      // Демо считает расход на своём счётчике в памяти — общий средний и запас хода не портятся.
      const p = new ObdPoller(transport, demo ? new TripComputer(false) : trip, { persistAwd: !demo, range: demo ? new RangeConsumption(false) : rangeAvg });
      pollerRef.current = p;
      transportRef.current = transport;
      await tripLoaded;
      if (pollerRef.current !== p) return; // за время ожидания запустили другой опрос
      p.onSnapshot((s) => {
        feedTripLog(s, demo);
        const now = Date.now();
        if (!demo) {
          pendingRef.current = s;
          if (now - lastSaveRef.current >= LAST_SAVE_MS) flushSaved();
        }
        if (now - lastUi.current >= UI_THROTTLE_MS) {
          lastUi.current = now;
          setSnapshot(s);
        }
      });
      p.onError((e) => setStatusInfo(e));
      setSnapshot(p.snapshot());
      await p.start();
    },
    [stopPoller, flushSaved],
  );

  // Загрузка режима и последних данных при старте
  useEffect(() => {
    (async () => {
      const restored = loadSaved(await storage.getItem(LAST_KEY).catch(() => null));
      // Запись могла уже начаться (быстрое подключение) — дописываем к ней, а не затираем.
      savedRef.current = savedRef.current ? mergeSaved(restored, savedRef.current) : restored;
      setSaved(savedRef.current);
      const saved = await storage.getItem(DEMO_KEY);
      const lastDev = await getBleManager().getLastDeviceId().catch(() => null);
      // Первый запуск без сохранённого адаптера — сразу демо.
      setDemoState(saved !== null ? saved === '1' : !lastDev);
    })();
  }, []);

  // Подписка на статус BLE
  useEffect(() => {
    const ble = getBleManager();
    return ble.onStatus((s, info) => {
      if (pollerRef.current && s === 'disconnected') stopPoller();
      setStatus((prev) => (prev === 'demo' ? prev : s));
      setStatusInfo(info);
      // Тихое переподключение адаптера: опрос нужно запустить заново.
      if (s === 'connected' && !pollerRef.current && demoRef.current === false && !manualConnectRef.current) {
        void startPoller(ble).then(() => setStatus('connected'));
      }
    });
  }, [stopPoller, startPoller]);


  // Переключение режимов
  useEffect(() => {
    if (demo === undefined) return;
    let cancelled = false;
    if (demo) {
      void getBleManager().disconnect();
      setStatus('demo');
      setStatusInfo('Симулятор');
      void startPoller(new MockObdService());
    } else {
      stopPoller();
      setSnapshot(undefined);
      if (manualConnectRef.current) {
        // Идёт подключение через окно выбора (connectChooser) — статус ведёт оно.
        manualConnectRef.current = false;
        return;
      }
      setStatus('idle');
      setStatusInfo(undefined);
      (async () => {
        const ble = getBleManager();
        setStatus('connecting');
        const ok = await ble.autoConnect().catch(() => false);
        if (cancelled) return;
        if (ok) {
          setStatus('initializing');
          if (!pollerRef.current) await startPoller(ble);
          setStatus('connected');
        } else {
          setStatus('idle');
        }
      })();
    }
    return () => {
      cancelled = true;
    };
  }, [demo, startPoller, stopPoller]);

  useEffect(() => () => stopPoller(), [stopPoller]);

  // Закрытие вкладки / уход в фон — дописываем последний снимок.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHide = () => flushSaved();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flushSaved]);

  // Блок не отдаёт пробег (01A6) — к последнему известному прибавляется каждая завершённая поездка.
  useEffect(
    () =>
      useTripStore.subscribe((st, prev) => {
        const r = st.history[0];
        if (!r || r === prev.history[0] || st.history.length < prev.history.length || lastSampleFromDemo) return;
        useMaintenanceStore.getState().addTripDistance(r.distanceKm, r.startTime, r.endTime);
      }),
    [],
  );

  // Нет данных дольше порога (адаптер выдернули, связь пропала) — журнал закроет поездку сам.
  useEffect(() => {
    const id = setInterval(() => useTripStore.getState().checkStale(Date.now()), 5_000);
    return () => clearInterval(id);
  }, []);

  /**
   * Монопольный доступ к адаптеру (диагностика): фоновый опрос ставится на паузу,
   * fn получает свободную очередь команд, после — опрос продолжается.
   */
  const runExclusive = useCallback(async <T,>(fn: (t: ObdTransport, demo: boolean) => Promise<T>): Promise<T> => {
    const p = pollerRef.current;
    const t = transportRef.current;
    if (!p || !t || !t.isConnected()) throw new Error('Адаптер не подключён. Подключитесь или включите Демо.');
    if (exclusiveRef.current) throw new Error('Диагностика уже выполняется');
    exclusiveRef.current = true;
    // Журнал датчиков идёт минутами: поездка на это время не закрывается, путь досчитается по одометру.
    useTripStore.getState().suspend();
    try {
      await p.pause();
      return await fn(t, t instanceof MockObdService);
    } finally {
      p.resume();
      useTripStore.getState().resumeAfterSuspend();
      exclusiveRef.current = false;
    }
  }, []);

  /**
   * Web Bluetooth: системный выбор адаптера. Вызывать ПРЯМО из onClick — внутри
   * requestDevice() стартует синхронно, до первого await (требование user gesture в iOS/Bluefy).
   */
  const connectChooser = useCallback(() => {
    const ble = getBleManager();
    const chooser = ble.requestAndConnect(); // ← первым делом, в том же тике, что и клик
    if (demo) {
      manualConnectRef.current = true;
      setDemoState(false);
      void storage.setItem(DEMO_KEY, '0');
    }
    setStatus('scanning');
    setStatusInfo(undefined);
    chooser.then(
      async () => {
        setStatus('initializing');
        if (!pollerRef.current) await startPoller(ble);
        setStatus('connected');
      },
      () => {
        // Отмена выбора или ошибка — статус уже выставлен через onStatus.
      },
    );
  }, [demo, startPoller]);

  const setDemo = useCallback((v: boolean) => {
    setDemoState(v);
    void storage.setItem(DEMO_KEY, v ? '1' : '0');
  }, []);


  const disconnect = useCallback(async () => {
    stopPoller();
    await getBleManager().disconnect();
  }, [stopPoller]);

  const resetTrip = useCallback(async () => {
    await trip.resetTrip();
    if (pollerRef.current) setSnapshot(pollerRef.current.snapshot());
  }, []);

  const resetAll = useCallback(async () => {
    await trip.resetAll();
    if (pollerRef.current) setSnapshot(pollerRef.current.snapshot());
  }, []);

  return {
    demo: demo ?? false,
    setDemo,
    status,
    statusInfo,
    snapshot,
    /** Последние данные с машины, когда живых нет (не в демо). */
    savedSnapshot: !demo && !snapshot ? saved : undefined,
    connectChooser,
    disconnect,
    resetTrip,
    resetAll,
    runExclusive,
  };
}
