import { View, ScrollView, RefreshControl, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/ui/Text';
import Skeleton from '@/components/ui/Skeleton';
import TabFocusFade from '@/components/ui/TabFocusFade';
import { Appear, Button, Card, HardShadow, Label, PressScale, ScreenHeader, Sticker } from '@/components/ui/bxc';
import { useTheme } from '@/hooks/useTheme';
import { ReceiptPaper, ReceiptRule, ReceiptHeading, RECEIPT } from '@/components/ui/receipt';
import { useTranslation } from '@/i18n';
import { FONTS } from '@/constants/fonts';
import { useStore, localDateKey } from '@/store/useStore';
import { useWorkoutStore, weekDays, daySets, dayMinutes, plannedDayCount } from '@/store/useWorkoutStore';
import { fmtWeightUnit, kgTo, useWeightUnit } from '@/lib/units';
import WeightCard from '@/components/train/WeightCard';
import AiInsightsCard from '@/components/calendar/AiInsightsCard';
import AiPlanSheet from '@/components/train/AiPlanSheet';
import { exerciseName, isBodyweight } from '@/constants/exercises';
import { dayTitle } from '@/components/train/dayTitle';
import { deleteWorkout, type SessionSummary } from '@/services/workouts';
import UnitToggle from '@/components/train/UnitToggle';
import { useTabBarInset } from '@/hooks/useTabBarInset';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useDeviceLayout } from '@/hooks/useDeviceLayout';
import TwoPane from '@/components/layout/TwoPane';
import { useShallow } from 'zustand/react/shallow';

