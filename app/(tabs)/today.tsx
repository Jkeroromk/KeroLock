import { View, ScrollView, RefreshControl, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useEffect, useState, useCallback } from 'react';
import { useFocusEffect } from 'expo-router';
import Skeleton from '@/components/ui/Skeleton';
import { Appear } from '@/components/ui/bxc';
import { useStore, localDateKey } from '@/store/useStore';
import { useTranslation } from '@/i18n';
import { DIMENSIONS } from '@/constants';
import { useTheme } from '@/hooks/useTheme';
import { loadWater, addWater, undoLastWater, loadWaterGoal, saveWaterGoal, onWaterChange, DEFAULT_WATER_GOAL_ML, type WaterState } from '@/services/waterTracker';
import { drinkOf, drinkAmounts, type DrinkKind } from '@/constants/drinks';
import { logMeal } from '@/services/api';
import TodayReceipt from '@/components/today/TodayReceipt';
import { sumMicros } from '@/lib/micros';
import DateHeader from '@/components/today/DateHeader';
import HealthStatsCard from '@/components/today/HealthStatsCard';
import WaterCard from '@/components/today/WaterCard';
import { getHealthData, syncHealthData, isHealthAvailable, isHealthConnected, requestHealthPermissions } from '@/services/health';
import ConnectHealthCard from '@/components/today/ConnectHealthCard';
import TrainingEntryCard from '@/components/today/TrainingEntryCard';
import TabFocusFade from '@/components/ui/TabFocusFade';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import { useStepGoal } from '@/hooks/useDailyGoals';
import { useAdaptiveStepGoal } from '@/hooks/useAdaptiveStepGoal';
import { useDeviceLayout } from '@/hooks/useDeviceLayout';
import TwoPane from '@/components/layout/TwoPane';
import SnapMealCard from '@/components/today/SnapMealCard';
import FriendRequestBanner from '@/components/today/FriendRequestBanner';
import { useProteinTarget } from '@/hooks/useProteinTarget';
import { useShallow } from 'zustand/react/shallow';

