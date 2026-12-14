import React from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { images } from '../assets/images';
import { TripBanner } from '../components/TripBanner';
import { Card } from '../components/ui/Card';
import { ConnectButton } from '../components/ui/ConnectButton';
import { DemoToggle } from '../components/ui/DemoToggle';
import { Icon } from '../components/ui/Icon';
import { LinkStatus } from '../hooks/useObd';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, fmt, num, sectionTitle, space, UI_LIMITS } from '../theme';

interface Props {
  snapshot: ObdSnapshot;
  status: LinkStatus;
  statusInfo?: string;
  demo: boolean;
  onDemoChange: (v: boolean) => void;
  onConnect: () => void;
  onDisconnect: () => void;
}

// ───────────── Шапка ─────────────

function Header({ cycleMs, demo, onDemoChange }: { cycleMs?: number; demo: boolean; onDemoChange: (v: boolean) => void }) {
  return (
    <View style={styles.header}>
      <Image source={images.mazdaLogo} style={styles.logo} resizeMode="contain" accessibilityLabel="Mazda" />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.brand} accessibilityRole="header">Mazda 3</Text>
        <Text style={[styles.brandSub, num]}>AWD 2.5 · опрос {cycleMs !== undefined ? `${cycleMs} мс` : '—'}</Text>
      </View>
      <DemoToggle value={demo} onChange={onDemoChange} />
    </View>
  );
}

// ───────────── Герой с фото ─────────────

function Hero({ voltage }: { voltage?: number }) {
  return (
    <View style={styles.hero}>
      <View style={styles.heroImg}>
        <Image source={images.carHero} style={styles.heroPic} resizeMode="contain" accessibilityLabel="Mazda 3 хэтчбек" />
        <HeroFade />
      </View>
      <View style={styles.voltChip} accessible accessibilityLabel={`Напряжение бортовой сети ${fmt(voltage, 1)} вольт`}>
        <Icon name="bolt" size={14} color={colors.textMuted} />
        <Text style={[styles.voltText, num]}>{fmt(voltage, 1)} V</Text>
      </View>
    </View>
  );
}

/** Фон GIF чуть светлее фона приложения — края кадра плавно растворяются в colors.bg. */
function HeroFade() {
  const edge = (id: string, x2: string, y2: string) => (
    <LinearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}>
      <Stop offset="0" stopColor={colors.bg} stopOpacity={1} />
      <Stop offset="0.14" stopColor={colors.bg} stopOpacity={0} />
      <Stop offset="0.86" stopColor={colors.bg} stopOpacity={0} />
      <Stop offset="1" stopColor={colors.bg} stopOpacity={1} />
    </LinearGradient>
  );
  return (
    <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none" pointerEvents="none">
      <Defs>
        {edge('fadeX', '1', '0')}
        {edge('fadeY', '0', '1')}
      </Defs>
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#fadeX)" />
      <Rect x="0" y="0" width="100%" height="100%" fill="url(#fadeY)" />
    </Svg>
  );
}

// ───────────── Подключение ─────────────

function connectionView(status: LinkStatus, demo: boolean, info?: string) {
  if (demo) return { dot: colors.warning, title: 'Демо-режим', sub: 'Данные симулируются', action: 'connect' as const };
  switch (status) {
    case 'connected':
      return { dot: colors.text, title: 'Адаптер подключён', sub: 'vLinker FD+ · Bluetooth LE', action: 'disconnect' as const };
    case 'scanning':
      return { dot: colors.warning, title: 'Поиск адаптера…', sub: 'vLinker FD+ · Bluetooth LE', action: 'busy' as const };
    case 'connecting':
    case 'initializing':
      return { dot: colors.warning, title: status === 'connecting' ? 'Подключение…' : 'Инициализация ELM327…', sub: 'vLinker FD+ · Bluetooth LE', action: 'busy' as const };
    case 'error':
    case 'disconnected':
      return { dot: colors.accentText, title: status === 'error' ? 'Ошибка подключения' : 'Связь потеряна', sub: info ?? 'vLinker FD+ · Bluetooth LE', action: 'connect' as const };
    default:
      return { dot: colors.offline, title: 'Адаптер не подключён', sub: 'vLinker FD+ · Bluetooth LE', action: 'connect' as const };
  }
}

