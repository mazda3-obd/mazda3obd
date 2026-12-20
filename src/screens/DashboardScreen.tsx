import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { LinkProps } from '../components/DashHeader';
import { PagerPage, SwipePager } from '../components/ui/SwipePager';
import { TabBar, TabDef } from '../components/ui/TabBar';
import { useKeepAwake } from '../hooks/useKeepAwake';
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

/** Разделы «Приборки» — листаются свайпом, точки над нижней панелью. */
const DASH: PagerPage<DashKey>[] = [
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
  // Экран не гаснет, пока сайт открыт (в машине телефон лежит на держателе).
  useKeepAwake();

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
  const linkReady = obd.demo || obd.status === 'connected';

  return (
    <View style={styles.root}>
      <View style={page('dash')}>
        <SwipePager pages={DASH} value={dash} onChange={setDash} active={tab === 'dash'} hintKey="mazda3obd.dashSwipeHint.v1" a11yLabel="Разделы приборки">
          <MainScreen snapshot={s} active={tab === 'dash' && dash === 'main'} {...link} />
          <TiresScreen snapshot={s} {...link} />
          <EngineScreen snapshot={s} active={tab === 'dash' && dash === 'engine'} {...link} />
        </SwipePager>
      </View>
      <View style={page('trips')}>
        <TripsScreen snapshot={s} active={tab === 'trips'} onResetTrip={() => void obd.resetTrip()} onResetAll={() => void obd.resetAll()} />
      </View>
      <View style={page('service')}>
        <MaintenanceScreen active={tab === 'service'} />
      </View>
      <View style={page('diag')}>
        <DiagnosticsScreen active={tab === 'diag'} runExclusive={obd.runExclusive} linkReady={linkReady} voltage={s.voltage} />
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