export default function TodayScreen() {
  const tabInset = useTabBarInset();
  const { twoPane, tabletop } = useDeviceLayout();
  const proteinTarget = useProteinTarget().target;
  const { todayCalories, todayMeals, todayDate, refreshToday, dailyCalorieGoal, user } = useStore(useShallow((st) => ({ todayCalories: st.todayCalories, todayMeals: st.todayMeals, todayDate: st.todayDate, refreshToday: st.refreshToday, dailyCalorieGoal: st.dailyCalorieGoal, user: st.user })));
  // Today's numbers from the last session are shown instantly; fresh data replaces them.
  const hasFreshCache = todayDate === localDateKey();
  const streak = user?.streak ?? 0;
  const { t, language } = useTranslation();
  const colors = useTheme();
  const [loading, setLoading] = useState(!hasFreshCache);
  const [refreshing, setRefreshing] = useState(false);
  const [healthData, setHealthData] = useState({ steps: 0, activeEnergy: 0 });
  // iOS: until Apple Health is connected, show a "Connect" card instead of zeros.
  const healthNeedsSetup = Platform.OS === 'ios' && isHealthAvailable();
  const [healthConnected, setHealthConnected] = useState<boolean | null>(healthNeedsSetup ? null : true);
  const [connectingHealth, setConnectingHealth] = useState(false);
  const [waterMl, setWaterMl] = useState(0);
  const [waterLog, setWaterLog] = useState<number[]>([]);
  const [waterKinds, setWaterKinds] = useState<string[]>([]);
  const [waterGoalMl, setWaterGoalMl] = useState(DEFAULT_WATER_GOAL_ML);

  const applyWater = (state: WaterState) => {
    setWaterMl(state.ml);
    setWaterLog(state.log);
    setWaterKinds(state.kinds);
  };

  const loadWaterData = async () => {
    const [state, goal] = await Promise.all([loadWater(), loadWaterGoal()]);
    applyWater(state);
    setWaterGoalMl(goal);
  };

  const handleAddWater = async (ml: number) => {
    setWaterMl((current) => current + ml); // optimistic
    applyWater(await addWater(ml));
  };

  // A drink from the "+" sheet: its water counts toward the goal, and a drink
  // with calories is also logged as food so today's calories stay honest.
  const handleAddDrink = async (kind: DrinkKind, ml: number) => {
    const drink = drinkOf(kind);
    const a = drinkAmounts(drink, ml);
    setWaterMl((current) => current + a.waterMl); // optimistic
    applyWater(await addWater(a.waterMl, kind));
    if (a.kcal > 0) {
      try {
        await logMeal({
          food_name: `${t(`water.drinks.${kind}` as any)} ${ml} ml`,
          calories: a.kcal, protein: a.protein, carbs: a.carbs, fat: a.fat, image_url: '',
        });
        refreshToday();
      } catch {}
    }
  };

  const handleUndoWater = async () => {
    applyWater(await undoLastWater());
  };

  const handleSetWaterGoal = async (ml: number) => {
    setWaterGoalMl(await saveWaterGoal(ml));
  };

  const loadHealthData = async () => {
    try {
      const data = await getHealthData();
      setHealthData(data);
      // Sync to backend in background
      syncHealthData().catch(() => {});
    } catch {}
  };

  const refreshHealth = async () => {
    const connected = healthNeedsSetup ? await isHealthConnected() : true;
    setHealthConnected(connected);
    if (connected) await loadHealthData();
  };

  const handleConnectHealth = async () => {
    setConnectingHealth(true);
    try {
      if (await requestHealthPermissions()) {
        setHealthConnected(true);
        await loadHealthData();
      }
    } finally {
      setConnectingHealth(false);
    }
  };

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshToday(), refreshHealth()]);
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    // Health data can be slow (HealthKit query); it fills in on its own and
    // never holds up the first render. No permission sheet until the user taps Connect.
    refreshHealth();
    Promise.all([refreshToday(), loadWaterData()]).finally(() => setLoading(false));
    // Water can change from elsewhere (meal save adds a drink, toast undo).
    return onWaterChange(() => { loadWaterData(); });
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!loading) {
        refreshToday();
        loadWaterData();
        // Re-check only while disconnected (may have been connected from Settings).
        if (healthConnected === false) refreshHealth();
      }
    }, [loading, healthConnected])
  );

  const macros = todayMeals.reduce(
    (sum, m) => ({
      protein: sum.protein + (Number(m.protein) || 0),
      carbs: sum.carbs + (Number(m.carbs) || 0),
      fat: sum.fat + (Number(m.fat) || 0),
    }),
    { protein: 0, carbs: 0, fat: 0 }
  );
  const STEP_GOAL = useStepGoal();
  useAdaptiveStepGoal();
  const ENERGY_GOAL = 500;

  const calories = (
    <Appear index={0}>
    <TodayReceipt
      meals={todayMeals}
      todayCalories={todayCalories}
      protein={macros.protein}
      carbs={macros.carbs}
      fat={macros.fat}
      micros={sumMicros(todayMeals)}
      streak={streak}
    />
    </Appear>
  );

  const training = (
    <Appear index={1}>
      <TrainingEntryCard />
    </Appear>
  );

  const health = healthConnected === false ? (
    <Appear index={1}>
      <ConnectHealthCard onConnect={handleConnectHealth} connecting={connectingHealth} />
    </Appear>
  ) : (
    <Appear index={1} style={{ flexDirection: 'row', alignItems: 'stretch', gap: 12, marginBottom: 14 }}>
      <HealthStatsCard
        inverse
        label={t('today.steps')}
        value={healthData.steps}
        goal={STEP_GOAL}
        caption={t('today.ofGoal', { goal: STEP_GOAL.toLocaleString() })}
      />
      <HealthStatsCard
        label={t('today.energy')}
        value={healthData.activeEnergy}
        unit={t('today.kcal')}
        goal={ENERGY_GOAL}
        caption={t('today.ofGoal', { goal: `${ENERGY_GOAL} ${t('today.kcal')}` })}
      />
    </Appear>
  );

  const water = (
    <Appear index={2}>
    <WaterCard
      waterMl={waterMl}
      goalMl={waterGoalMl}
      log={waterLog}
      kinds={waterKinds}
      canUndo={waterLog.length > 0 || waterMl > 0}
      onAdd={handleAddWater}
      onAddDrink={handleAddDrink}
      onUndo={handleUndoWater}
      onSetGoal={handleSetWaterGoal}
    />
    </Appear>
  );

  const skeleton = (
    <View style={{ gap: DIMENSIONS.SPACING * 0.8 }}>
      <Skeleton height={180} borderRadius={24} />
      <Skeleton height={70} borderRadius={18} />
      <Skeleton height={70} borderRadius={18} />
      <Skeleton height={70} borderRadius={18} />
      <Skeleton height={120} borderRadius={18} />
    </View>
  );

  const refreshControl = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textPrimary} />
  );

  const snap = (
    <Appear index={0}>
      <SnapMealCard proteinLeft={proteinTarget - macros.protein} />
    </Appear>
  );

  // Open iPhone Duo turned a quarter and stood up like a laptop: the day's
  // numbers on the top half (read at a glance), and a deck of things to tap on
  // the bottom half — snap / workout / water (meals are lines on the receipt).
  if (twoPane && tabletop) {
    return (
      <TabFocusFade>
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.backgroundPrimary }}>
        <TwoPane
          left={
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 22, paddingBottom: 24 }}
              refreshControl={refreshControl}
            >
              <DateHeader language={language} streak={streak} />
              <FriendRequestBanner />
              {loading ? skeleton : (
                <View>
                  {calories}
                  {health}
                </View>
              )}
            </ScrollView>
          }
          right={
            loading ? null : (
              <View style={{ flex: 1, flexDirection: 'row', gap: 14, paddingHorizontal: 18 }}>
                <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: 22, paddingBottom: tabInset }}>
                  {snap}
                  {training}
                  {water}
                </ScrollView>
              </View>
            )
          }
        />
      </SafeAreaView>
      </TabFocusFade>
    );
  }

  // Open iPhone Duo side by side (flat or half folded like a book), or any
  // wide window: the day's receipt on the left page, snap / workout on
  // the right page, each side scrolling on its own.
  if (twoPane) {
    return (
      <TabFocusFade>
      <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.backgroundPrimary }}>
        <TwoPane
          left={
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: tabInset }}
              refreshControl={refreshControl}
            >
              <DateHeader language={language} streak={streak} />
              <FriendRequestBanner />
              {loading ? skeleton : (
                <View>
                  {calories}
                  {health}
                  {water}
                </View>
              )}
            </ScrollView>
          }
          right={
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: tabInset }}
            >
              {loading ? null : (
                <View>
                  {snap}
                  {training}
                </View>
              )}
            </ScrollView>
          }
        />
      </SafeAreaView>
      </TabFocusFade>
    );
  }

  return (
    <TabFocusFade>
    <SafeAreaView edges={['top', 'left', 'right']} style={{ flex: 1, backgroundColor: colors.backgroundPrimary }}>
      <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: tabInset }}
          refreshControl={refreshControl}
        >
          <View style={{ paddingHorizontal: 18, paddingTop: 0, paddingBottom: 8 }}>
            <DateHeader language={language} streak={streak} />
              <FriendRequestBanner />
            {loading ? skeleton : (
              <View>
                {calories}
                {training}
                {health}
                {water}
              </View>
            )}
          </View>
        </ScrollView>
    </SafeAreaView>
    </TabFocusFade>
  );
}