function ConnectionCard({ status, statusInfo, demo, onConnect, onDisconnect }: Pick<Props, 'status' | 'statusInfo' | 'demo' | 'onConnect' | 'onDisconnect'>) {
  const v = connectionView(status, demo, statusInfo);
  return (
    <View style={styles.conn}>
      <View style={[styles.connDot, { backgroundColor: v.dot }]} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }} accessible accessibilityLabel={`${v.title}. ${v.sub}`}>
        <Text style={styles.connTitle} numberOfLines={1}>{v.title}</Text>
        <Text style={styles.connSub} numberOfLines={1}>{v.sub}</Text>
      </View>
      {v.action === 'busy' ? (
        <View style={[styles.connBtn, { backgroundColor: colors.track }]}>
          <ActivityIndicator color={colors.text} />
        </View>
      ) : (
        <ConnectButton
          label={v.action === 'connect' ? 'Подключить' : 'Отключить'}
          variant={v.action === 'connect' ? 'primary' : 'secondary'}
          onPress={v.action === 'connect' ? onConnect : onDisconnect}
        />
      )}
    </View>
  );
}

// ───────────── Трансмиссия ─────────────

function GearText({ gear }: { gear?: string }) {
  if (!gear) return <Text style={[styles.gear, { color: colors.textMuted }]}>—</Text>;
  if (/^[1-6]$/.test(gear)) {
    return (
      <Text style={styles.gear}>
        D<Text style={[styles.gear, styles.gearNum]}>{gear}</Text>
      </Text>
    );
  }
  return <Text style={styles.gear}>{gear}</Text>;
}

function RpmScale({ rpm }: { rpm?: number }) {
  const max = UI_LIMITS.rpmScaleMax;
  const fill = Math.min(1, Math.max(0, (rpm ?? 0) / max));
  const red = UI_LIMITS.rpmRedline / max;
  return (
    <View style={{ gap: 4 }}>
      <View
        style={styles.rpmTrack}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Шкала оборотов"
        accessibilityValue={{ min: 0, max, now: Math.round(rpm ?? 0), text: `${fmt(rpm)} оборотов в минуту` }}
      >
        <View style={[styles.rpmRed, { left: `${red * 100}%` }]} />
        <View style={[styles.rpmFill, { width: `${fill * 100}%` }]} />
      </View>
      <View style={styles.rpmLabels} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {['0', '1', '2', '3', '4', '5', '6', '× 1000'].map((l) => (
          <Text key={l} style={[styles.rpmLabel, num]}>{l}</Text>
        ))}
      </View>
    </View>
  );
}

function TransmissionCard({ s }: { s: ObdSnapshot }) {
  const locked = s.tcc === 'LOCKED';
  const gearA11y = !s.gear ? 'нет данных' : /^[1-6]$/.test(s.gear) ? `D${s.gear}` : s.gear;
  return (
    <Card radius={22} style={{ paddingVertical: 14, paddingHorizontal: 16, gap: 8 }}>
      <View style={styles.rowBetween}>
        <Text style={sectionTitle} accessibilityRole="header">Трансмиссия</Text>
        {locked && (
          <View style={styles.tccBadge} accessible accessibilityLabel="Гидротрансформатор заблокирован">
            <Icon name="lock" size={12} color={colors.accentSoft} strokeWidth={2.4} />
            <Text style={styles.tccText}>TCC LOCK</Text>
          </View>
        )}
      </View>
      <View style={[styles.rowBetween, { alignItems: 'flex-end' }]}>
        <View style={styles.baseline} accessible accessibilityLabel={`Скорость ${fmt(s.values.speed)} километров в час`}>
          <Text style={[styles.speed, num]}>{fmt(s.values.speed)}</Text>
          <Text style={styles.unit}>км/ч</Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <View accessible accessibilityLabel={`Передача ${gearA11y}${s.gearSource === 'calc' ? ', расчётная' : ''}`}>
            <GearText gear={s.gear} />
          </View>
          <View style={styles.baseline} accessible accessibilityLabel={`Обороты ${fmt(s.values.rpm)} в минуту`}>
            <Text style={[styles.rpm, num]}>{fmt(s.values.rpm)}</Text>
            <Text style={styles.unit}>об/мин</Text>
          </View>
        </View>
      </View>
      <RpmScale rpm={s.values.rpm} />
    </Card>
  );
}

// ───────────── i-ACTIV AWD ─────────────

