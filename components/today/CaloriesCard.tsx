import { Pressable, View } from 'react-native';
import { macroTargets } from '@/lib/macros';
import { useProteinTarget } from '@/hooks/useProteinTarget';
import { Text } from '@/components/ui/Text';
import { useTranslation } from '@/i18n';
import { useStore } from '@/store/useStore';
import { FONTS } from '@/constants/fonts';
import { ReceiptRow, ReceiptRule, Marker, DotBar, RECEIPT } from '@/components/ui/receipt';
import { calorieLevel } from '@/lib/calorieStatus';
import { useCalorieGoal } from '@/hooks/useDailyGoals';
import { useShallow } from 'zustand/react/shallow';
import { useRouter } from 'expo-router';
import { SODIUM_LIMIT_MG, fiberTarget, formatG, formatMg, type MicrosTotal } from '@/lib/micros';

interface CaloriesCardProps {
  todayCalories: number;
  protein: number;
  carbs: number;
  fat: number;
  /** Today's fiber and sodium (only meals that have values count). */
  micros?: MicrosTotal;
}

export { macroTargets } from '@/lib/macros';

function MacroRow({ label, value, target }: { label: string; value: number; target: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 24 }}>
      <Text numberOfLines={1} style={{ fontFamily: FONTS.mono, fontSize: 13, color: RECEIPT.ink, width: 56 }}>{label}</Text>
      <DotBar progress={target > 0 ? value / target : 0} style={{ flex: 1 }} />
      <Text style={{ fontFamily: FONTS.mono, fontSize: 13, color: RECEIPT.ink, minWidth: 64, textAlign: 'right' }}>
        {Math.round(value)}/{target}g
      </Text>
    </View>
  );
}

/**
 * Totals half of today's receipt: eaten / goal, the big "left" figure with a
 * highlighter, macros as dot-matrix bars, fiber and sodium, and the warning.
 * Rendered inside TodayReceipt's paper.
 */
export default function CaloriesCard({ todayCalories, protein, carbs, fat, micros }: CaloriesCardProps) {
  const { t } = useTranslation();
  const { calorieWarnings, user } = useStore(useShallow((st) => ({ calorieWarnings: st.calorieWarnings, user: st.user })));
  // Base goal plus the training-day bonus (when that's on in the goal settings).
  const { goal, bonus } = useCalorieGoal();
  const eaten = Math.round(todayCalories);
  const over = eaten > goal;
  const left = Math.abs(goal - eaten);
  const targets = macroTargets(goal, user);
  const protein_ = useProteinTarget();
  const level = calorieWarnings ? calorieLevel(eaten, goal, user?.goal) : 'ok';
  const warn = level === 'over' || level === 'way';

  return (
    <View>
      <ReceiptRow label={t('today.eaten' as any)} value={eaten.toLocaleString()} />
      <ReceiptRow label={t('today.target')} value={(goal - bonus).toLocaleString()} />
      {bonus > 0 ? <ReceiptRow label={t('today.trainingBonus' as any)} value={`+${bonus.toLocaleString()}`} muted /> : null}

      <View
        accessible
        accessibilityLabel={`${over ? t('today.kcalOver') : t('today.kcalLeft')} ${left}`}
        style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 6 }}
      >
        <Text style={{ fontSize: 14, color: RECEIPT.ink, marginBottom: 8 }}>{over ? t('today.kcalOver') : t('today.kcalLeft')}</Text>
        <Marker color={over ? '#F4B4A8' : RECEIPT.marker} style={{ fontSize: 52, lineHeight: 56, fontWeight: '800', letterSpacing: -2, color: over ? RECEIPT.danger : RECEIPT.ink }}>
          {over ? '+' : ''}{left.toLocaleString()}
        </Marker>
      </View>

      <ReceiptRule />

      <View style={{ gap: 6 }}>
        <MacroRow
          label={t('log.protein')}
          value={protein}
          target={protein_.target}
        />
        <MacroRow label={t('log.carbs')} value={carbs} target={targets.carbs} />
        <MacroRow label={t('log.fat')} value={fat} target={targets.fat} />
        {protein_.bonus ? (
          <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.muted }}>
            * {t('train.proteinBadge', { n: String(protein_.bonus) })}
          </Text>
        ) : null}
      </View>

      {micros && micros.meals > 0 ? <MicrosRow micros={micros} calorieGoal={goal} /> : null}

      {warn ? (
        <View accessibilityRole="alert" style={{ marginTop: 12, gap: 4 }}>
          <Text style={{ fontSize: 15, fontWeight: '800', color: RECEIPT.danger }}>
            {t('calorieWarn.overTitle' as any, { kcal: (eaten - goal).toLocaleString() })}
          </Text>
          <Text style={{ fontSize: 13, lineHeight: 18, color: RECEIPT.muted }}>
            {t((level === 'way' ? 'calorieWarn.wayTip' : 'calorieWarn.overTip') as any)}
          </Text>
        </View>
      ) : level === 'near' ? (
        <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: RECEIPT.muted, marginTop: 10 }}>
          {t('calorieWarn.nearTitle' as any, { kcal: (goal - eaten).toLocaleString() })}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Fiber (a target to reach) and sodium (a limit to stay under). Many foods
 * have no data, so the totals say how many of today's meals they come from.
 * Tapping opens Sources & methods, where both numbers are cited.
 */
function MicrosRow({ micros, calorieGoal }: { micros: MicrosTotal; calorieGoal: number }) {
  const { t } = useTranslation();
  const router = useRouter();
  const fiberGoal = fiberTarget(calorieGoal);
  const anyFiber = micros.fiberMeals > 0;
  const anySodium = micros.sodiumMeals > 0;
  const sodiumOver = micros.sodium > SODIUM_LIMIT_MG;
  const partial = Math.min(micros.fiberMeals, micros.sodiumMeals) < micros.meals;
  const covered = Math.max(micros.fiberMeals, micros.sodiumMeals);

  return (
    <Pressable
      onPress={() => router.push('/(tabs)/settings/sources')}
      accessibilityRole="button"
      accessibilityHint={t('sources.title')}
      style={{ marginTop: 8 }}
    >
      <ReceiptRow
        label={t('micros.fiber' as any)}
        value={anyFiber ? `${formatG(micros.fiber)}/${fiberGoal}g` : `—/${fiberGoal}g`}
        muted={!anyFiber}
      />
      <ReceiptRow
        label={t('micros.sodium' as any)}
        value={anySodium ? `${formatMg(micros.sodium)}/${formatMg(SODIUM_LIMIT_MG)}mg` : `—/${formatMg(SODIUM_LIMIT_MG)}mg`}
        muted={!anySodium}
        valueColor={sodiumOver ? RECEIPT.danger : undefined}
      />
      {!anyFiber && !anySodium ? (
        <Text style={{ fontSize: 12, lineHeight: 17, color: RECEIPT.muted, marginTop: 4 }}>{t('micros.noneYet' as any)}</Text>
      ) : partial ? (
        <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.muted, marginTop: 4 }}>
          * {t('micros.fromMeals' as any, { n: String(covered), total: String(micros.meals) })}
        </Text>
      ) : sodiumOver ? (
        <Text style={{ fontSize: 12, lineHeight: 17, color: RECEIPT.muted, marginTop: 4 }}>{t('micros.sodiumOver' as any)}</Text>
      ) : null}
    </Pressable>
  );
}
