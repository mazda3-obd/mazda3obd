import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, NAV } from '../../theme';
import { Icon, IconName } from './Icon';
import { blur, useNavInsets } from './Screen';

export interface TabDef<K extends string> {
  key: K;
  label: string;
  icon: IconName;
}

/**
 * Нижняя панель — плавающая стеклянная капсула 72 pt (left/right 16, снизу safe area + 8).
 * Активная вкладка: подложка borderStrong, accentText, 700.
 */
export function TabBar<K extends string>({ tabs, active, onChange }: { tabs: TabDef<K>[]; active: K; onChange: (k: K) => void }) {
  const nav = useNavInsets();
  return (
    <View style={[styles.bar, blur(20), { bottom: nav.tabBottom }]} accessibilityRole="tablist">
      {tabs.map((t) => {
        const on = t.key === active;
        const color = on ? colors.accentText : colors.textMuted;
        return (
          <Pressable
            key={t.key}
            style={[styles.tab, on && styles.tabOn]}
            onPress={() => onChange(t.key)}
            accessibilityRole="tab"
            accessibilityLabel={t.label}
            accessibilityState={{ selected: on }}
          >
            <Icon name={t.icon} size={22} color={color} />
            <Text style={[styles.label, { color, fontWeight: on ? '700' : '600' }]} numberOfLines={1}>
              {t.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    height: NAV.tabH,
    padding: 8,
    gap: 4,
    flexDirection: 'row',
    borderRadius: 36,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  tab: { flex: 1, minWidth: 0, borderRadius: 28, alignItems: 'center', justifyContent: 'center', gap: 3 },
  tabOn: { backgroundColor: colors.borderStrong },
  label: { fontSize: 11 },
});
