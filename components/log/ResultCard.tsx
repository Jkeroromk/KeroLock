import { useEffect, useState, type ReactNode } from 'react';
import { View, Image, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Text, TextInput } from '@/components/ui/Text';
import { useTranslation } from '@/i18n';
import { useCalorieStatus } from '@/lib/calorieStatus';
import { FONTS } from '@/constants/fonts';
import { Button } from '@/components/ui/bxc';
import { ReceiptPaper, ReceiptRule, ReceiptRow, Marker, Barcode, Stamp, RECEIPT } from '@/components/ui/receipt';
import { SODIUM_LIMIT_MG, formatG, formatMg } from '@/lib/micros';

export interface FoodResult {
  food: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** g; null/undefined = not known. */
  fiber?: number | null;
  /** mg; null/undefined = not known. */
  sodium?: number | null;
  confidence: number;
  /** Product photo from a barcode lookup. */
  imageUrl?: string;
}

interface Props {
  result: FoodResult;
  isEditing: boolean;
  editedData: { food: string; calories: string; protein: string; carbs: string; fat: string; fiber: string; sodium: string };
  saving: boolean;
  onEdit: () => void;
  onCancelEdit: () => void;
  onSaveEdit: () => void;
  onChange: (key: string, val: string) => void;
  onSaveMeal: () => void;
  /** Put this result on the 待记录 list and go scan the next one. */
  onAddToList?: () => void;
  /** 补记 row ("什么时候吃的"), shown above the buttons. */
  when?: ReactNode;
  /** Hide the "today after this" preview (e.g. when saving to an earlier day). */
  hidePreview?: boolean;
}

const MACROS = ['protein', 'carbs', 'fat'] as const;

/** The receipt slides out of the printer slot when a result arrives. */
function PrintIn({ children }: { children: ReactNode }) {
  const [h, setH] = useState(0);
  const y = useSharedValue(0);
  useEffect(() => {
    if (h > 0) {
      y.value = -h;
      y.value = withTiming(0, { duration: 650, easing: Easing.out(Easing.cubic) });
    }
  }, [h > 0]);
  const anim = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <View style={{ overflow: 'hidden', marginHorizontal: 8 }}>
      <Animated.View style={[anim, { opacity: h > 0 ? 1 : 0 }]} onLayout={(e) => { if (!h) setH(e.nativeEvent.layout.height); }}>
        {children}
      </Animated.View>
    </View>
  );
}

/**
 * AI / barcode result, printed as a receipt: name, kcal, macros, fiber and
 * sodium, then what today looks like after logging it. The actions sit below
 * the paper on the screen background.
 */
