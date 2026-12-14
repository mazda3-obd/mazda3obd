import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { colors } from '../../theme';

export interface ConnectButtonProps {
  label: string;
  variant: 'primary' | 'secondary';
  onPress: () => void;
}

/** Native: обычный Pressable. Веб-версия — ConnectButton.web.tsx (настоящий <button onClick>). */
export function ConnectButton({ label, variant, onPress }: ConnectButtonProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.btn, { backgroundColor: variant === 'primary' ? colors.accent : colors.track }, pressed && { opacity: 0.8 }]}
    >
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export const connectButtonStyles = StyleSheet.create({
  btn: { height: 44, minWidth: 44, paddingHorizontal: 16, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});

const styles = StyleSheet.create({
  btn: connectButtonStyles.btn,
  text: { fontSize: 14, fontWeight: '700', color: colors.white },
});
