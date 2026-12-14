import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { LinkStatus } from '../hooks/useObd';
import { colors } from '../theme';
import { ConnectButton } from './ui/ConnectButton';
import { DemoToggle } from './ui/DemoToggle';

export interface LinkProps {
  status: LinkStatus;
  statusInfo?: string;
  demo: boolean;
  /** Время последних сохранённых данных, если показываются они (адаптер не на связи). */
  savedAt?: number;
  onDemoChange: (v: boolean) => void;
  onConnect: () => void;
  onDisconnect: () => void;
}

function savedLabel(t: number) {
  const d = new Date(t);
  const hm = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date().toDateString()) return `Данные от ${hm}`;
  return `Данные от ${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '')}, ${hm}`;
}

function connectionView(status: LinkStatus, demo: boolean, info?: string, savedAt?: number) {
  if (demo) return { dot: colors.warning, title: 'Демо-режим', action: 'connect' as const };
  switch (status) {
    case 'connected':
      return { dot: colors.ok, title: 'vLinker FD+ · на связи', action: 'disconnect' as const };
    case 'scanning':
      return { dot: colors.warning, title: 'Поиск адаптера…', action: 'busy' as const };
    case 'connecting':
      return { dot: colors.warning, title: 'Подключение…', action: 'busy' as const };
    case 'initializing':
      return { dot: colors.warning, title: 'Инициализация…', action: 'busy' as const };
    case 'error':
      return { dot: colors.accentText, title: info ?? 'Ошибка подключения', action: 'connect' as const };
    case 'disconnected':
      return { dot: colors.accentText, title: info ?? 'Связь потеряна', action: 'connect' as const };
    default:
      return { dot: colors.offline, title: savedAt ? savedLabel(savedAt) : 'Офлайн', action: 'connect' as const };
  }
}

/** Шапка «Приборки»: капсула статуса с кнопкой «Подключить» и капсула «Демо». */
export function DashHeader(p: LinkProps) {
  const v = connectionView(p.status, p.demo, p.statusInfo, p.savedAt);
  return (
    <View style={styles.row}>
      <View style={styles.status} accessible={false}>
        <View style={[styles.dot, { backgroundColor: v.dot }]} />
        <Text style={styles.title} numberOfLines={1} accessibilityLabel={`Адаптер: ${v.title}`}>
          {v.title}
        </Text>
        {v.action === 'busy' ? (
          <View style={styles.busy}>
            <ActivityIndicator size="small" color={colors.text} />
          </View>
        ) : (
          <ConnectButton
            label={v.action === 'connect' ? 'Подключить' : 'Отключить'}
            variant={v.action === 'connect' ? 'primary' : 'secondary'}
            onPress={v.action === 'connect' ? p.onConnect : p.onDisconnect}
          />
        )}
      </View>
      <DemoToggle value={p.demo} onChange={p.onDemoChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: {
    flex: 1,
    minWidth: 0,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 4,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  title: { flex: 1, minWidth: 0, fontSize: 12, fontWeight: '600', color: colors.text },
  busy: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardInner },
});
