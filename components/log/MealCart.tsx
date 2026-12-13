import { useState, type ReactNode } from 'react';
import { View, Modal, ScrollView, Image, Alert, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import { Button, IconButton, PressScale } from '@/components/ui/bxc';
import { ReceiptPaper, ReceiptRule, Leader, Marker, Barcode, RECEIPT } from '@/components/ui/receipt';
import { useTheme } from '@/hooks/useTheme';
import { useTranslation } from '@/i18n';
import { FONTS } from '@/constants/fonts';
import { useMealCartStore, cartTotals, type CartItem } from '@/store/useMealCartStore';
import { useShallow } from 'zustand/react/shallow';

const SOURCE_ICON: Record<CartItem['source'], string> = {
  photo: 'camera-outline',
  label: 'document-text-outline',
  barcode: 'barcode-outline',
  search: 'search-outline',
  text: 'sparkles-outline',
};

/** Ink strip under the mode switch: "3 items · 540 kcal" → opens the list. */
export function CartBar({ onOpen }: { onOpen: () => void }) {
  const c = useTheme();
  const { t } = useTranslation();
  const items = useMealCartStore((s) => s.items);
  if (items.length === 0) return null;
  const tot = cartTotals(items);
  return (
    <PressScale
      onPress={onOpen}
      accessibilityRole="button"
      accessibilityLabel={t('log.viewList')}
      style={{
        flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 14, marginBottom: 14,
        borderRadius: 4, backgroundColor: c.surfaceInverse,
      }}
    >
      <View style={{ width: 34, height: 34, borderRadius: 4, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="list" size={18} color={c.onAccent} />
        <View style={{
          position: 'absolute', top: -6, right: -6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4,
          backgroundColor: c.textInverse, alignItems: 'center', justifyContent: 'center',
        }}>
          <Text style={{ fontFamily: FONTS.mono, fontSize: 11, fontWeight: '700', color: c.surfaceInverse }}>{items.length}</Text>
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: c.textInverse }}>{t('log.listTitle')}</Text>
        <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: c.textInverse, opacity: 0.7, marginTop: 1 }}>
          {t('log.listSummary', { n: String(items.length), kcal: Math.round(tot.calories).toLocaleString(), p: String(Math.round(tot.protein)) })}
        </Text>
      </View>
      <Text style={{ fontSize: 14, fontWeight: '800', color: c.accent }}>{t('log.viewList')}</Text>
      <Ionicons name="chevron-forward" size={16} color={c.accent} />
    </PressScale>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const { t } = useTranslation();
  const btn = (icon: string, delta: number, label: string) => (
    <Pressable
      onPress={() => onChange(value + delta)}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={{ width: 30, height: 30, borderRadius: 4, borderWidth: 1.5, borderColor: RECEIPT.ink, alignItems: 'center', justifyContent: 'center' }}
    >
      <Ionicons name={icon as any} size={15} color={RECEIPT.ink} />
    </Pressable>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      {btn('remove', value <= 1 ? -0.5 : -1, t('log.lessServing'))}
      <Text style={{ fontFamily: FONTS.mono, fontSize: 14, fontWeight: '700', minWidth: 30, textAlign: 'center', color: RECEIPT.ink }}>
        ×{value}
      </Text>
      {btn('add', value < 1 ? 0.5 : 1, t('log.moreServing'))}
    </View>
  );
}

