import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinkProps } from '../components/DashHeader';
import { DashNav, DashOption } from '../components/ui/DashNav';
import { TabBar, TabDef } from '../components/ui/TabBar';
import { useObd } from '../hooks/useObd';
import { ObdSnapshot } from '../services/obdPoller';
import { colors } from '../theme';
import { DiagnosticsScreen } from './DiagnosticsScreen';
import { EngineScreen } from './EngineScreen';
import { MainScreen } from './MainScreen';
import { MaintenanceScreen } from './MaintenanceScreen';
import { TiresScreen } from './TiresScreen';
import { TripsScreen } from './TripsScreen';

type TabKey = 'dash' | 'trips' | 'service' | 'diag';
type DashKey = 'main' | 'tires' | 'engine';

const TABS: TabDef<TabKey>[] = [
  { key: 'dash', label: 'Приборка', icon: 'gauge' },
  { key: 'trips', label: 'Поездки', icon: 'route' },
  { key: 'service', label: 'Уход', icon: 'wrench' },
  { key: 'diag', label: 'Диагностика', icon: 'engine' },
];

/** Разделы «Приборки» — переключатель внизу, над нижней панелью. */
const DASH: DashOption<DashKey>[] = [
  { key: 'main', label: 'Езда' },
  { key: 'tires', label: 'Шины' },
  { key: 'engine', label: 'Двигатель' },
];

const EMPTY: ObdSnapshot = {
  values: {},
  gearSource: 'none',
  awd: { overheat: false },
  fuel: {
    trip: { fuelL: 0, distanceKm: 0, avgL100: undefined, durationS: 0 },
    total: { fuelL: 0, distanceKm: 0, avgL100: undefined },
  },
  tpms: { FL: { warn: false }, FR: { warn: false }, RL: { warn: false }, RR: { warn: false } },
  updatedAt: 0,
};

/** Корневой экран: одна сессия OBD на все вкладки, вкладки остаются смонтированными. */
export default function DashboardScreen() {
  const obd = useObd();
  const [tab, setTab] = useState<TabKey>('dash');
  const [dash, setDash] = useState<DashKey>('main');
  const s = obd.snapshot ?? obd.savedSnapshot ?? EMPTY;

  const link: LinkProps = {
    status: obd.status,
    statusInfo: obd.statusInfo,
    demo: obd.demo,
    savedAt: obd.savedSnapshot?.updatedAt,
    onDemoChange: obd.setDemo,
    // Кнопка «Подключить»: системный выбор Web Bluetooth прямо из onClick (user gesture).
    onConnect: () => obd.connectChooser(),
    onDisconnect: () => void obd.disconnect(),
  };

  const page = (key: TabKey) => [styles.page, tab !== key && styles.hidden];
  const sub = (key: DashKey) => [styles.page, dash !== key && styles.hidden];
  const linkReady = obd.demo || obd.status === 'connected';

  return (
    <View style={styles.root}>
      <View style={page('dash')}>
        <View style={sub('main')}>
          <MainScreen snapshot={s} active={tab === 'dash' && dash === 'main'} {...link} />
        </View>
        <View style={sub('tires')}>
          <TiresScreen snapshot={s} {...link} />
        </View>
        <View style={sub('engine')}>
          <EngineScreen snapshot={s} active={tab === 'dash' && dash === 'engine'} {...link} />
        </View>
        <DashNav options={DASH} value={dash} onChange={setDash} />
      </View>
      <View style={page('trips')}>
        <TripsScreen snapshot={s} active={tab === 'trips'} onResetTrip={() => void obd.resetTrip()} onResetAll={() => void obd.resetAll()} />
      </View>
      <View style={page('service')}>
        <MaintenanceScreen active={tab === 'service'} />
      </View>
      <View style={page('diag')}>
        <DiagnosticsScreen active={tab === 'diag'} ecus={s.ecus} runExclusive={obd.runExclusive} linkReady={linkReady} voltage={s.voltage} />
      </View>

      <TabBar tabs={TABS} active={tab} onChange={setTab} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg, overflow: 'hidden' },
  page: { ...StyleSheet.absoluteFillObject },
  hidden: { display: 'none' },
});
