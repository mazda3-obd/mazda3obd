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

const RAW: { tx: string; name: string }[] = [
  { tx: ABS_TX, name: 'ABS / DSC' },
  { tx: ECUS.AWD.tx, name: 'i-Activ AWD (полный привод)' },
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
