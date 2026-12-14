/// <reference types="web-bluetooth" />
/**
 * BLE-канал к ELM327 (Vgate vLinker FD+) через стандартный Web Bluetooth (`navigator.bluetooth`).
 * Используется в веб-сборке / PWA (iPhone — браузер Bluefy, десктоп — Chrome/Edge).
 * Нативная сборка берёт bleManager.native.ts (react-native-ble-plx) — Metro выбирает файл по платформе.
 *
 * Поведение очереди совпадает с native-версией: команды строго по одной, следующая уходит только
 * после приглашения '>' от адаптера или по таймауту.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BleStatus, FoundDevice, ObdBleApi } from './bleTypes';
import { TransportTimeoutError } from './transport';

export type { BleStatus, FoundDevice } from './bleTypes';

const LAST_DEVICE_KEY = 'mazda3obd.lastDeviceId';
const DEFAULT_TIMEOUT_MS = 2500;
/** Без согласованного MTU BLE гарантированно пропускает 20 байт за запись. */
const WRITE_CHUNK = 20;
const RECONNECT_ATTEMPTS = 3;

/**
 * Сервисы vLinker FD+ / клонов ELM327. Web Bluetooth отдаёт только сервисы, перечисленные здесь
 * (при acceptAllDevices фильтров нет, поэтому без optionalServices доступа не будет ни к одному).
 */
export const VLINKER_SERVICES: BluetoothServiceUUID[] = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000fff0-0000-1000-8000-00805f9b34fb',
];

