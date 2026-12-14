import React from 'react';
import { colors, FONT } from '../../theme';

export interface ConnectButtonProps {
  label: string;
  variant: 'primary' | 'secondary';
  onPress: () => void;
}

/**
 * Кнопка подключения — настоящий DOM <button> с onClick. Web Bluetooth требует, чтобы
 * navigator.bluetooth.requestDevice() вызывался синхронно из обработчика жеста пользователя;
 * прямой onClick гарантирует это в Bluefy и Chrome (без промежуточной логики Pressable).
 */
export function ConnectButton({ label, variant, onPress }: ConnectButtonProps) {
  return (
    <button
      type="button"
      onClick={() => onPress()}
      style={{
        height: 36,
        minWidth: 44,
        padding: '0 12px',
        borderRadius: 18,
        border: 0,
        background: variant === 'primary' ? colors.accent : colors.cardInner,
        color: colors.white,
        fontFamily: FONT,
        fontSize: 13,
        fontWeight: 700,
        cursor: 'pointer',
        flexShrink: 0,
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {label}
    </button>
  );
}
