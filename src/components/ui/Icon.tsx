import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName = 'gauge' | 'tire' | 'fuel' | 'bolt' | 'lock' | 'warning' | 'alert' | 'route' | 'engine' | 'chevron' | 'chevronUp' | 'search' | 'check' | 'wrench' | 'plus' | 'pencil' | 'share' | 'download';

interface Props {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
}

/** Иконки в стиле SF Symbols. */
export function Icon({ name, size = 24, color, strokeWidth = 2 }: Props) {
  const common = { stroke: color, strokeWidth, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, fill: 'none' };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {name === 'gauge' && (
        <>
          <Path d="M3.5 17a9 9 0 1 1 17 0" {...common} />
          <Path d="m12 13 4-5" {...common} />
          <Circle cx={12} cy={13} r={1.4} {...common} />
        </>
      )}
      {name === 'tire' && (
        <>
          <Circle cx={12} cy={12} r={9} {...common} />
          <Circle cx={12} cy={12} r={4} {...common} />
          <Path d="M12 3v5M12 16v5M3 12h5M16 12h5" {...common} />
        </>
      )}
      {name === 'fuel' && (
        <>
          <Path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16" {...common} />
          <Path d="M3 21h12" {...common} />
          <Path d="M7 8h4" {...common} />
          <Path d="M14 10h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-3-3" {...common} />
        </>
      )}
      {name === 'bolt' && <Path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" {...common} />}
      {name === 'lock' && (
        <>
          <Rect x={5} y={11} width={14} height={10} rx={2} {...common} />
          <Path d="M8 11V7a4 4 0 0 1 8 0v4" {...common} />
        </>
      )}
      {name === 'warning' && (
        <>
          <Path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" {...common} />
          <Path d="M12 9v4M12 17h.01" {...common} />
        </>
      )}
      {name === 'route' && (
        <>
          <Circle cx={6} cy={19} r={2.5} {...common} />
          <Circle cx={18} cy={5} r={2.5} {...common} />
          <Path d="M8.5 19H17a3.5 3.5 0 0 0 0-7H7a3.5 3.5 0 0 1 0-7h8.5" {...common} />
        </>
      )}
      {name === 'engine' && (
        <>
          <Path d="M4 10h2V8h3V6h6v2h2l2 2h2v6h-2l-2 2h-2v2H8l-2-2H4z" {...common} />
          <Path d="M9 6V4h6v2" {...common} />
        </>
      )}
      {name === 'chevron' && <Path d="m6 9 6 6 6-6" {...common} />}
      {name === 'chevronUp' && <Path d="m6 15 6-6 6 6" {...common} />}
      {name === 'search' && (
        <>
          <Circle cx={11} cy={11} r={7} {...common} />
          <Path d="m20 20-3.5-3.5" {...common} />
        </>
      )}
      {name === 'check' && (
        <>
          <Circle cx={12} cy={12} r={9} {...common} />
          <Path d="m8.5 12.5 2.5 2.5 4.5-5" {...common} />
        </>
      )}
      {name === 'wrench' && (
        <Path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" {...common} />
      )}
      {name === 'share' && (
        <>
          <Path d="M12 3v12M8 7l4-4 4 4" {...common} />
          <Path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" {...common} />
        </>
      )}
      {name === 'download' && (
        <>
          <Path d="M12 3v12M8 11l4 4 4-4" {...common} />
          <Path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" {...common} />
        </>
      )}
      {name === 'plus' && <Path d="M12 5v14M5 12h14" {...common} />}
      {name === 'pencil' && (
        <>
          <Path d="M12 20h9" {...common} />
          <Path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" {...common} />
        </>
      )}
      {name === 'alert' && (
        <>
          <Path d="M12 9v4M12 17h.01" {...common} />
          <Circle cx={12} cy={12} r={9} {...common} />
        </>
      )}
    </Svg>
  );
}