export default function ResultCard({ result, isEditing, editedData, saving, onEdit, onCancelEdit, onSaveEdit, onChange, onSaveMeal, onAddToList, when, hidePreview }: Props) {
  const { t } = useTranslation();
  const projected = useCalorieStatus(result.calories);
  const projectedWarn = projected.level === 'over' || projected.level === 'way';

  const inputStyle = {
    color: RECEIPT.ink, borderWidth: 1.5, borderColor: RECEIPT.ink, borderRadius: 4,
    paddingHorizontal: 10, paddingVertical: 8, backgroundColor: '#FFFFFF', fontFamily: FONTS.mono,
  };
  const highSodium = result.sodium != null && result.sodium >= SODIUM_LIMIT_MG / 2;

  return (
    <View style={{ marginBottom: 14 }}>
      {/* Printer slot */}
      <View style={{ height: 12, borderRadius: 4, backgroundColor: RECEIPT.ink, borderTopWidth: 2, borderTopColor: RECEIPT.marker }} />
      <PrintIn>
        <ReceiptPaper topEdge={false} padding={18}>
          {/* Name */}
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12 }}>
            {result.imageUrl && !isEditing ? (
              <View style={{ width: 56, height: 56, borderWidth: 1, borderColor: RECEIPT.faint, backgroundColor: '#FFFFFF' }}>
                <Image source={{ uri: result.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityIgnoresInvertColors />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              {isEditing ? (
                <TextInput
                  value={editedData.food}
                  onChangeText={(v) => onChange('food', v)}
                  accessibilityLabel={t('log.foodName' as any)}
                  style={[inputStyle, { fontSize: 18, fontWeight: '800' }]}
                />
              ) : (
                <Text style={{ fontSize: 21, fontWeight: '900', lineHeight: 27, color: RECEIPT.ink }}>{result.food}</Text>
              )}
              <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.muted, marginTop: 4 }}>
                {t('log.confidence')} {(result.confidence * 100).toFixed(0)}%
              </Text>
            </View>
            {!isEditing ? (
              <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={t('log.edit')} hitSlop={8}
                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginTop: -8, marginRight: -10 }}>
                <Ionicons name="create-outline" size={20} color={RECEIPT.ink} />
              </Pressable>
            ) : null}
          </View>

          <ReceiptRule />

          {isEditing ? (
            <View style={{ gap: 8 }}>
              {(['calories', ...MACROS, 'fiber', 'sodium'] as const).map((key) => (
                <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <Text style={{ flex: 1, fontFamily: FONTS.mono, fontSize: 14, color: RECEIPT.ink }}>
                    {key === 'calories' ? t('log.calories') : key === 'fiber' || key === 'sodium' ? t(`micros.${key}Unit` as any) : t(`log.${key}`)}
                  </Text>
                  <TextInput
                    value={editedData[key]}
                    onChangeText={(v) => onChange(key, v)}
                    keyboardType="numeric"
                    placeholder={key === 'fiber' || key === 'sodium' ? t('micros.unknown' as any) : undefined}
                    placeholderTextColor={RECEIPT.muted}
                    accessibilityLabel={key === 'calories' ? t('log.calories') : key === 'fiber' || key === 'sodium' ? t(`micros.${key}Unit` as any) : t(`log.${key}`)}
                    style={[inputStyle, { fontSize: 16, minWidth: 110, textAlign: 'right' }]}
                  />
                </View>
              ))}
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                <Text style={{ fontFamily: FONTS.mono, fontSize: 14, color: RECEIPT.ink, marginBottom: 8 }}>KCAL</Text>
                <Marker style={{ fontSize: 48, lineHeight: 52, fontWeight: '800', letterSpacing: -2, color: RECEIPT.ink }}>
                  {Math.round(result.calories)}
                </Marker>
              </View>
              {MACROS.map((key) => (
                <ReceiptRow key={key} label={t(`log.${key}`)} value={`${Math.round(result[key])} g`} />
              ))}
              <ReceiptRow
                label={t('micros.fiber' as any)}
                value={result.fiber == null ? t('micros.unknown' as any) : `${formatG(result.fiber)} g`}
                muted={result.fiber == null}
              />
              <ReceiptRow
                label={t('micros.sodium' as any)}
                value={result.sodium == null ? t('micros.unknown' as any) : `${formatMg(result.sodium)} mg`}
                muted={result.sodium == null}
                valueColor={highSodium ? RECEIPT.danger : undefined}
              />
              {highSodium ? (
                <Text style={{ fontSize: 12, lineHeight: 17, color: RECEIPT.muted, marginTop: 4 }}>
                  * {t('micros.mealHighSodium' as any, { pct: String(Math.round((result.sodium! / SODIUM_LIMIT_MG) * 100)) })}
                </Text>
              ) : null}

              {/* What today looks like after saving this */}
              {!hidePreview && projected.enabled ? (
                <>
                  <ReceiptRule />
                  <Text style={{ fontFamily: FONTS.mono, fontSize: 13, lineHeight: 19, fontWeight: projectedWarn ? '700' : '400', color: projectedWarn ? RECEIPT.danger : RECEIPT.ink }}>
                    {projectedWarn
                      ? t('calorieWarn.previewOver' as any, { kcal: projected.over.toLocaleString() })
                      : t('calorieWarn.preview' as any, { total: projected.eaten.toLocaleString(), goal: projected.goal.toLocaleString() })}
                  </Text>
                </>
              ) : null}
              <Barcode seed={result.food} height={28} style={{ marginTop: 14 }} />
            </>
          )}
          {saving ? <Stamp label={t('today.receiptLogged' as any)} style={{ position: 'absolute', right: 20, top: 40, backgroundColor: RECEIPT.paper }} /> : null}
        </ReceiptPaper>
      </PrintIn>

      {!isEditing && when ? <View style={{ marginTop: 14 }}>{when}</View> : null}

      {/* Actions */}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 16 }}>
        {isEditing ? (
          <>
            <Button label={t('log.cancel')} variant="outline" onPress={onCancelEdit} style={{ flex: 1 }} />
            <Button label={t('log.saveChanges')} variant="solid" onPress={onSaveEdit} style={{ flex: 2 }} />
          </>
        ) : (
          <>
            {onAddToList ? (
              <Button
                label={t('log.addToList')}
                icon="add"
                variant="outline"
                disabled={saving}
                onPress={onAddToList}
                style={{ flex: 1 }}
              />
            ) : null}
            <Button
              label={saving ? t('log.saving' as any) : t('log.saveMeal')}
              icon="checkmark"
              loading={saving}
              onPress={onSaveMeal}
              style={{ flex: onAddToList ? 1.2 : 1 }}
            />
          </>
        )}
      </View>
    </View>
  );
}
