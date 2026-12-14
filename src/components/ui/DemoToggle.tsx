import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';

/** Капсула «Демо» 44 pt с тумблером 40×24 (вкл. — accent). */
export function DemoToggle({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="switch"
      accessibilityLabel="Демо-режим"
      accessibilityState={{ checked: value }}
      hitSlop={6}
      style={({ pressed }) => [styles.capsule, pressed && { opacity: 0.75 }]}
    >
      <Text style={styles.label}>Демо</Text>
      <View style={[styles.track, { backgroundColor: value ? colors.accent : colors.toggleOff }]}>
        <View style={[styles.knob, { left: value ? 19 : 3 }]} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  capsule: {
    height: 44,
    minWidth: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 6,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  label: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  track: { width: 40, height: 24, borderRadius: 12 },
  knob: { position: 'absolute', top: 3, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.white },
});
