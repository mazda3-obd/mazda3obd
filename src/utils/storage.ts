/**
 * Хранилище настроек и журнала — localStorage браузера.
 * Асинхронный интерфейс, чтобы вызовы не зависели от того, где лежат данные.
 */
const ls = (): Storage | undefined => (typeof localStorage === 'undefined' ? undefined : localStorage);

export const storage = {
  async getItem(key: string): Promise<string | null> {
    return ls()?.getItem(key) ?? null;
  },
  async setItem(key: string, value: string): Promise<void> {
    ls()?.setItem(key, value);
  },
  async removeItem(key: string): Promise<void> {
    ls()?.removeItem(key);
  },
};
