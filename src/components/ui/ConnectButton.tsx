import React from 'react';
import { colors } from '../../theme';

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
        height: 44,
        minWidth: 44,
        padding: '0 16px',
        borderRadius: 14,
        border: 0,
        background: variant === 'primary' ? colors.accent : colors.track,
        color: colors.white,
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
        fontSize: 14,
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
