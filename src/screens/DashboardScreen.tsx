import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Segmented, SegOption } from '../components/ui/Segmented';
import { TabBar, TabDef } from '../components/ui/TabBar';
import { useObd } from '../hooks/useObd';
import { ObdSnapshot } from '../services/obdPoller';
import { colors, space } from '../theme';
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

/** Разделы «Приборки» — бывшие вкладки, теперь верхний переключатель. */
const DASH: SegOption<DashKey>[] = [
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
  const s = obd.snapshot ?? EMPTY;

  /** Кнопка «Подключить»: системный выбор Web Bluetooth прямо из onClick (user gesture). */
  const onConnect = () => obd.connectChooser();

  const page = (key: TabKey) => [styles.page, tab !== key && styles.hidden];
  const sub = (key: DashKey) => [styles.page, dash !== key && styles.hidden];
  const linkReady = obd.demo || obd.status === 'connected';

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.pages}>
        <View style={page('dash')}>
          <View style={styles.pages}>
            <View style={sub('main')}>
              <MainScreen
                snapshot={s}
                status={obd.status}
                statusInfo={obd.statusInfo}
                demo={obd.demo}
                onDemoChange={obd.setDemo}
                onConnect={onConnect}
                onDisconnect={() => void obd.disconnect()}
              />
            </View>
            <View style={sub('tires')}>
              <TiresScreen snapshot={s} />
            </View>
            <View style={sub('engine')}>
              <EngineScreen snapshot={s} onResetTrip={() => void obd.resetTrip()} onResetAll={() => void obd.resetAll()} />
            </View>
          </View>
        </View>
        <View style={page('trips')}>
          <TripsScreen />
        </View>
        <View style={page('service')}>
          <MaintenanceScreen />
        </View>
        <View style={page('diag')}>
          <DiagnosticsScreen runExclusive={obd.runExclusive} linkReady={linkReady} voltage={s.voltage} />
        </View>
      </View>

      {tab === 'dash' ? (
        <View style={styles.subNav}>
          <Segmented options={DASH} value={dash} onChange={setDash} label="Разделы приборки" stretch />
        </View>
      ) : null}
      <TabBar tabs={TABS} active={tab} onChange={setTab} />

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  pages: { flex: 1 },
  page: { ...StyleSheet.absoluteFillObject },
  hidden: { display: 'none' },
  /** Переключатель разделов «Приборки» — над нижним таб-баром. */
  subNav: { paddingHorizontal: space.screen, paddingVertical: 8, backgroundColor: colors.bg, borderTopWidth: 1, borderTopColor: colors.border },
});