interface PendingCommand {
  cmd: string;
  resolve: (resp: string) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const bytesToAscii = (view: DataView) => {
  let s = '';
  for (let i = 0; i < view.byteLength; i++) s += String.fromCharCode(view.getUint8(i));
  return s;
};
const asciiToBytes = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export class ObdBleManager implements ObdBleApi {
  readonly supportsScan = false;

  private device?: BluetoothDevice;
  private writeChar?: BluetoothRemoteGATTCharacteristic;
  private notifyChar?: BluetoothRemoteGATTCharacteristic;
  private rxBuffer = '';
  private pending?: PendingCommand;
  private queue: Promise<unknown> = Promise.resolve();
  private statusListeners = new Set<(s: BleStatus, info?: string) => void>();
  private userDisconnect = false;

  // ───────────── статус ─────────────

  onStatus(cb: (s: BleStatus, info?: string) => void): () => void {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  private emit(s: BleStatus, info?: string) {
    this.statusListeners.forEach((cb) => cb(s, info));
  }

  isConnected(): boolean {
    return !!this.device?.gatt?.connected && !!this.writeChar;
  }

  get deviceName(): string | undefined {
    return this.device?.name ?? undefined;
  }

  private bluetooth(): Bluetooth {
    if (typeof navigator === 'undefined' || !navigator.bluetooth) {
      throw new Error('Web Bluetooth недоступен. На iPhone откройте приложение в браузере Bluefy.');
    }
    return navigator.bluetooth;
  }

  // ───────────── выбор устройства и подключение ─────────────

  /**
   * Открывает системный выбор BLE-устройства. Вызов navigator.bluetooth.requestDevice()
   * происходит СИНХРОННО (до первого await), поэтому метод нужно вызывать прямо из onClick —
   * иначе iOS/Bluefy и Chrome отклонят запрос как сделанный без жеста пользователя.
   */
  requestAndConnect(): Promise<void> {
    let request: Promise<BluetoothDevice>;
    try {
      request = this.bluetooth().requestDevice({
        acceptAllDevices: true,
        optionalServices: VLINKER_SERVICES,
      });
    } catch (e) {
      this.emit('error', errMsg(e));
      return Promise.reject(e);
    }
    this.emit('scanning');
    return request.then(
      (dev) => this.connectDevice(dev),
      (e: unknown) => {
        // NotFoundError — пользователь закрыл окно выбора, это не ошибка.
        if (e instanceof DOMException && e.name === 'NotFoundError') {
          this.emit('idle');
        } else {
          this.emit('error', errMsg(e));
        }
        throw e;
      },
    );
  }

  async getLastDeviceId(): Promise<string | null> {
    return AsyncStorage.getItem(LAST_DEVICE_KEY);
  }

  /**
   * Переподключение к последнему адаптеру без окна выбора. Работает, если браузер
   * поддерживает navigator.bluetooth.getDevices() (разрешение сохраняется между сессиями).
   */
  async autoConnect(): Promise<boolean> {
    const id = await this.getLastDeviceId();
    if (!id || typeof navigator === 'undefined' || !navigator.bluetooth?.getDevices) return false;
    try {
      const devices = await navigator.bluetooth.getDevices();
      const dev = devices.find((d) => d.id === id);
      if (!dev) return false;
      await this.connectDevice(dev);
      return true;
    } catch {
      return false;
    }
  }

  async connect(deviceId: string): Promise<void> {
    if (this.device?.id === deviceId) return this.connectDevice(this.device);
    const devices = (await navigator.bluetooth?.getDevices?.()) ?? [];
    const dev = devices.find((d) => d.id === deviceId);
    if (!dev) throw new Error('Адаптер не найден — выберите его заново кнопкой «Подключить»');
    return this.connectDevice(dev);
  }

  private async connectDevice(dev: BluetoothDevice): Promise<void> {
    this.userDisconnect = false;
    this.emit('connecting', dev.name ?? undefined);
    try {
      if (this.device && this.device !== dev) this.cleanup();
      this.device = dev;
      dev.removeEventListener('gattserverdisconnected', this.onGattDisconnected);
      dev.addEventListener('gattserverdisconnected', this.onGattDisconnected);

      if (!dev.gatt) throw new Error('У устройства нет GATT-сервера');
      const server = await dev.gatt.connect();
      await this.resolveCharacteristics(server);
      await AsyncStorage.setItem(LAST_DEVICE_KEY, dev.id);
      this.emit('connected', dev.name ?? dev.id);
    } catch (e) {
      this.cleanup();
      this.emit('error', errMsg(e));
      throw e;
    }
  }

  /**
   * Автоопределение GATT: перебираем доступные сервисы и ищем пару характеристик
   * notify (ответы ELM327) + write / writeWithoutResponse (команды), предпочитая один сервис
   * и порядок VLINKER_SERVICES.
   */
  private async resolveCharacteristics(server: BluetoothRemoteGATTServer): Promise<void> {
    const services = await server.getPrimaryServices();
    type Cand = {
      write?: BluetoothRemoteGATTCharacteristic;
      notify?: BluetoothRemoteGATTCharacteristic;
      score: number;
    };
    const cands: Cand[] = [];
    for (const s of services) {
      let chars: BluetoothRemoteGATTCharacteristic[];
      try {
        chars = await s.getCharacteristics();
      } catch {
        continue;
      }
      const canWrite = (c: BluetoothRemoteGATTCharacteristic) => c.properties.write || c.properties.writeWithoutResponse;
      const canNotify = (c: BluetoothRemoteGATTCharacteristic) => c.properties.notify || c.properties.indicate;
      const write =
        chars.find((c) => c.properties.writeWithoutResponse && canNotify(c)) ??
        chars.find((c) => c.properties.writeWithoutResponse) ??
        chars.find(canWrite);
      const notify = chars.find((c) => c.properties.notify) ?? chars.find((c) => c.properties.indicate);
      const pref = VLINKER_SERVICES.indexOf(s.uuid.toLowerCase());
      cands.push({ write, notify, score: (write ? 2 : 0) + (notify ? 2 : 0) + (pref >= 0 ? 10 - pref : 0) });
    }
    cands.sort((a, b) => b.score - a.score);
    const best = cands.find((c) => c.write && c.notify);
    if (!best?.write || !best.notify) {
      throw new Error('Не найдены характеристики Write/Notify у адаптера (проверьте, что это vLinker / ELM327 BLE)');
    }

    this.notifyChar?.removeEventListener('characteristicvaluechanged', this.onNotify);
    this.writeChar = best.write;
    this.notifyChar = best.notify;
    best.notify.addEventListener('characteristicvaluechanged', this.onNotify);
    await best.notify.startNotifications();
  }

  private onNotify = (ev: Event) => {
    const value = (ev.target as BluetoothRemoteGATTCharacteristic).value;
    if (value) this.onData(bytesToAscii(value));
  };

  private onGattDisconnected = () => {
    const wasUser = this.userDisconnect;
    const dev = this.device;
    this.dropLink();
    this.emit('disconnected');
    if (!wasUser && dev) void this.reconnect(dev);
  };

  /** Тихое переподключение к тому же устройству (жест пользователя для этого не нужен). */
  private async reconnect(dev: BluetoothDevice) {
    for (let i = 1; i <= RECONNECT_ATTEMPTS; i++) {
      await new Promise((r) => setTimeout(r, 2000 * i));
      if (this.userDisconnect || this.isConnected()) return;
      try {
        await this.connectDevice(dev);
        return;
      } catch {
        // следующая попытка
      }
    }
    this.emit('disconnected', 'Не удалось переподключиться — нажмите «Подключить»');
  }

  /** Сбрасывает характеристики и отклоняет ожидающую команду, но помнит устройство. */
  private dropLink() {
    this.notifyChar?.removeEventListener('characteristicvaluechanged', this.onNotify);
    this.notifyChar = undefined;
    this.writeChar = undefined;
    this.rxBuffer = '';
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error('Соединение разорвано'));
      this.pending = undefined;
    }
  }

