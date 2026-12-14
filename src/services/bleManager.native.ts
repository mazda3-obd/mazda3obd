import { PermissionsAndroid, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BleManager, Characteristic, Device, State, Subscription } from 'react-native-ble-plx';
import { asciiToBase64, base64ToAscii } from '../utils/base64';
import { BleStatus, FoundDevice, ObdBleApi } from './bleTypes';
import { TransportTimeoutError } from './transport';

export type { BleStatus, FoundDevice } from './bleTypes';

const LAST_DEVICE_KEY = 'mazda3obd.lastDeviceId';
const NAME_FILTER = /vlink|obd|ios-vlink/i;
const DEFAULT_TIMEOUT_MS = 2500;
/** BLE без увеличенного MTU гарантированно пропускает 20 байт за запись. */
const WRITE_CHUNK = 20;

interface PendingCommand {
  cmd: string;
  resolve: (resp: string) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Известные UART-сервисы BLE-адаптеров ELM327 (приоритет при выборе). */
const PREFERRED_SERVICES = ['fff0', 'ffe0', '18f0', 'e7810a71'];

const shortUuid = (uuid: string) => {
  const u = uuid.toLowerCase();
  return u.length > 8 && u.startsWith('0000') ? u.slice(4, 8) : u.slice(0, 8);
};

/**
 * BLE-канал к ELM327 (vLinker FD+): поиск, подключение, автоопределение GATT,
 * последовательная очередь команд с ожиданием приглашения '>'.
 */
export class ObdBleManager implements ObdBleApi {
  readonly supportsScan = true;

  private manager = new BleManager();
  private device?: Device;
  private writeChar?: Characteristic;
  private notifySub?: Subscription;
  private disconnectSub?: Subscription;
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
    return !!this.device && !!this.writeChar;
  }

  get deviceName(): string | undefined {
    return this.device?.name ?? undefined;
  }

  // ───────────── разрешения и питание ─────────────

