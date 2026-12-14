import React from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import { colors } from '../../theme';

/** Карточка: фон card, обводка 1 pt border, радиус 22–24. */
export function Card({ children, style, radius = 24 }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[]; radius?: number }) {
  return <View style={[styles.card, { borderRadius: radius }, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 16,
    paddingHorizontal: 18,
  },
});