export default function TrainScreen() {
  const tabInset = useTabBarInset();
  const { twoPane } = useDeviceLayout();
  const c = useTheme();
  const { t, language } = useTranslation();
  const router = useRouter();
  const user = useStore((s) => s.user);
  const { plan, sessions, loaded, active, ensureUser, load, start, removeSession } = useWorkoutStore(useShallow((st) => ({ plan: st.plan, sessions: st.sessions, loaded: st.loaded, active: st.active, ensureUser: st.ensureUser, load: st.load, start: st.start, removeSession: st.removeSession })));
  const [loading, setLoading] = useState(!loaded);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [aiPlan, setAiPlan] = useState(false);
  const unit = useWeightUnit();

  const refresh = useCallback(async () => {
    try {
      await load();
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [load]);

  useEffect(() => {
    if (user?.id) ensureUser(user.id);
    refresh().finally(() => setLoading(false));
  }, [user?.id]);

  useFocusEffect(useCallback(() => {
    if (!loading) refresh();
  }, [loading, refresh]));

  const onRefresh = async () => {
    setRefreshing(true);
    setRefreshKey((k) => k + 1);
    await refresh();
    setRefreshing(false);
  };

  const now = new Date();
  const todayKey = localDateKey(now);
  const todayIdx = now.getDay();
  const week = useMemo(() => weekDays(now), [todayKey]);
  const weekKeys = week.map((d) => localDateKey(d));
  const doneKeys = new Set(sessions.map((s) => s.dayKey));
  const weekSessions = sessions.filter((s) => weekKeys.includes(s.dayKey));
  const weekPrs = weekSessions.reduce((n, s) => n + s.prCount, 0);
  const planned = plannedDayCount(plan);
  const todayPlan = plan[String(todayIdx)];
  const hasToday = !!todayPlan && todayPlan.exercises.length > 0;
  const hasPlan = planned > 0;
  const trainedToday = doneKeys.has(todayKey);

  const startPlanned = () => {
    if (!todayPlan) return;
    start({ planDay: todayIdx, title: dayTitle(todayPlan, todayIdx, t), day: todayPlan });
    router.push('/workout/session');
  };
  const startFree = () => {
    start({ planDay: null, title: t('train.freeTitle'), day: undefined });
    router.push('/workout/session');
  };
  const openPlan = (day?: number) => router.push({ pathname: '/workout/plan', params: day === undefined ? {} : { day: String(day) } });

  const confirmDelete = (s: SessionSummary) => {
    Alert.alert(t('train.deleteSessionTitle'), t('train.deleteSessionBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => removeNow(s),
      },
    ]);
  };

  // Swipe left on a recent workout shows Delete; tapping it deletes right away
  // (the swipe is the confirmation, as in Mail). Long-press still asks first.
  const removeNow = async (s: SessionSummary) => {
    removeSession(s.id);
    try { await deleteWorkout(s.id); } catch { refresh(); }
  };

  const deleteAction = (s: SessionSummary) => (
    <PressScale
      onPress={() => removeNow(s)}
      accessibilityRole="button"
      accessibilityLabel={t('common.delete')}
      style={{
        width: 88, marginLeft: 8, borderRadius: 16, borderWidth: 2, borderColor: c.ink,
        backgroundColor: c.danger, alignItems: 'center', justifyContent: 'center', gap: 2,
      }}
    >
      <Ionicons name="trash" size={20} color="#FFFFFF" />
      <Text style={{ fontWeight: '800', fontSize: 13, color: '#FFFFFF' }}>{t('common.delete')}</Text>
    </PressScale>
  );

  const dateCaption = now.toLocaleDateString(language, { weekday: 'short', month: 'short', day: 'numeric' });

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={c.textPrimary} />;

  const headerEl = (
    <>
    <ScreenHeader
      title={t('train.title')}
      caption={dateCaption}
      right={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 }}>
        <UnitToggle />
        <PressScale
          onPress={() => openPlan()}
          accessibilityRole="button"
          accessibilityLabel={t('train.editPlan')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 44, paddingHorizontal: 14, borderRadius: 13, borderWidth: 2, borderColor: c.borderPrimary }}
        >
          <Ionicons name="create-outline" size={17} color={c.textPrimary} />
          <Text style={{ fontWeight: '700', fontSize: 14, color: c.textPrimary }}>{t('train.editPlan')}</Text>
        </PressScale>
        </View>
      }
    />

    {/* Week strip */}
    <Appear index={0} style={{ flexDirection: 'row', gap: 6, marginBottom: 16 }}>
      {week.map((d, i) => {
        const key = weekKeys[i];
        const wd = d.getDay();
        const pd = plan[String(wd)];
        const isToday = key === todayKey;
        const done = doneKeys.has(key);
        const label = pd && pd.exercises.length ? dayTitle(pd, wd, t, true) : t('train.restShort');
        const bg = isToday ? c.accent : done ? c.surfaceInverse : 'transparent';
        const fg = isToday ? c.onAccent : done ? c.textInverse : c.textPrimary;
        return (
          <PressScale
            key={key}
            onPress={() => openPlan(wd)}
            accessibilityRole="button"
            accessibilityLabel={`${t(`train.wdl.d${wd}`)} ${label}`}
            style={{
              flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 12, gap: 4,
              borderWidth: 2, borderColor: isToday || done ? c.ink : c.borderSecondary, backgroundColor: bg,
            }}
          >
            <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: isToday || done ? fg : c.textSecondary }}>{t(`train.wd.d${wd}`)}</Text>
            {done && !isToday ? (
              <Ionicons name="checkmark" size={16} color={c.accent} />
            ) : (
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85} style={{ fontWeight: '800', fontSize: 16, color: pd?.exercises.length ? fg : c.textTertiary }}>
                {label}
              </Text>
            )}
          </PressScale>
        );
      })}
    </Appear>

    </>
  );
  const skeletonEl = (
      <View style={{ gap: 12 }}>
        <Skeleton height={240} borderRadius={24} />
        <Skeleton height={90} borderRadius={18} />
      </View>
  );
  // Plan side: today's workout and this week's numbers.
  const planEl = (
    <>
      {failed && !sessions.length && !hasPlan ? (
        <Text style={{ color: c.textSecondary, marginBottom: 12 }}>{t('train.loadFailed')}</Text>
      ) : null}

      {/* Today */}
      <Appear index={1}>
        <Card variant="hero" style={{ marginBottom: 14 }} padding={18}>
          {active ? (
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Label>{t('train.inProgress')}</Label>
                <Sticker>{t('train.setsDone', {
                  done: String(active.exercises.reduce((n, e) => n + e.sets.filter((s) => s.done).length, 0)),
                  total: String(active.exercises.reduce((n, e) => n + e.sets.length, 0)),
                })}</Sticker>
              </View>
              <Text style={{ fontSize: 28, fontWeight: '800', letterSpacing: -0.8, color: c.textPrimary }}>{active.title ?? t('train.freeTitle')}</Text>
              <Button variant="solid" icon="play" label={t('train.resume')} onPress={() => router.push('/workout/session')} />
            </View>
          ) : hasToday && todayPlan ? (
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Label>{trainedToday ? t('train.doneTodayTitle') : t('train.today')}</Label>
                {trainedToday ? <Sticker><Ionicons name="checkmark" size={13} color={c.onAccent} /></Sticker> : null}
              </View>
              <View>
                <Text style={{ fontSize: 28, fontWeight: '800', letterSpacing: -0.8, color: c.textPrimary }}>{dayTitle(todayPlan, todayIdx, t)}</Text>
                <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: c.textSecondary, marginTop: 4 }}>
                  {t('train.exercisesN', { n: String(todayPlan.exercises.length) })} · {t('train.setsN', { n: String(daySets(todayPlan)) })} · {t('train.aboutMin', { n: String(dayMinutes(todayPlan)) })}
                </Text>
              </View>
              <View style={{ gap: 0 }}>
                {todayPlan.exercises.slice(0, 3).map((e, i) => (
                  <View key={`${e.id}-${i}`} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 9, borderTopWidth: i ? 1 : 0, borderColor: c.divider, gap: 10 }}>
                    <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, fontWeight: '700', color: c.textPrimary }}>{exerciseName(e.id, language)}</Text>
                    <Text style={{ fontFamily: FONTS.mono, fontSize: 13, color: c.textSecondary }}>{e.sets}×{e.reps}</Text>
                    <Text style={{ fontFamily: FONTS.mono, fontSize: 13, fontWeight: '600', color: c.textPrimary, minWidth: 64, textAlign: 'right' }}>
                      {e.weight > 0 ? fmtWeightUnit(e.weight, unit) : isBodyweight(e.id) ? t('train.bodyweight') : '—'}
                    </Text>
                  </View>
                ))}
                {todayPlan.exercises.length > 3 ? (
                  <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: c.textSecondary, paddingTop: 4 }}>{t('train.moreN', { n: String(todayPlan.exercises.length - 3) })}</Text>
                ) : null}
              </View>
              <Button
                variant={trainedToday ? 'outline' : 'solid'}
                icon={trainedToday ? 'refresh' : 'play'}
                label={trainedToday ? t('train.trainAgain') : t('train.start')}
                onPress={startPlanned}
              />
            </View>
          ) : hasPlan ? (
            <View style={{ gap: 10 }}>
              <Label>{t('train.today')}</Label>
              <Text style={{ fontSize: 28, fontWeight: '800', letterSpacing: -0.8, color: c.textPrimary }}>{t('train.restDay')}</Text>
              <Text style={{ fontSize: 15, lineHeight: 21, color: c.textSecondary }}>{t('train.restDayBody')}</Text>
              <Button variant="outline" icon="flash-outline" label={t('train.freeWorkout')} onPress={startFree} style={{ marginTop: 4 }} />
            </View>
          ) : (
            <View style={{ gap: 10 }}>
              <Text style={{ fontSize: 26, fontWeight: '800', letterSpacing: -0.8, color: c.textPrimary }}>{t('train.noPlanTitle')}</Text>
              <Text style={{ fontSize: 15, lineHeight: 21, color: c.textSecondary }}>{t('train.noPlanBody')}</Text>
              <Button icon="sparkles" label={t('train.aiPlanCta')} onPress={() => setAiPlan(true)} style={{ marginTop: 4 }} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button variant="outline" icon="create-outline" label={t('train.makePlan')} onPress={() => openPlan(todayIdx)} style={{ flex: 1, paddingHorizontal: 8 }} />
                <Button variant="outline" icon="flash-outline" label={t('train.freeWorkout')} onPress={startFree} style={{ flex: 1, paddingHorizontal: 8 }} />
              </View>
            </View>
          )}
        </Card>
      </Appear>

      {/* Stats */}
      <Appear index={2} style={{ flexDirection: 'row', gap: 10, marginBottom: 18 }}>
        <StatTile label={t('train.weekWorkouts')} value={String(weekSessions.length)} suffix={planned ? `/ ${planned}` : undefined} />
        <StatTile label={t('train.newRecords')} value={String(weekPrs)} suffix={t('train.recordsUnit')} highlight />
      </Appear>

    </>
  );
  // History side: weight, AI plan and insights, recent workouts.
  const historyEl = (
    <>
      <Appear index={3}>
        <WeightCard refreshKey={refreshKey} />
      </Appear>

      <Appear index={4}>
        {hasPlan ? (
          <PressScale
            onPress={() => setAiPlan(true)}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 22, backgroundColor: c.surfaceInverse, marginBottom: 14 }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="sparkles" size={19} color={c.onAccent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: c.textInverse }}>{t('train.aiPlanTitle')}</Text>
              <Text numberOfLines={2} style={{ fontSize: 13, lineHeight: 18, color: c.textInverse, opacity: 0.75, marginTop: 2 }}>{t('train.aiPlanRedo')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={c.textInverse} />
          </PressScale>
        ) : null}
        <AiInsightsCard />
      </Appear>

      {/* Recent: a training log printed as a receipt */}
      <Appear index={5}>
        {sessions.length === 0 ? (
          <>
            <Label style={{ marginBottom: 8 }}>{t('train.recent')}</Label>
            <Text style={{ fontSize: 14, color: c.textSecondary }}>{t('train.noSessions')}</Text>
          </>
        ) : (
          <ReceiptPaper padding={16} style={{ marginBottom: 14 }}>
            <ReceiptHeading>{t('train.recent')}</ReceiptHeading>
            {sessions.slice(0, 6).map((s, i) => {
              const [y, m, d] = s.dayKey.split('-').map(Number);
              const date = new Date(y, m - 1, d, 12);
              return (
                <View key={s.id}>
                {i > 0 ? <ReceiptRule color={RECEIPT.faint} style={{ marginVertical: 2 }} /> : null}
                <ReanimatedSwipeable
                  friction={2}
                  rightThreshold={40}
                  overshootRight={false}
                  renderRightActions={() => deleteAction(s)}
                >
                <PressScale
                  onLongPress={() => confirmDelete(s)}
                  scaleTo={0.98}
                  accessibilityRole="button"
                  accessibilityHint={t('train.deleteSessionTitle')}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, backgroundColor: RECEIPT.paper }}
                >
                  <View style={{ width: 46 }}>
                    <Text style={{ fontFamily: FONTS.mono, fontWeight: '700', fontSize: 14, color: RECEIPT.ink }}>{`${m}/${d}`}</Text>
                    <Text style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.muted }}>{t(`train.wdl.d${date.getDay()}`)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ fontSize: 15, fontWeight: '700', color: RECEIPT.ink }}>{s.title ?? t('train.freeTitle')}</Text>
                    <Text numberOfLines={1} style={{ fontFamily: FONTS.mono, fontSize: 11, color: RECEIPT.muted, marginTop: 2 }}>
                      {t('train.setsN', { n: String(s.setCount) })} · {Math.round(kgTo(s.volume, unit)).toLocaleString()} {unit} · {t('train.minutesN', { n: String(Math.max(1, Math.round(s.durationSec / 60))) })}
                    </Text>
                  </View>
                  {s.prCount > 0 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderWidth: 1.5, borderColor: RECEIPT.ink, paddingHorizontal: 6, paddingVertical: 2 }}>
                      <Ionicons name="trophy" size={11} color={RECEIPT.ink} />
                      <Text style={{ fontFamily: FONTS.mono, fontWeight: '700', fontSize: 12, color: RECEIPT.ink }}>PR {s.prCount}</Text>
                    </View>
                  ) : null}
                </PressScale>
                </ReanimatedSwipeable>
                </View>
              );
            })}
          </ReceiptPaper>
        )}
      </Appear>
    </>
  );

  // Open iPhone Duo (or any wide window): plan on the left, history on the
  // right, each side scrolling on its own.
  if (twoPane) {
    return (
      <TabFocusFade>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.backgroundPrimary }} edges={['top', 'left', 'right']}>
          <TwoPane
            left={
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: tabInset }}
                refreshControl={refreshControl}
              >
                {headerEl}
                {loading ? skeletonEl : planEl}
              </ScrollView>
            }
            right={
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: 18, paddingTop: 16, paddingBottom: tabInset }}
              >
                {loading ? null : historyEl}
              </ScrollView>
            }
          />
          <AiPlanSheet visible={aiPlan} onClose={() => setAiPlan(false)} />
        </SafeAreaView>
      </TabFocusFade>
    );
  }

  return (
    <TabFocusFade>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.backgroundPrimary }} edges={['top', 'left', 'right']}>
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: tabInset }}
          refreshControl={refreshControl}
        >
          {headerEl}
          {loading ? skeletonEl : (
            <>
              {planEl}
              {historyEl}
            </>
          )}
        </ScrollView>
        <AiPlanSheet visible={aiPlan} onClose={() => setAiPlan(false)} />
      </SafeAreaView>
    </TabFocusFade>
  );
}