/** The list itself: each item with servings, remove, totals, and "log all". */
export function CartSheet({ visible, onClose, onLogAll, logging, when }: {
  visible: boolean;
  onClose: () => void;
  onLogAll: () => void;
  logging: boolean;
  /** 补记 row, above "log all". */
  when?: ReactNode;
}) {
  const c = useTheme();
  const { t } = useTranslation();
  const { items, setServings, remove, clear } = useMealCartStore(useShallow((st) => ({ items: st.items, setServings: st.setServings, remove: st.remove, clear: st.clear })));
  const tot = cartTotals(items);
  const [confirmClear, setConfirmClear] = useState(false);

  const askClear = () => {
    setConfirmClear(true);
    Alert.alert(t('log.clearListConfirm'), undefined, [
      { text: t('common.cancel'), style: 'cancel', onPress: () => setConfirmClear(false) },
      { text: t('log.clearList'), style: 'destructive', onPress: () => { clear(); setConfirmClear(false); onClose(); } },
    ]);
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.backgroundPrimary }} edges={['bottom', 'left', 'right']}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12 }}>
          <Text style={{ flex: 1, fontSize: 26, fontWeight: '800', letterSpacing: -0.7, color: c.textPrimary }}>{t('log.listTitle')}</Text>
          {items.length > 0 ? (
            <Pressable onPress={askClear} disabled={confirmClear} hitSlop={8} accessibilityRole="button">
              <Text style={{ fontSize: 14, fontWeight: '700', color: c.textSecondary }}>{t('log.clearList')}</Text>
            </Pressable>
          ) : null}
          <IconButton icon="close" onPress={onClose} accessibilityLabel={t('common.close')} />
        </View>

        <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 16 }}>
          {items.length === 0 ? (
            <Text style={{ fontSize: 15, color: c.textSecondary, paddingVertical: 24, textAlign: 'center' }}>{t('log.listEmpty')}</Text>
          ) : (
            <ReceiptPaper padding={16}>
              {items.map((it, i) => (
                <View key={it.id}>
                  {i > 0 ? <ReceiptRule color={RECEIPT.faint} style={{ marginVertical: 6 }} /> : null}
                  <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 4 }}>
                    {it.thumbUri ? (
                      <Image source={{ uri: it.thumbUri }} style={{ width: 40, height: 40, borderRadius: 2 }} accessibilityIgnoresInvertColors />
                    ) : (
                      <Ionicons name={SOURCE_ICON[it.source] as any} size={18} color={RECEIPT.muted} style={{ width: 22, marginTop: 2 }} />
                    )}
                    <View style={{ flex: 1, gap: 2 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
                        <Text numberOfLines={2} style={{ flexShrink: 1, fontSize: 15, fontWeight: '700', color: RECEIPT.ink }}>{it.food}</Text>
                        <Leader />
                        <Text style={{ fontFamily: FONTS.mono, fontSize: 14, fontWeight: '700', color: RECEIPT.ink }}>{Math.round(it.calories * it.servings)}</Text>
                      </View>
                      <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.muted }}>
                        P {Math.round(it.protein * it.servings)}g · C {Math.round(it.carbs * it.servings)}g · F {Math.round(it.fat * it.servings)}g
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                        <Stepper value={it.servings} onChange={(v) => setServings(it.id, v)} />
                        <Pressable onPress={() => remove(it.id)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${t('log.removeItem')} ${it.food}`}>
                          <Ionicons name="trash-outline" size={18} color={RECEIPT.muted} />
                        </Pressable>
                      </View>
                    </View>
                  </View>
                </View>
              ))}
              <ReceiptRule />
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                <View>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: RECEIPT.ink }}>{t('log.listTotal')}</Text>
                  <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: RECEIPT.muted, marginTop: 4 }}>
                    P {Math.round(tot.protein)}g · C {Math.round(tot.carbs)}g · F {Math.round(tot.fat)}g
                  </Text>
                </View>
                <Marker style={{ fontSize: 38, lineHeight: 42, fontWeight: '800', letterSpacing: -1.2, color: RECEIPT.ink }}>
                  {Math.round(tot.calories).toLocaleString()}
                </Marker>
              </View>
              <Barcode seed={items.map((x) => x.id).join('')} height={28} style={{ marginTop: 14 }} />
            </ReceiptPaper>
          )}
        </ScrollView>

        {items.length > 0 ? (
          <View style={{ paddingHorizontal: 18, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.divider, gap: 12 }}>
            {when}
            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
              <Button label={t('log.keepScanning')} variant="outline" onPress={onClose} style={{ flex: 1 }} />
              <Button
                label={t('log.logAll', { n: String(items.length) })}
                icon="checkmark-done"
                loading={logging}
                onPress={onLogAll}
                style={{ flex: 1.4 }}
              />
            </View>
          </View>
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

