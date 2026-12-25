import { ABS_TX, ECUS, rxFor } from './mazdaPids';

/**
 * Блоки Mazda 3 BP на HS-CAN, у которых читаем коды по UDS (0x19 ReadDTCInformation, 02 — по маске статуса).
 * Двигатель и АКПП не включены: их коды уже приходят по OBD-II (03/07/0A).
 *
 * Адреса — типичные для Mazda Skyactiv-поколения, но не документированы производителем публично:
 * блок, который не ответил, просто пропускается и показывается как «нет ответа».
 * Ответ приходит на ID = запрос + 8.
 */
export interface UdsModule {
  tx: string;
  rx: string;
  name: string;
}

// 7B7 раньше считался блоком AWD; по номеру детали BEMD-66S07 и адресам Mazda это, вероятно, RBCM.
const RAW: { tx: string; name: string }[] = [
  { tx: ABS_TX, name: 'ABS / DSC' },
  { tx: ECUS.AWD.tx, name: 'Задний кузовной блок (RBCM)' },
  { tx: ECUS.IC.tx, name: 'Приборная панель (IC) · TPMS' },
  { tx: '726', name: 'Блок кузова (BCM)' },
  { tx: '730', name: 'Электроусилитель руля (EPS)' },
  { tx: '737', name: 'Подушки безопасности (RCM)' },
  { tx: '7E2', name: 'Блок 7E2' },
];

/** Без повторов по адресу (если адрес AWD перенастроен на один из списка). */
export const UDS_MODULES: UdsModule[] = RAW.filter((m, i) => RAW.findIndex((x) => x.tx === m.tx) === i).map((m) => ({
  ...m,
  rx: rxFor(m.tx),
}));

/**
 * Блоки, у которых при подключении однократно читается номер калибровки (UDS 22 F188).
 * demo — реальные номера с Mazda 3 BP 2.5 AWD (2019), из дампа 15.12.2026.
 */
export const ECU_FIRMWARE_LIST: { tx: string; name: string; demo: string }[] = [
  { tx: '7E0', name: 'PCM (Двигатель)', demo: 'PX08-188K2-L' },
  { tx: '7E1', name: 'TCM (АКПП)', demo: 'PX03-21PS1-E' },
  { tx: '7B7', name: 'RBCM (Задний кузовной блок)', demo: 'BEMD-66S07-B' },
  { tx: '720', name: 'IC (Приборная панель)', demo: 'BDGF-66S14-L' },
  { tx: '760', name: 'ABS / DSC', demo: 'BCKA-4300F-B' },
  { tx: '726', name: 'BCM (Кузовная электроника)', demo: 'BEMD-66S02-S' },
  { tx: '730', name: 'EPS (Электроусилитель руля)', demo: 'BCKA-3216X-C' },
  { tx: '737', name: 'RCM (Подушки безопасности)', demo: 'BCKA-57K31-D' },
];
