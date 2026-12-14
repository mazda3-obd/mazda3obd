import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { colors } from '../../theme';
import { Icon, IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'danger' | 'ghost';

const BG: Record<Variant, string> = {
  primary: colors.accent,
  secondary: colors.track,
  danger: colors.accentSoftBg,
  ghost: 'transparent',
};
const FG: Record<Variant, string> = {
  primary: colors.white,
  secondary: colors.text,
  danger: colors.accentSoft,
  ghost: colors.textSecondary,
};

/** Кнопка 44 pt в стиле ConnectButton: primary — красная, secondary — тёмная, danger — мягкий красный. */
export function Button({
  label,
  onPress,
  variant = 'secondary',
  icon,
  busy,
  disabled,
  style,
  small,
  a11y,
}: {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: IconName;
  busy?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  small?: boolean;
  a11y?: string;
}) {
  const off = disabled || busy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => [
        styles.btn,
        small && styles.small,
        { backgroundColor: BG[variant] },
        variant === 'danger' && { borderWidth: 1, borderColor: colors.accentSoftBorder },
        variant === 'ghost' && { borderWidth: 1, borderColor: colors.borderStrong },
        pressed && { opacity: 0.8 },
        off && { opacity: 0.55 },
        style,
      ]}
    >
      <View style={styles.row}>
        {busy ? <ActivityIndicator size="small" color={FG[variant]} /> : icon ? <Icon name={icon} size={16} color={FG[variant]} /> : null}
        <Text style={[styles.text, small && { fontSize: 13 }, { color: FG[variant] }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  btn: { height: 44, minWidth: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  small: { height: 36, paddingHorizontal: 12, borderRadius: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { fontSize: 14, fontWeight: '700' },
});