  private cleanup() {
    this.dropLink();
    this.device?.removeEventListener('gattserverdisconnected', this.onGattDisconnected);
    this.device = undefined;
  }

  async disconnect(): Promise<void> {
    this.userDisconnect = true;
    const dev = this.device;
    this.cleanup();
    if (dev?.gatt?.connected) dev.gatt.disconnect();
    this.emit('idle');
  }

  async forgetDevice(): Promise<void> {
    const dev = this.device;
    await this.disconnect();
    await AsyncStorage.removeItem(LAST_DEVICE_KEY);
    await dev?.forget?.().catch(() => undefined);
  }

  /** Фонового сканирования в Web Bluetooth нет — только системный выбор (requestAndConnect). */
  scan(_onFound: (d: FoundDevice) => void, _durationMs?: number): Promise<void> {
    return Promise.reject(new Error('В браузере поиск идёт через системное окно выбора — нажмите «Подключить»'));
  }

  stopScan() {}

  // ───────────── очередь команд ─────────────

  private onData(chunk: string) {
    this.rxBuffer += chunk;
    const idx = this.rxBuffer.indexOf('>');
    if (idx < 0 || !this.pending) {
      // Остаток после таймаута: копим до '>', затем отбрасываем.
      if (idx >= 0) this.rxBuffer = this.rxBuffer.slice(idx + 1);
      return;
    }
    const resp = this.rxBuffer.slice(0, idx);
    this.rxBuffer = this.rxBuffer.slice(idx + 1);
    const p = this.pending;
    this.pending = undefined;
    clearTimeout(p.timer);
    p.resolve(resp);
  }

  private async write(data: string) {
    const ch = this.writeChar;
    if (!ch) throw new Error('Адаптер не подключён');
    const bytes = asciiToBytes(data);
    for (let i = 0; i < bytes.length; i += WRITE_CHUNK) {
      const part = bytes.slice(i, i + WRITE_CHUNK);
      if (ch.properties.writeWithoutResponse && ch.writeValueWithoutResponse) await ch.writeValueWithoutResponse(part);
      else if (ch.writeValueWithResponse) await ch.writeValueWithResponse(part);
      else await ch.writeValue(part); // старые реализации (в т.ч. ранние версии Bluefy)
    }
  }

  /**
   * Команды выполняются строго по одной: следующая уходит только после '>'
   * от адаптера (или таймаута), что исключает наложение пакетов.
   */
  send(cmd: string, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
    const run = () =>
      new Promise<string>((resolve, reject) => {
        if (!this.isConnected()) {
          reject(new Error('Адаптер не подключён'));
          return;
        }
        this.rxBuffer = '';
        const timer = setTimeout(() => {
          if (this.pending?.timer === timer) this.pending = undefined;
          reject(new TransportTimeoutError(cmd, timeoutMs));
        }, timeoutMs);
        this.pending = { cmd, resolve, reject, timer };
        this.write(cmd + '\r').catch((e: unknown) => {
          clearTimeout(timer);
          this.pending = undefined;
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      });
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}

/** Синглтон на всё приложение. */
let instance: ObdBleManager | undefined;
export const getBleManager = (): ObdBleManager => (instance ??= new ObdBleManager());
