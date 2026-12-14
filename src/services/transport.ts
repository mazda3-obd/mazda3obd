/** Общий интерфейс канала к ELM327: реальный BLE или симулятор. */
export interface ObdTransport {
  /** Отправить команду (без \r) и дождаться ответа до приглашения '>'. */
  send(cmd: string, timeoutMs?: number): Promise<string>;
  isConnected(): boolean;
}

export class TransportTimeoutError extends Error {
  constructor(cmd: string, ms: number) {
    super(`Таймаут ${ms} мс на команду ${cmd}`);
    this.name = 'TransportTimeoutError';
  }
}