function AwdCard({ awd }: { awd: ObdSnapshot['awd'] }) {
  const rear = awd.rearPct !== undefined ? Math.max(0, Math.min(100, awd.rearPct)) : undefined;
  const front = rear !== undefined ? 100 - rear : undefined;
  return (
    <Card style={{ gap: 12 }}>
      <Text style={sectionTitle} accessibilityRole="header">i-ACTIV AWD</Text>
      <View style={[styles.rowBetween, { alignItems: 'baseline' }]}>
        <View style={styles.baselineWide}>
          <Text style={styles.awdLabel}>ПЕРЕД</Text>
          <Text style={[styles.awdPct, num]}>{fmt(front)}%</Text>
        </View>
        <View style={styles.baselineWide}>
          <Text style={[styles.awdPct, num, { color: colors.accentText }]}>{fmt(rear)}%</Text>
          <Text style={styles.awdLabel}>ЗАД</Text>
        </View>
      </View>
      <View
        style={styles.awdBar}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel="Распределение тяги"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(rear ?? 0), text: `перед ${fmt(front)} процентов, зад ${fmt(rear)} процентов` }}
      >
        <View style={[styles.awdFront, { flex: front ?? 100 }]} />
        <View style={[styles.awdRear, { flex: Math.max(rear ?? 0, 0.0001) }]} />
      </View>
      <View style={styles.rowBetween}>
        <Text style={styles.meta}>
          Ток соленоида <Text style={[styles.metaVal, num]}>{fmt(awd.currentA, 2)} A</Text>
        </Text>
        <Text style={styles.meta}>
          Муфта{' '}
          <Text style={[styles.metaVal, num, awd.overheat && { color: colors.accentText }]}>
            {fmt(awd.oilTempC)} °C{awd.overheat ? ' · перегрев' : ''}
          </Text>
        </Text>
      </View>
    </Card>
  );
}

// ───────────── Экран ─────────────

export function MainScreen(p: Props) {
  const s = p.snapshot;
  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Header cycleMs={s.cycleMs} demo={p.demo} onDemoChange={p.onDemoChange} />
      <Hero voltage={s.voltage} />
      <View style={{ gap: space.gap }}>
        <ConnectionCard status={p.status} statusInfo={p.statusInfo} demo={p.demo} onConnect={p.onConnect} onDisconnect={p.onDisconnect} />
        <TripBanner />
        <TransmissionCard s={s} />
        <AwdCard awd={s.awd} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.screen, paddingBottom: 24 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  baselineWide: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },

  header: { height: 56, flexDirection: 'row', alignItems: 'center', gap: 12 },
  logo: { width: 34, height: 27 },
  brand: { fontSize: 18, lineHeight: 22, fontWeight: '800', letterSpacing: -0.2, color: colors.text },
  brandSub: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textMuted },

  hero: { height: 196, marginHorizontal: -space.screen, alignItems: 'center', justifyContent: 'center' },
  /** 16:9, как у GIF — машина не обрезается. */
  heroImg: { width: 348, height: 196 },
  /** Размер задан явно: иначе веб-версия берёт собственный размер GIF (640×360). */
  heroPic: { position: 'absolute', top: 0, left: 0, width: 348, height: 196 },
  voltChip: {
    position: 'absolute',
    left: 16,
    top: 8,
    height: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: 'rgba(20,20,23,0.85)',
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  voltText: { fontSize: 13, fontWeight: '700', color: colors.text },

  conn: {
    height: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 16,
    paddingRight: 10,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  connDot: { width: 10, height: 10, borderRadius: 5 },
  connTitle: { fontSize: 14, lineHeight: 18, fontWeight: '700', color: colors.text },
  connSub: { fontSize: 12, lineHeight: 16, color: colors.textMuted },
  connBtn: { height: 44, minWidth: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },

  tccBadge: { height: 24, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, borderRadius: 12, backgroundColor: colors.accentSoftBg },
  tccText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: colors.accentSoft },
  gear: { fontSize: 36, lineHeight: 38, fontWeight: '800', letterSpacing: -1, color: colors.text, ...num },
  gearNum: { color: colors.accentText, letterSpacing: -1 },
  speed: { fontSize: 72, lineHeight: 72, fontWeight: '800', letterSpacing: -4, color: colors.text },
  rpm: { fontSize: 20, lineHeight: 24, fontWeight: '700', color: colors.textSecondary },
  unit: { fontSize: 13, fontWeight: '600', color: colors.textMuted },
  rpmTrack: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: 'hidden' },
  rpmFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3, backgroundColor: colors.text },
  rpmRed: { position: 'absolute', right: 0, top: 0, bottom: 0, backgroundColor: colors.accent },
  rpmLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  rpmLabel: { fontSize: 11, fontWeight: '600', color: colors.textMuted },

  awdLabel: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  awdPct: { fontSize: 30, lineHeight: 32, fontWeight: '800', color: colors.text },
  awdBar: { flexDirection: 'row', gap: 3, height: 10 },
  awdFront: { borderTopLeftRadius: 5, borderBottomLeftRadius: 5, borderTopRightRadius: 2, borderBottomRightRadius: 2, backgroundColor: colors.neutralBar },
  awdRear: { minWidth: 6, borderTopLeftRadius: 2, borderBottomLeftRadius: 2, borderTopRightRadius: 5, borderBottomRightRadius: 5, backgroundColor: colors.accent },
  meta: { fontSize: 13, color: colors.textMuted },
  metaVal: { fontWeight: '700', color: colors.text },
});
