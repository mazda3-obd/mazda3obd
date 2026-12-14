import React from 'react';
import { Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { colors } from '../../theme';

export interface SegOption<K extends string> {
  key: K;
  label: string;
  a11y?: string;
}

/** Сегментированный переключатель (как bar/psi): активный сегмент — светлая капсула. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
  stretch,
  style,
}: {
  options: SegOption<K>[];
  value: K;
  onChange: (k: K) => void;
  label: string;
  stretch?: boolean;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.segment, style]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            onPress={() => onChange(o.key)}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            accessibilityLabel={o.a11y ?? o.label}
            style={[styles.btn, stretch && { flex: 1 }, on && { backgroundColor: colors.text }]}
          >
            <Text style={[styles.text, { color: on ? colors.bg : colors.textMuted, fontWeight: on ? '800' : '700' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', padding: 3, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border },
  btn: { height: 32, minWidth: 48, paddingHorizontal: 12, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  text: { fontSize: 13 },
});
