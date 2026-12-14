import React from 'react';
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { FoundDevice } from '../services/bleManager';
import { colors } from '../theme';

interface Props {
  visible: boolean;
  scanning: boolean;
  devices: FoundDevice[];
  onSelect: (id: string) => void;
  onRescan: () => void;
  onClose: () => void;
}

export function DevicePicker({ visible, scanning, devices, onSelect, onRescan, onClose }: Props) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>OBD-адаптеры</Text>
            {scanning ? <ActivityIndicator color={colors.accentText} /> : (
              <Pressable onPress={onRescan} accessibilityRole="button"><Text style={styles.link}>Искать снова</Text></Pressable>
            )}
          </View>
          <FlatList
            data={devices}
            keyExtractor={(d) => d.id}
            ListEmptyComponent={<Text style={styles.empty}>{scanning ? 'Поиск vLinker / OBD…' : 'Адаптеры не найдены. Включите зажигание.'}</Text>}
            renderItem={({ item }) => (
              <Pressable style={({ pressed }) => [styles.item, pressed && { opacity: 0.6 }]} onPress={() => onSelect(item.id)} accessibilityRole="button" accessibilityLabel={`Подключить ${item.name}`}>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.meta}>{item.rssi ?? '—'} dBm</Text>
              </Pressable>
            )}
          />
          <Pressable style={styles.close} onPress={onClose} accessibilityRole="button"><Text style={styles.closeText}>Закрыть</Text></Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: '#000A', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderColor: colors.border, padding: 20, paddingBottom: 34, maxHeight: '70%' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  title: { color: colors.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.3 },
  link: { color: colors.accentText, fontWeight: '700', padding: 12 },
  empty: { color: colors.textMuted, paddingVertical: 24, textAlign: 'center' },
  item: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 56, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  name: { color: colors.text, fontSize: 17, fontWeight: '600' },
  meta: { color: colors.textMuted, fontVariant: ['tabular-nums'] },
  close: { marginTop: 16, height: 48, borderRadius: 14, backgroundColor: colors.track, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.text, fontSize: 14, fontWeight: '700' },
});
