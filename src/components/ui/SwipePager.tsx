/**
 * Страницы, которые листаются свайпом, и точки над нижней панелью (активная — короткая полоска).
 * Используется в «Приборке» (Езда · Шины · Двигатель) и в «Уходе» (Обзор · Расходы · ТО).
 * Тап по точке тоже переключает страницу. При первом показе страница слегка качается вбок —
 * подсказка, что их можно листать (один раз, флаг в localStorage).
 */
import React, { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView, StyleSheet, View, ViewStyle } from 'react-native';
import { colors } from '../../theme';
import { blur, useNavInsets } from './Screen';

export interface PagerPage<K extends string> {
  key: K;
  label: string;
}

export function SwipePager<K extends string>({
  pages,
  value,
  onChange,
  active,
  hintKey,
  a11yLabel,
  children,
}: {
  pages: PagerPage<K>[];
  value: K;
  onChange: (k: K) => void;
  /** Вкладка на экране — для подсказки при первом показе. */
  active: boolean;
  /** Ключ localStorage для однократной подсказки. */
  hintKey: string;
  a11yLabel: string;
  children: React.ReactNode[];
}) {
  const nav = useNavInsets();
  const ref = useRef<ScrollView>(null);
  const [width, setWidth] = useState(0);
  const index = Math.max(0, pages.findIndex((p) => p.key === value));
  /** Страница, к которой едет программная прокрутка: промежуточные страницы не выбираются. */
  const target = useRef<number | null>(null);
  const shown = useRef(index);

  // Выбор снаружи (точка, ссылка «Все») — прокрутка к странице.
  useEffect(() => {
    if (!width || shown.current === index) return;
    target.current = index;
    shown.current = index;
    ref.current?.scrollTo({ x: index * width, animated: true });
    const t = setTimeout(() => (target.current = null), 700);
    return () => clearTimeout(t);
  }, [index, width]);

  const onLayout = (e: LayoutChangeEvent) => {
    const w = Math.round(e.nativeEvent.layout.width);
    if (!w || w === width) return;
    setWidth(w);
    // После изменения ширины остаёмся на той же странице.
    requestAnimationFrame(() => ref.current?.scrollTo({ x: shown.current * w, animated: false }));
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (!width) return;
    const i = Math.max(0, Math.min(pages.length - 1, Math.round(e.nativeEvent.contentOffset.x / width)));
    if (target.current !== null) {
      if (i !== target.current) return;
      target.current = null;
    }
    if (i !== shown.current) {
      shown.current = i;
      onChange(pages[i].key);
    }
  };

  // Подсказка при первом показе.
  useEffect(() => {
    if (!active || !width) return;
    try {
      if (localStorage.getItem(hintKey)) return;
      localStorage.setItem(hintKey, '1');
    } catch {
      return;
    }
    const from = shown.current * width;
    const dx = shown.current < pages.length - 1 ? 56 : -56;
    const t1 = setTimeout(() => ref.current?.scrollTo({ x: from + dx, animated: true }), 700);
    const t2 = setTimeout(() => ref.current?.scrollTo({ x: from, animated: true }), 1150);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, width]);

  return (
    <>
      <ScrollView
        ref={ref}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onLayout={onLayout}
        onScroll={onScroll}
        scrollEventThrottle={32}
        style={styles.pager}
        contentContainerStyle={{ width: width * pages.length }}
      >
        {React.Children.map(children, (c) => (
          <View style={[styles.page, { width }]}>{c}</View>
        ))}
      </ScrollView>
      <View style={[styles.dotsWrap, { bottom: nav.dashBottom }]} pointerEvents="box-none">
        <View style={[styles.dots, blur(20)]} accessibilityRole="tablist" accessibilityLabel={a11yLabel}>
          {pages.map((p) => {
            const on = p.key === value;
            return (
              <Pressable
                key={p.key}
                onPress={() => onChange(p.key)}
                accessibilityRole="tab"
                accessibilityLabel={p.label}
                accessibilityState={{ selected: on }}
                hitSlop={{ top: 12, bottom: 12, left: 4, right: 4 }}
                style={styles.dotHit}
              >
                <View style={[styles.dot, on && styles.dotOn]} />
              </Pressable>
            );
          })}
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  pager: { flex: 1 },
  page: { height: '100%', overflow: 'hidden' },
  dotsWrap: { position: 'absolute', left: 0, right: 0, height: 50, alignItems: 'center', justifyContent: 'center' },
  dots: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 26,
    paddingHorizontal: 8,
    borderRadius: 13,
    backgroundColor: colors.glass,
    borderWidth: 1,
    borderColor: colors.border,
  },
  dotHit: { height: 26, paddingHorizontal: 4, justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: 'rgba(201,201,207,0.35)', transitionProperty: 'width, background-color', transitionDuration: '220ms' } as ViewStyle,
  dotOn: { width: 20, backgroundColor: colors.text },
});
