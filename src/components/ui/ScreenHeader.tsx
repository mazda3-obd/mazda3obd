import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme';

/** Шапка вкладки (56 pt): заголовок 24/800 + подзаголовок 12/500, справа — опциональный контрол. */
export function ScreenHeader({ title, subtitle, right }: { title: string; subtitle: string; right?: React.ReactNode }) {
  return (
    <View style={styles.row}>
      <View style={styles.texts}>
        <Text style={styles.title} accessibilityRole="header">{title}</Text>
        <Text style={styles.subtitle}>{subtitle}</Text>
      </View>
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  texts: { gap: 2, flexShrink: 1 },
  title: { fontSize: 24, lineHeight: 28, fontWeight: '800', letterSpacing: -0.3, color: colors.text },
  subtitle: { fontSize: 12, lineHeight: 16, fontWeight: '500', color: colors.textMuted },
});