  async requestPermissions(): Promise<boolean> {
    if (Platform.OS !== 'android') return true;
    if (Platform.Version >= 31) {
      const res = await PermissionsAndroid.requestMultiple([
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      ]);
      return Object.values(res).every((r) => r === PermissionsAndroid.RESULTS.GRANTED);
    }
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION);
    return r === PermissionsAndroid.RESULTS.GRANTED;
  }

  private waitPoweredOn(timeoutMs = 5000): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        sub.remove();
        reject(new Error('Bluetooth выключен или недоступен'));
      }, timeoutMs);
      const sub = this.manager.onStateChange((state) => {
        if (state === State.PoweredOn) {
          clearTimeout(timer);
          sub.remove();
          resolve();
        }
      }, true);
    });
  }

  // ───────────── сканирование ─────────────

  async scan(onFound: (d: FoundDevice) => void, durationMs = 8000): Promise<void> {
    if (!(await this.requestPermissions())) throw new Error('Нет разрешения на Bluetooth');
    await this.waitPoweredOn();
    this.emit('scanning');
    const seen = new Set<string>();
    await new Promise<void>((resolve) => {
      const stop = setTimeout(() => {
        this.manager.stopDeviceScan();
        resolve();
      }, durationMs);
      this.manager.startDeviceScan(null, { allowDuplicates: false }, (error, dev) => {
        if (error) {
          clearTimeout(stop);
          this.manager.stopDeviceScan();
          this.emit('error', error.message);
          resolve();
          return;
        }
        const name = dev?.name ?? dev?.localName ?? '';
        if (dev && NAME_FILTER.test(name) && !seen.has(dev.id)) {
          seen.add(dev.id);
          onFound({ id: dev.id, name, rssi: dev.rssi });
        }
      });
    });
    if (!this.isConnected()) this.emit('idle');
  }

  stopScan() {
    this.manager.stopDeviceScan();
  }

  // ───────────── подключение ─────────────

  async getLastDeviceId(): Promise<string | null> {
    return AsyncStorage.getItem(LAST_DEVICE_KEY);
  }

  /** Подключение к последнему сохранённому адаптеру (при старте приложения). */
  async autoConnect(): Promise<boolean> {
    const id = await this.getLastDeviceId();
    if (!id) return false;
    try {
      await this.connect(id);
      return true;
    } catch {
      // Устройство не найдено напрямую — пробуем найти сканированием.
      let found: string | undefined;
      await this.scan((d) => {
        if (d.id === id) {
          found = d.id;
          this.stopScan();
        }
      }, 6000);
      if (!found) return false;
      await this.connect(found);
      return true;
    }
  }

  async connect(deviceId: string): Promise<void> {
    if (!(await this.requestPermissions())) throw new Error('Нет разрешения на Bluetooth');
    await this.waitPoweredOn();
    this.manager.stopDeviceScan();
    this.userDisconnect = false;
    this.emit('connecting');
    try {
      const dev = await this.manager.connectToDevice(deviceId, {
        timeout: 10_000,
        ...(Platform.OS === 'android' ? { requestMTU: 185 } : {}),
      });
      await dev.discoverAllServicesAndCharacteristics();
      this.device = dev;
      await this.resolveCharacteristics(dev);
      await AsyncStorage.setItem(LAST_DEVICE_KEY, dev.id);

      this.disconnectSub?.remove();
      this.disconnectSub = this.manager.onDeviceDisconnected(dev.id, () => this.handleDisconnect());
      this.emit('connected', dev.name ?? dev.id);
    } catch (e) {
      this.cleanup();
      const msg = e instanceof Error ? e.message : String(e);
      this.emit('error', msg);
      throw e;
    }
  }

  /**
   * Автоопределение GATT: ищем пару характеристик Write/WriteWithoutResponse + Notify/Indicate,
   * предпочитая один сервис и известные UART-сервисы адаптеров.
   */
  private async resolveCharacteristics(dev: Device): Promise<void> {
    const services = await dev.services();
    type Cand = { service: string; write?: Characteristic; notify?: Characteristic; score: number };
    const cands: Cand[] = [];
    for (const s of services) {
      const sid = shortUuid(s.uuid);
      if (sid === '1800' || sid === '1801' || sid === '180a') continue; // GAP/GATT/Device Info
      const chars = await s.characteristics();
      const write =
        chars.find((c) => c.isWritableWithoutResponse && (c.isNotifiable || c.isIndicatable)) ??
        chars.find((c) => c.isWritableWithoutResponse) ??
        chars.find((c) => c.isWritableWithResponse);
      const notify = chars.find((c) => c.isNotifiable) ?? chars.find((c) => c.isIndicatable);
      const pref = PREFERRED_SERVICES.findIndex((p) => sid.startsWith(p));
      cands.push({ service: s.uuid, write, notify, score: (write ? 2 : 0) + (notify ? 2 : 0) + (pref >= 0 ? 10 - pref : 0) });
    }
    cands.sort((a, b) => b.score - a.score);
    const best = cands.find((c) => c.write && c.notify);
    if (!best || !best.write || !best.notify) throw new Error('Не найдены характеристики Write/Notify у адаптера');

    this.writeChar = best.write;
    this.notifySub?.remove();
    this.notifySub = best.notify.monitor((error, ch) => {
      if (error || !ch?.value) return;
      this.onData(base64ToAscii(ch.value));
    });
  }

  private handleDisconnect() {
    const wasUser = this.userDisconnect;
    this.cleanup();
    this.emit('disconnected');
    if (!wasUser) {
      // Тихое переподключение (например, после выключения зажигания).
      setTimeout(() => {
        this.autoConnect().catch(() => this.emit('disconnected'));
      }, 3000);
    }
  }

  private cleanup() {
    this.notifySub?.remove();
    this.notifySub = undefined;
    this.disconnectSub?.remove();
    this.disconnectSub = undefined;
    this.writeChar = undefined;
    this.device = undefined;
    this.rxBuffer = '';
    if (this.pending) {
      clearTimeout(this.pending.timer);
      this.pending.reject(new Error('Соединение разорвано'));
      this.pending = undefined;
    }
  }

  async disconnect(): Promise<void> {
    this.userDisconnect = true;
    const id = this.device?.id;
    this.cleanup();
    if (id) await this.manager.cancelDeviceConnection(id).catch(() => undefined);
    this.emit('idle');
  }

  /** Системный выбор устройства есть только в Web Bluetooth; в native — список сканирования. */
  requestAndConnect(): Promise<void> {
    return Promise.reject(new Error('requestAndConnect доступен только в веб-версии'));
  }

  async forgetDevice(): Promise<void> {
    await AsyncStorage.removeItem(LAST_DEVICE_KEY);
  }

  // ───────────── очередь команд ─────────────

  private onData(chunk: string) {
    this.rxBuffer += chunk;
    const idx = this.rxBuffer.indexOf('>');
    if (idx < 0 || !this.pending) {
      // Мусор вне запроса (например, остаток после таймаута) копим до '>', затем отбрасываем.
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
    for (let i = 0; i < data.length; i += WRITE_CHUNK) {
      const b64 = asciiToBase64(data.slice(i, i + WRITE_CHUNK));
      if (ch.isWritableWithoutResponse) await ch.writeWithoutResponse(b64);
      else await ch.writeWithResponse(b64);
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

  destroy() {
    this.cleanup();
    this.manager.destroy();
  }
}

/** Синглтон на всё приложение (BleManager должен быть один). */
let instance: ObdBleManager | undefined;
export const getBleManager = (): ObdBleManager => (instance ??= new ObdBleManager());
