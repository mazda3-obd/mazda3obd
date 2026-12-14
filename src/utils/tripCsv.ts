import { TripRecord } from '../store/tripStore';
import { isoLocal } from './format';

/** CSV для Excel/Numbers с русской локалью: разделитель «;», дробная часть через запятую. */
export function tripsToCsv(trips: TripRecord[]): string {
  const n = (v: number | null, d: number) => (v === null || !Number.isFinite(v) ? '' : v.toFixed(d).replace('.', ','));
  const head = [
    'Начало',
    'Конец',
    'Время в пути, мин',
    'Пробег, км',
    'Топливо, л',
    'Средний расход, л/100км',
    'Стоимость, грн',
    'Макс. скорость, км/ч',
    'Макс. t АКПП, °C',
    'Макс. AWD назад, %',
  ];
  const rows = [...trips]
    .sort((a, b) => a.startTime - b.startTime)
    .map((t) =>
      [
        isoLocal(t.startTime),
        isoLocal(t.endTime),
        n(t.durationSec / 60, 1),
        n(t.distanceKm, 2),
        n(t.fuelUsedLiters, 3),
        n(t.avgConsumptionL100km, 1),
        n(t.costUah, 2),
        n(t.maxSpeedKmh, 0),
        n(t.maxTransmissionTempC, 0),
        n(t.maxAwdRearPercent, 0),
      ].join(';'),
    );
  return [head.join(';'), ...rows].join('\r\n') + '\r\n';
}
