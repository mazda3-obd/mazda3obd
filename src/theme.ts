import { TextStyle } from 'react-native';

/** Токены дизайна: тёмная тема, акцент Mazda. */
export const colors = {
  bg: '#0B0B0D',
  card: '#141417',
  cardInner: '#1B1B20',
  tireBay: '#18181A',
  tireBayBorder: '#222227',
  tile: 'rgba(11,11,13,0.82)',
  tileBorder: '#2A2A31',
  border: '#1F1F24',
  borderStrong: '#26262C',
  track: '#23232A',
  trackInner: '#2A2A31',
  toggleOff: '#2C2C33',
  text: '#F2F2F4',
  textSecondary: '#C9C9CF',
  textMuted: '#8E8E96',
  accent: '#C8102E',
  accentText: '#FF4D5E',
  accentSoft: '#FF6B7A',
  accentSoftBg: 'rgba(226,59,78,0.14)',
  accentSoftBorder: '#3A2228',
  warning: '#F5A524',
  /** Зелёный статус (MIL не горит, монитор пройден) — системный зелёный Apple. */
  ok: '#30D158',
  okBg: 'rgba(48,209,88,0.10)',
  okBorder: 'rgba(48,209,88,0.35)',
  warningText: '#F5C46B',
  warningBg: 'rgba(245,165,36,0.10)',
  warningBorder: 'rgba(245,165,36,0.35)',
  warningTileBg: 'rgba(40,28,8,0.9)',
  warningTileSub: '#C9B48F',
  neutralBar: '#E4E4E8',
  offline: '#5A5A63',
  white: '#FFFFFF',
};

export const space = { screen: 16, gap: 12 };

/** Моноширинные цифры — значения не «прыгают» при обновлении. */
export const num: TextStyle = { fontVariant: ['tabular-nums'] };

/** Заголовок секции: 12 / 700, капс, трекинг 1.4. */
export const sectionTitle: TextStyle = {
  fontSize: 12,
  fontWeight: '700',
  letterSpacing: 1.4,
  color: colors.textMuted,
  textTransform: 'uppercase',
};

/** Пороги интерфейса (из DESIGN.md). */
export const UI_LIMITS = {
  /** Колесо подсвечивается, если оно ниже среднего по остальным на столько bar. */
  tireDeltaBar: 0.2,
  /** «В баке мало» при уровне ≤ этого процента. */
  lowFuelPct: 10,
  /** Шкала температур: заполнение = t / 130 °C. */
  tempScaleMaxC: 130,
  rpmScaleMax: 6500,
  rpmRedline: 6000,
};

export const BAR_TO_PSI = 14.5038;

export const fmt = (v: number | undefined, digits = 0, fallback = '—') =>
  v === undefined || !Number.isFinite(v) ? fallback : v.toFixed(digits);
