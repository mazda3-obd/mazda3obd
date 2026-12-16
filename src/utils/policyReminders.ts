/**
 * Напоминания об окончании полиса за remindDays дней, в 10:00.
 *
 * Сайт не может запланировать уведомление на будущее, когда он закрыт (expo-notifications в вебе
 * этого не умеет), поэтому срок проверяется при каждом открытии и возврате на страницу: наступившее
 * напоминание показывается системным уведомлением, если браузер его разрешил, а карточка полиса
 * в «Обзоре» всё равно окрашена по сроку.
 */
import { InsurancePolicy, parseIsoDate, policyTitle } from '../store/careModel';

const FIRED_KEY = 'mazda3obd.policyReminders.v1';
const DAY = 86_400_000;

/** Время напоминания: endDate − days, 10:00 местного. */
export function reminderTime(endDate: string, days: number): number | null {
  const d = parseIsoDate(endDate);
  if (!d) return null;
  d.setDate(d.getDate() - days);
  d.setHours(10, 0, 0, 0);
  return d.getTime();
}

/** Напоминания, которые наступили и ещё не показаны (самое близкое к окончанию на полис). */
export function dueReminders(policies: InsurancePolicy[], fired: Set<string>, now = Date.now()): { key: string; policy: InsurancePolicy; days: number }[] {
  const out: { key: string; policy: InsurancePolicy; days: number }[] = [];
  for (const p of policies) {
    const end = parseIsoDate(p.endDate);
    if (!end || end.getTime() + DAY < now) continue; // давно истёк
    const due = p.remindDays
      .filter((d) => {
        const t = reminderTime(p.endDate, d);
        return t !== null && t <= now && !fired.has(`${p.id}:${p.endDate}:${d}`);
      })
      .sort((a, b) => a - b);
    if (due.length) out.push({ key: `${p.id}:${p.endDate}:${due[0]}`, policy: p, days: due[0] });
  }
  return out;
}

function readFired(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(FIRED_KEY) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;

/** Показать наступившие напоминания. Возвращает их число. */
export function checkPolicyReminders(policies: InsurancePolicy[], now = Date.now()): number {
  if (typeof localStorage === 'undefined') return 0;
  const fired = readFired();
  const due = dueReminders(policies, fired, now);
  if (!due.length) return 0;
  for (const r of due) {
    // Отмечаются все прошедшие сроки полиса, чтобы не повторять «за 30 дней» после «за 7».
    for (const d of r.policy.remindDays) {
      const t = reminderTime(r.policy.endDate, d);
      if (t !== null && t <= now) fired.add(`${r.policy.id}:${r.policy.endDate}:${d}`);
    }
    if (canNotify() && Notification.permission === 'granted') {
      try {
        new Notification(`${policyTitle(r.policy.type)}: продлить`, {
          body: r.days <= 0 ? 'Полис заканчивается сегодня.' : `Полис заканчивается через ${r.days} дн. — ${r.policy.endDate.split('-').reverse().join('.')}.`,
          tag: r.key,
        });
      } catch {
        // iOS: new Notification недоступен вне установленного приложения
      }
    }
  }
  localStorage.setItem(FIRED_KEY, JSON.stringify([...fired]));
  return due.length;
}

/** Запрос разрешения — при сохранении первого полиса (из нажатия). */
export function askNotificationPermission() {
  if (canNotify() && Notification.permission === 'default') {
    try {
      void Notification.requestPermission();
    } catch {
      // старые Safari — без промиса
    }
  }
}

export const notificationsAvailable = () => canNotify();
