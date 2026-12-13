import { View } from 'react-native';
import { Text } from '@/components/ui/Text';
import { useTranslation } from '@/i18n';
import { FONTS } from '@/constants/fonts';
import { ReceiptPaper, ReceiptRule, Barcode, Stamp, RECEIPT } from '@/components/ui/receipt';
import { useCalorieGoal } from '@/hooks/useDailyGoals';
import CaloriesCard from './CaloriesCard';
import MealsList from './MealsList';
import type { MicrosTotal } from '@/lib/micros';

interface Props {
  meals: any[];
  todayCalories: number;
  protein: number;
  carbs: number;
  fat: number;
  micros?: MicrosTotal;
  streak?: number;
}

/** Day of the year, printed as the receipt number. */
function receiptNo(d = new Date()) {
  const start = new Date(d.getFullYear(), 0, 0);
  const day = Math.floor((d.getTime() - start.getTime()) / 86400000);
  return String(day).padStart(4, '0');
}

/**
 * Today as one thermal receipt: every meal is a printed line, then the
 * totals. Reaching the goal stamps it LOCKED, like the app icon's shackle.
 */
export default function TodayReceipt({ meals, todayCalories, protein, carbs, fat, micros, streak = 0 }: Props) {
  const { t } = useTranslation();
  const { goal } = useCalorieGoal();
  const eaten = Math.round(todayCalories);
  const left = goal - eaten;
  // Locked = goal reached without going far past it.
  const locked = goal > 0 && left <= 0 && eaten <= goal * 1.05;

  return (
    <ReceiptPaper style={{ marginBottom: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={{ fontSize: 22, fontWeight: '900', color: RECEIPT.ink }}>{t('today.receiptTitle' as any)}</Text>
        <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: RECEIPT.muted }}>
          No.{receiptNo()}{streak > 0 ? ` · ${t('today.streakDays', { n: String(streak) })}` : ''}
        </Text>
      </View>
      <ReceiptRule />
      <MealsList meals={meals} />
      <ReceiptRule />
      <CaloriesCard todayCalories={todayCalories} protein={protein} carbs={carbs} fat={fat} micros={micros} />
      <Barcode seed={receiptNo()} style={{ marginTop: 16 }} />
      <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.ink, textAlign: 'center', marginTop: 6 }}>
        {left > 0 ? t('today.receiptFooter' as any, { n: left.toLocaleString() }) : t('today.receiptLocked' as any)}
      </Text>
      {locked ? <Stamp label="LOCKED" style={{ position: 'absolute', right: 22, bottom: 30, backgroundColor: RECEIPT.paper }} /> : null}
    </ReceiptPaper>
  );
}
