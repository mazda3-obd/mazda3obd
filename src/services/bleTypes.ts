import { ObdTransport } from './transport';

export type BleStatus = 'idle' | 'scanning' | 'connecting' | 'connected' | 'disconnected' | 'error';

/** Контракт BLE-канала к ELM327 (реализация — bleManager.ts, Web Bluetooth). */
export interface ObdBleApi extends ObdTransport {
  onStatus(cb: (s: BleStatus, info?: string) => void): () => void;
  getLastDeviceId(): Promise<string | null>;
  autoConnect(): Promise<boolean>;
  /** Подключение к ранее выбранному адаптеру (по сохранённому id). */
  connect(deviceId: string): Promise<void>;
  /**
   * Открывает системный выбор устройства. ДОЛЖЕН вызываться синхронно
   * из обработчика клика (user gesture) — до любого await.
   */
  requestAndConnect(): Promise<void>;
  disconnect(): Promise<void>;
  forgetDevice(): Promise<void>;
}
