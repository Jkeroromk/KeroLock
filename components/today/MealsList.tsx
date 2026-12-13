import { View, TouchableOpacity, Alert } from 'react-native';
import { Text } from '@/components/ui/Text';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { useTranslation } from '@/i18n';
import { FONTS } from '@/constants/fonts';
import { ReceiptRow, RECEIPT } from '@/components/ui/receipt';
import { deleteMeal } from '@/services/api';
import { useStore } from '@/store/useStore';
import EditMealModal from './EditMealModal';
import { useShallow } from 'zustand/react/shallow';
import { useFoodNames } from '@/hooks/useFoodNames';
import { microsLine } from '@/lib/micros';

interface Meal {
  id?: string;
  food_name: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  fiber?: number | null;
  sodium?: number | null;
  image_url?: string | null;
  created_at?: string;
}

interface MealsListProps {
  meals: Meal[];
}

export default function MealsList({ meals }: MealsListProps) {
  const { t } = useTranslation();
  const { removeMealOptimistic, refreshToday } = useStore(useShallow((st) => ({ removeMealOptimistic: st.removeMealOptimistic, refreshToday: st.refreshToday })));
  const [activeMealId, setActiveMealId] = useState<string | null>(null);
  const [editingMeal, setEditingMeal] = useState<Meal | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  // Names in the app's language (display only; edit shows what was logged).
  const displayName = useFoodNames(meals.map((m) => m.food_name));

  const handleDelete = (meal: Meal) => {
    if (!meal.id) return;
    const id = meal.id;
    setActiveMealId(null);
    Alert.alert(t('weightTracker.deleteTitle'), `${displayName(meal.food_name)}?`, [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'), style: 'destructive',
        onPress: async () => {
          setDeletingId(id);
          try { await deleteMeal(id); removeMealOptimistic(id); refreshToday(); }
          catch (err: any) { Alert.alert(t('common.error'), err.message || t('common.retry')); }
          finally { setDeletingId(null); }
        },
      },
    ]);
  };

  const time = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  // Line items on today's receipt. Tap a line for edit / delete.
  return (
    <View>
      {meals.length === 0 ? (
        <View style={{ paddingVertical: 6 }}>
          <Text style={{ fontFamily: FONTS.mono, fontSize: 14, lineHeight: 21, color: RECEIPT.ink }}>{t('today.noMeals')}</Text>
          <Text style={{ fontSize: 13, lineHeight: 19, color: RECEIPT.muted, marginTop: 2 }}>{t('today.startRecording')}</Text>
        </View>
      ) : (
        meals.map((meal, index) => {
          const rowId = meal.id ?? String(index);
          const isActive = activeMealId === rowId;
          const isDeleting = deletingId === meal.id;
          return (
            <View key={rowId} style={{ opacity: isDeleting ? 0.4 : 1 }}>
              <ReceiptRow
                lead={time(meal.created_at)}
                label={displayName(meal.food_name)}
                value={Math.round(meal.calories).toLocaleString()}
                bold={isActive}
                onPress={() => setActiveMealId(isActive ? null : rowId)}
                accessibilityLabel={`${displayName(meal.food_name)} ${Math.round(meal.calories)} ${t('today.kcal')}`}
              />
              {isActive && (
                <View style={{ paddingLeft: 50, paddingBottom: 8, gap: 6 }}>
                  <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: RECEIPT.muted }} numberOfLines={1}>
                    P{Math.round(meal.protein)} C{Math.round(meal.carbs)} F{Math.round(meal.fat)}
                    {meal.fiber != null || meal.sodium != null ? `  ${microsLine(meal, t)}` : ''}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => { setEditingMeal(meal); setActiveMealId(null); }}
                      accessibilityRole="button"
                      style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 4, borderWidth: 1.5, borderColor: RECEIPT.ink }}
                    >
                      <Ionicons name="create-outline" size={16} color={RECEIPT.ink} />
                      <Text style={{ fontFamily: FONTS.mono, fontWeight: '600', fontSize: 13, color: RECEIPT.ink }}>{t('log.edit')}</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDelete(meal)}
                      disabled={isDeleting}
                      accessibilityRole="button"
                      style={{ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 4, borderWidth: 1.5, borderColor: RECEIPT.danger }}
                    >
                      <Ionicons name="trash-outline" size={16} color={RECEIPT.danger} />
                      <Text style={{ fontFamily: FONTS.mono, fontWeight: '600', fontSize: 13, color: RECEIPT.danger }}>
                        {isDeleting ? t('common.deleting' as any) : t('common.delete')}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          );
        })
      )}

      {editingMeal && (
        <EditMealModal meal={editingMeal} visible={true} onClose={() => setEditingMeal(null)} onSaved={() => refreshToday()} />
      )}
    </View>
  );
}