function StatTile({ label, value, suffix, highlight }: { label: string; value: string; suffix?: string; highlight?: boolean }) {
  const c = useTheme();
  const fg = highlight ? c.onAccent : c.textPrimary;
  const body = (
    <View style={{
      flex: 1, minHeight: 84, padding: 12, borderRadius: 18, borderWidth: 2,
      borderColor: highlight ? c.ink : c.borderPrimary, backgroundColor: highlight ? c.accent : c.cardBackground, justifyContent: 'space-between',
    }}>
      <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: FONTS.mono, fontSize: 11, letterSpacing: 0.4, textTransform: 'uppercase', color: highlight ? c.onAccent : c.textSecondary }}>{label}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 4 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit style={{ fontSize: 26, fontWeight: '800', letterSpacing: -0.8, color: fg, flexShrink: 1 }}>{value}</Text>
        {suffix ? <Text numberOfLines={1} style={{ fontFamily: FONTS.mono, fontSize: 12, color: highlight ? c.onAccent : c.textSecondary }}>{suffix}</Text> : null}
      </View>
    </View>
  );
  if (!highlight) return <View style={{ flex: 1 }}>{body}</View>;
  return (
    <HardShadow color={c.cardShadow} radius={18} offset={3} style={{ flex: 1 }}>
      {body}
    </HardShadow>
  );
}
