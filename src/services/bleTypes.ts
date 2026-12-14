import { ObdTransport } from './transport';

export type BleStatus = 'idle' | 'scanning' | 'connecting' | 'connected' | 'disconnected' | 'error';

export interface FoundDevice {
  id: string;
  name: string;
  rssi: number | null;
}

/**
 * Общий контракт BLE-канала к ELM327. Реализации:
 *  - bleManager.ts         — Web Bluetooth (PWA / Bluefy);
 *  - bleManager.native.ts  — react-native-ble-plx (iOS / Android сборка).
 */
export interface ObdBleApi extends ObdTransport {
  /** Можно ли искать адаптеры в фоне (native) или только через системный выбор (web). */
  readonly supportsScan: boolean;
  onStatus(cb: (s: BleStatus, info?: string) => void): () => void;
  getLastDeviceId(): Promise<string | null>;
  autoConnect(): Promise<boolean>;
  connect(deviceId: string): Promise<void>;
  /**
   * Web: открывает системный выбор устройства. ДОЛЖЕН вызываться синхронно
   * из обработчика клика (user gesture) — до любого await.
   */
  requestAndConnect(): Promise<void>;
  scan(onFound: (d: FoundDevice) => void, durationMs?: number): Promise<void>;
  stopScan(): void;
  disconnect(): Promise<void>;
  forgetDevice(): Promise<void>;
}
