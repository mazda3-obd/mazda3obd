import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, NAV } from '../../theme';
import { blur, useNavInsets } from './Screen';

export interface DashOption<K extends string> {
  key: K;
  label: string;
}

/** Переключатель разделов «Приборки» — стеклянная капсула над нижней панелью (left/right 40). */
export function DashNav<K extends string>({ options, value, onChange }: { options: DashOption<K>[]; value: K; onChange: (k: K) => void }) {
  const nav = useNavInsets();
  return (
    <View style={[styles.nav, blur(20), { bottom: nav.dashBottom }]} accessibilityRole="tablist" accessibilityLabel="Разделы приборки">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[styles.seg, on && { backgroundColor: colors.text }]}
          >
            <Text style={[styles.text, { color: on ? colors.bg : colors.textSecondary, fontWeight: on ? '800' : '700' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    position: 'absolute',
    left: 40,
    right: 40,
    height: NAV.dashH,
    padding: 4,
    flexDirection: 'row',
    borderRadius: 24,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  seg: { flex: 1, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 13 },
});
