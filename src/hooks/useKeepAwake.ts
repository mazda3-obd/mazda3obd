/**
 * Экран не гаснет, пока сайт открыт (Screen Wake Lock API). Браузер снимает блокировку,
 * когда вкладка уходит в фон, — при возврате она запрашивается снова. Если браузер требует
 * действия пользователя, запрос повторяется при первом касании.
 */
import { useEffect } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release(): Promise<void>;
  addEventListener(type: 'release', cb: () => void): void;
}
type WakeLockNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };

export function useKeepAwake(enabled = true) {
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    const nav = navigator as WakeLockNav;
    if (!nav.wakeLock) return;
    let lock: WakeLockSentinelLike | null = null;
    let stopped = false;

    const acquire = async () => {
      if (stopped || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try {
        lock = await nav.wakeLock!.request('screen');
        if (stopped) void lock.release().catch(() => undefined);
      } catch {
        lock = null; // нет разрешения / нужен жест — повторим при касании или возврате на вкладку
      }
    };
    const onVisible = () => void acquire();
    const onTouch = () => void acquire();

    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    document.addEventListener('pointerdown', onTouch, { passive: true });
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      document.removeEventListener('pointerdown', onTouch);
      if (lock && !lock.released) void lock.release().catch(() => undefined);
    };
  }, [enabled]);
}
