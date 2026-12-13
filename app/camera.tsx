import { useEffect, useRef, useState } from 'react';
import { View, Pressable, ActivityIndicator, Image, Alert, Linking } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import Animated, { Easing, FadeInDown, FadeOut, SlideInDown, useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import { Text } from '@/components/ui/Text';
import { Button, PressScale } from '@/components/ui/bxc';
import { CartSheet } from '@/components/log/MealCart';
import { useTranslation } from '@/i18n';
import { FONTS } from '@/constants/fonts';
import { lookupBarcode, type FoodAnalysis } from '@/services/api';
import { useMealCartStore, cartTotals } from '@/store/useMealCartStore';
import { formatG, formatMg } from '@/lib/micros';
import { useMealLogging } from '@/hooks/useMealLogging';
import { useTheme } from '@/hooks/useTheme';
import { useDeviceLayout } from '@/hooks/useDeviceLayout';
import { useCalorieGoal } from '@/hooks/useDailyGoals';
import { useProteinTarget } from '@/hooks/useProteinTarget';
import { useStore } from '@/store/useStore';
import { exifTakenAt } from '@/store/useLogWhenStore';

type Mode = 'photo' | 'label' | 'scan';

const INK = '#0A0A0A';
const PAPER = '#F2F1EC';
const YELLOW = '#FFD43B';
const LINE = '#3A3A37';
const MUTED = '#CFCDC4';
const SOFT = '#55544F';
const FINDER = '#1E1D1A';

/** Four yellow corner brackets around the target area. */
function Brackets({ w, h, size = 34 }: { w: number | string; h: number | string; size?: number }) {
  const common = { position: 'absolute' as const, width: size, height: size, borderColor: YELLOW };
  return (
    <View pointerEvents="none" style={{ width: w as any, height: h as any }}>
      <View style={[common, { left: 0, top: 0, borderLeftWidth: 4, borderTopWidth: 4, borderTopLeftRadius: 10 }]} />
      <View style={[common, { right: 0, top: 0, borderRightWidth: 4, borderTopWidth: 4, borderTopRightRadius: 10 }]} />
      <View style={[common, { left: 0, bottom: 0, borderLeftWidth: 4, borderBottomWidth: 4, borderBottomLeftRadius: 10 }]} />
      <View style={[common, { right: 0, bottom: 0, borderRightWidth: 4, borderBottomWidth: 4, borderBottomRightRadius: 10 }]} />
    </View>
  );
}

function RoundButton({ icon, label, onPress, active }: { icon: string; label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={{
        width: 44, height: 44, borderRadius: 22, borderWidth: 2, borderColor: active ? YELLOW : LINE,
        backgroundColor: active ? YELLOW : 'transparent', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <Ionicons name={icon as any} size={19} color={active ? INK : PAPER} />
    </Pressable>
  );
}

/**
 * The yellow camera button opens this: our own camera with 拍照 · 扫码 modes.
 * Photo → the log tab analyses it as before. Scan → each product shows here;
 * "加入清单" keeps scanning, "直接记录" saves it at once.
 */
export default function CameraScreen() {
  const { t, language } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const camRef = useRef<CameraView>(null);
  const c = useTheme();
  const layout = useDeviceLayout();
  // Where the day stands, shown beside the preview on the open Duo.
  const { goal: kcalGoal } = useCalorieGoal();
  const proteinTarget = useProteinTarget().target;
  const todayCalories = useStore((s) => s.todayCalories);
  const todayProtein = useStore((s) => s.todayMeals.reduce((n, m) => n + (Number(m.protein) || 0), 0));
  // Scan events arrive many times a second; state updates are too slow to gate them.
  const scanBusy = useRef(false);

  const [mode, setMode] = useState<Mode>(params.mode === 'scan' ? 'scan' : params.mode === 'label' ? 'label' : 'photo');
  const [torch, setTorch] = useState(false);
  const [taking, setTaking] = useState(false);
  // White flash the instant the shutter is pressed, so it feels immediate
  // even while the photo is still being captured and saved.
  const flash = useSharedValue(0);
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value }));
  const [ready, setReady] = useState(false);

  const [lookingUp, setLookingUp] = useState(false);
  const [found, setFound] = useState<FoodAnalysis | null>(null);
  const [missing, setMissing] = useState<string | null>(null);
  const [servings, setServings] = useState(1);
  const [added, setAdded] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // The same barcode stays in view after closing its card; ignore it for a moment.
  const lastCode = useRef<{ code: string; at: number } | null>(null);

  const items = useMealCartStore((s) => s.items);
  const totals = cartTotals(items);
  const { logging, logOne, logAll } = useMealLogging();

  useEffect(() => {
    if (!added) return;
    const id = setTimeout(() => setAdded(null), 1800);
    return () => clearTimeout(id);
  }, [added]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/today'));

  /** Leave the camera for a tab, passing params along. */
  const goTo = (pathname: '/(tabs)/log' | '/(tabs)/today', p?: Record<string, string>) => {
    if (router.canGoBack()) router.back();
    setTimeout(() => router.navigate(p ? ({ pathname, params: p } as any) : pathname), 0);
  };

  /** `takenAt`: when an album photo was taken, so a forgotten meal is dated by its photo (补记). */
  const sendPhoto = (uri: string, takenAt?: string | null) =>
    goTo('/(tabs)/log', { imageUri: uri, imageMode: mode === 'label' ? 'label' : 'food', ...(takenAt ? { takenAt } : {}) });

  /** 搜索: no photo (forgot to take one) — the Log tab's search mode (recent foods, library, describe it, 补记). */
  const openSearch = () => goTo('/(tabs)/log', { mode: 'search' });

  const takePhoto = async () => {
    if (!camRef.current || taking) return;
    setTaking(true);
    flash.value = withSequence(withTiming(0.85, { duration: 60 }), withTiming(0, { duration: 260 }));
    try {
      // Analysis shrinks photos to 1024 px anyway; lower quality saves encode time.
      const pic = await camRef.current.takePictureAsync({ quality: 0.6, skipProcessing: true });
      if (pic?.uri) sendPhoto(pic.uri);
    } catch {
      Alert.alert(t('log.analysisFailed'), t('camera.photoFailed'));
    } finally {
      setTaking(false);
    }
  };

  const pickFromLibrary = async () => {
    // The system photo picker needs no library permission; asking first only added a delay.
    const r = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: 'images',
      // No crop step and no re-encoding: on iOS the crop option forces the old,
      // slow picker, and converting HEIC → JPEG at quality 0.8 waits after picking.
      // The photo is downsized for analysis anyway.
      allowsEditing: false,
      exif: true,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
    });
    if (!r.canceled && r.assets[0]) sendPhoto(r.assets[0].uri, exifTakenAt(r.assets[0].exif as any));
  };

  const onBarcode = async ({ data }: { data: string }) => {
    if (!data || scanBusy.current) return;
    const now = Date.now();
    if (lastCode.current && lastCode.current.code === data && now - lastCode.current.at < 3000) return;
    lastCode.current = { code: data, at: now };
    scanBusy.current = true;
    setLookingUp(true);
    try {
      const product = await lookupBarcode(data, language);
      if (product) { setFound(product); setServings(1); }
      else setMissing(data);
    } catch {
      setMissing(data);
    } finally {
      setLookingUp(false);
    }
  };

  const resumeScanning = () => {
    if (found || missing) lastCode.current = { code: lastCode.current?.code ?? '', at: Date.now() };
    setFound(null);
    setMissing(null);
    scanBusy.current = false;
  };

  const addToList = () => {
    if (!found) return;
    useMealCartStore.getState().add({
      food: found.food, calories: found.calories, protein: found.protein, carbs: found.carbs, fat: found.fat,
      fiber: found.fiber, sodium: found.sodium,
      servings, source: 'barcode', thumbUri: found.imageUrl,
    });
    setAdded(found.food);
    resumeScanning();
  };

  const logNow = async () => {
    if (!found) return;
    const ok = await logOne({ ...found, servings, imageUri: found.imageUrl });
    if (ok) goTo('/(tabs)/today');
  };

  const onLogAll = async () => {
    if (await logAll()) {
      setListOpen(false);
      goTo('/(tabs)/today');
    }
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setTorch(false);
    resumeScanning();
  };

  const scanning = mode === 'scan' && !found && !missing && !lookingUp;
  const sheetOpen = mode === 'scan' && (!!found || !!missing);

  // ── Permission ──
  if (!permission?.granted) {
    return (
      <View style={{ flex: 1, backgroundColor: INK, paddingTop: insets.top + 10, paddingLeft: insets.left + 18, paddingRight: insets.right + 18 }}>
        <RoundButton icon="close" label={t('common.close')} onPress={close} />
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 12 }}>
          {!permission ? (
            <ActivityIndicator color={YELLOW} />
          ) : (
            <>
              <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-4deg' }] }}>
                <Ionicons name="camera-outline" size={30} color={INK} />
              </View>
              <Text style={{ fontSize: 20, fontWeight: '800', color: PAPER, textAlign: 'center' }}>{t('log.cameraPermissionTitle' as any)}</Text>
              <Text style={{ fontSize: 14, lineHeight: 20, color: MUTED, textAlign: 'center' }}>{t('log.cameraPermissionDesc' as any)}</Text>
              {/* Neutral wording (App Review 5.1.1(iv)); once declined, iOS won't ask again, so point to Settings. */}
              {permission.canAskAgain ? (
                <Button label={t('log.grantCamera' as any)} onPress={requestPermission} style={{ alignSelf: 'stretch', marginTop: 6 }} />
              ) : (
                <>
                  <Text style={{ fontSize: 14, lineHeight: 20, color: MUTED, textAlign: 'center' }}>{t('perm.denied')}</Text>
                  <Button label={t('perm.openSettings')} onPress={() => Linking.openSettings()} style={{ alignSelf: 'stretch', marginTop: 6 }} />
                </>
              )}
              {/* This screen is always dark, so pin the label to PAPER; the theme's textPrimary is black in light mode and vanished here. */}
              <Button label={t('camera.fromLibrary')} variant="outline" labelColor={PAPER} onPress={pickFromLibrary} style={{ alignSelf: 'stretch', borderColor: LINE }} />
            </>
          )}
        </View>
      </View>
    );
  }

  const hint = mode === 'photo' ? t('camera.photoHint') : mode === 'label' ? t('camera.labelHint') : lookingUp ? t('log.lookingUp' as any) : t('camera.scanHint');

  const camera = (
    <CameraView
      ref={camRef}
      style={{ flex: 1 }}
      facing="back"
      enableTorch={torch}
      onCameraReady={() => setReady(true)}
      barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39'] }}
      onBarcodeScanned={mode === 'scan' ? onBarcode : undefined}
    />
  );

  /** Brackets / scan line over the preview; the hint only where the controls don't repeat it. */
  const finderOverlay = (showHint: boolean) => (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      {mode !== 'scan' ? (
        <View style={{ position: 'absolute', left: 20, right: 20, top: 20, bottom: 20 }}>
          <Brackets w="100%" h="100%" />
        </View>
      ) : (
        <View style={{ alignItems: 'center', gap: 16, opacity: sheetOpen ? 0 : 1 }}>
          <View>
            <Brackets w={270} h={130} size={30} />
            <View style={{ position: 'absolute', left: 18, right: 18, top: 63, height: 3, borderRadius: 2, backgroundColor: YELLOW, opacity: scanning ? 1 : 0.35 }} />
          </View>
          {lookingUp ? <ActivityIndicator color={YELLOW} /> : null}
        </View>
      )}
      {showHint ? (
        <Text style={{ position: 'absolute', left: 0, right: 0, bottom: 26, textAlign: 'center', fontSize: 14, color: MUTED }}>{hint}</Text>
      ) : null}
    </View>
  );

  const flashLayer = <Animated.View pointerEvents="none" style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: '#FFFFFF' }, flashStyle]} />;

  const addedToast = (top: number) =>
    added ? (
      <Animated.View entering={FadeInDown.duration(220)} exiting={FadeOut.duration(200)} style={{ position: 'absolute', top, left: 14, right: 14, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: PAPER }}>
          <Ionicons name="checkmark-circle" size={18} color={INK} />
          <Text numberOfLines={1} style={{ fontSize: 14, fontWeight: '700', color: INK, maxWidth: 260 }}>{t('camera.added', { food: added })}</Text>
        </View>
      </Animated.View>
    ) : null;

  const listChip =
    items.length > 0 ? (
      <PressScale
        onPress={() => setListOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('log.viewList')}
        style={{ height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: YELLOW, flexDirection: 'row', alignItems: 'center', gap: 6 }}
      >
        <Ionicons name="list" size={16} color={INK} />
        <Text style={{ fontSize: 14, fontWeight: '800', color: INK }}>
          {t('camera.listChip', { n: String(items.length), kcal: Math.round(totals.calories).toLocaleString() })}
        </Text>
      </PressScale>
    ) : null;

  const torchButton = <RoundButton icon={torch ? 'flash' : 'flash-outline'} label={t('camera.torch')} onPress={() => setTorch((v) => !v)} active={torch} />;
  const closeButton = <RoundButton icon="close" label={t('common.close')} onPress={close} />;

  const modeLabel = (m: Mode) => (m === 'photo' ? t('camera.modePhoto') : m === 'label' ? t('camera.modeLabel') : t('camera.modeScan'));
  const MODE_ICON: Record<Mode, string> = { photo: 'camera-outline', label: 'document-text-outline', scan: 'barcode-outline' };

  const libraryButton = (size: number) => (
    <Pressable onPress={pickFromLibrary} accessibilityRole="button" accessibilityLabel={t('camera.fromLibrary')}
      style={{ width: size, height: size, borderRadius: size * 0.3, borderWidth: 2, borderColor: LINE, backgroundColor: FINDER, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="images-outline" size={22} color={PAPER} />
    </Pressable>
  );

  const shutterButton = (size: number) =>
    mode !== 'scan' ? (
      <Pressable onPress={takePhoto} disabled={!ready || taking} accessibilityRole="button" accessibilityLabel={t('camera.shutter')}
        style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 4, borderColor: PAPER, alignItems: 'center', justifyContent: 'center', opacity: ready ? 1 : 0.5 }}>
        {taking ? <ActivityIndicator color={YELLOW} /> : <View style={{ width: size - 18, height: size - 18, borderRadius: (size - 18) / 2, backgroundColor: YELLOW }} />}
      </Pressable>
    ) : (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="barcode-outline" size={34} color={'#8C8B86'} />
      </View>
    );

  const listButton = (size: number) => (
    <Pressable onPress={() => setListOpen(true)} accessibilityRole="button" accessibilityLabel={t('log.viewList')}
      style={{ width: size, height: size, borderRadius: size * 0.3, borderWidth: 2, borderColor: LINE, backgroundColor: FINDER, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name="list" size={22} color={PAPER} />
      {items.length > 0 ? (
        <View style={{ position: 'absolute', top: -8, right: -8, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 5, backgroundColor: YELLOW, borderWidth: 2, borderColor: INK, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: FONTS.mono, fontSize: 12, fontWeight: '700', color: INK }}>{items.length}</Text>
        </View>
      ) : null}
    </Pressable>
  );

  /** Scanned product (or "not found"): a bottom sheet on phones, a card beside the preview on the open Duo. */
  const scanResult = found ? (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ width: 64, height: 64, borderRadius: 14, borderWidth: 1.5, borderColor: c.borderSecondary, backgroundColor: '#FFFFFF', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {found.imageUrl ? (
            <Image source={{ uri: found.imageUrl }} style={{ width: '100%', height: '100%' }} resizeMode="contain" accessibilityIgnoresInvertColors />
          ) : (
            <Ionicons name="barcode-outline" size={26} color="#0A0A0A" />
          )}
        </View>
        <Text numberOfLines={3} style={{ flex: 1, fontSize: 17, fontWeight: '800', lineHeight: 21, color: c.textPrimary }}>{found.food}</Text>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 36, fontWeight: '800', letterSpacing: -1.4, lineHeight: 38, color: c.textPrimary }}>{Math.round(found.calories * servings)}</Text>
          <Text style={{ fontFamily: FONTS.mono, fontSize: 10, color: c.textSecondary }}>KCAL</Text>
        </View>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        {([['protein', found.protein], ['carbs', found.carbs], ['fat', found.fat]] as const).map(([k, v]) => (
          <View key={k} style={{ flex: 1, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 12, backgroundColor: c.cardBackground, borderWidth: 1.5, borderColor: c.divider, gap: 2 }}>
            <Text style={{ fontFamily: FONTS.mono, fontSize: 10, color: c.textSecondary }}>{t(`log.${k}`)}</Text>
            <Text style={{ fontSize: 19, fontWeight: '800', color: c.textPrimary }}>{Math.round(v * servings * 10) / 10}g</Text>
          </View>
        ))}
      </View>
      {found.fiber != null || found.sodium != null ? (
        <Text style={{ fontFamily: FONTS.mono, fontSize: 12, color: c.textSecondary }}>
          {[
            found.fiber != null && `${t('micros.fiber' as any)} ${formatG(found.fiber * servings)} g`,
            found.sodium != null && `${t('micros.sodium' as any)} ${formatMg(found.sodium * servings)} mg`,
          ].filter(Boolean).join('   ')}
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 13, color: c.textSecondary }}>{t('camera.servings')}</Text>
        <Pressable onPress={() => setServings((v) => Math.max(0.5, v <= 1 ? v - 0.5 : v - 1))} accessibilityRole="button" accessibilityLabel={t('log.lessServing')} hitSlop={6}
          style={{ width: 36, height: 36, borderRadius: 10, borderWidth: 2, borderColor: c.borderPrimary, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="remove" size={18} color={c.textPrimary} />
        </Pressable>
        <Text style={{ fontFamily: FONTS.mono, fontSize: 15, fontWeight: '700', minWidth: 34, textAlign: 'center', color: c.textPrimary }}>×{servings}</Text>
        <Pressable onPress={() => setServings((v) => Math.min(20, v < 1 ? v + 0.5 : v + 1))} accessibilityRole="button" accessibilityLabel={t('log.moreServing')} hitSlop={6}
          style={{ width: 36, height: 36, borderRadius: 10, borderWidth: 2, borderColor: c.borderPrimary, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="add" size={18} color={c.textPrimary} />
        </Pressable>
        <Pressable onPress={resumeScanning} hitSlop={8} accessibilityRole="button" style={{ marginLeft: 'auto' }}>
          <Text style={{ fontSize: 14, fontWeight: '700', color: c.textSecondary }}>{t('camera.notThis')}</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label={t('log.addToList')} icon="add" onPress={addToList} disabled={logging} style={{ flex: 1 }} />
        <Button label={t('camera.logNow')} variant="outline" onPress={logNow} loading={logging} style={{ flex: 1 }} />
      </View>
    </>
  ) : (
    <>
      <View style={{ gap: 4 }}>
        <Text style={{ fontSize: 20, fontWeight: '800', color: c.textPrimary }}>{t('camera.notFound')}</Text>
        <Text style={{ fontSize: 14, lineHeight: 20, color: c.textSecondary }}>{t('camera.notFoundBody', { code: missing ?? '' })}</Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button label={t('camera.keepScanning')} onPress={resumeScanning} style={{ flex: 1 }} />
        <Button label={t('log.manualEntry' as any)} variant="outline" onPress={() => goTo('/(tabs)/log', { manualCode: missing ?? '' })} style={{ flex: 1 }} />
      </View>
    </>
  );

  const cartSheet = <CartSheet visible={listOpen} onClose={() => setListOpen(false)} onLogAll={onLogAll} logging={logging} />;

  // ── iPhone Duo open: preview on one half, controls on the other, nothing on the fold ──
  // Side by side: preview left, controls under the right thumb.
  // Turned a quarter (held like a laptop or stood on a table like a tripod):
  // preview on top, controls on the bottom half.
  if (layout.fold) {
    const { fold } = layout;
    const side = fold.axis === 'vertical';
    const R = 28;
    const finderBox = side
      ? { left: 0, top: 0, bottom: 0, width: fold.start, borderTopRightRadius: R, borderBottomRightRadius: R }
      : { left: 0, right: 0, top: 0, height: fold.start, borderBottomLeftRadius: R, borderBottomRightRadius: R };
    const controlsBox = side
      ? {
          left: fold.start + fold.width, right: 0, top: 0, bottom: 0, borderTopLeftRadius: R, borderBottomLeftRadius: R,
          paddingTop: insets.top + 24, paddingBottom: insets.bottom + 20, paddingLeft: 26, paddingRight: insets.right + 22,
        }
      : {
          left: 0, right: 0, top: fold.start + fold.width, bottom: 0, borderTopLeftRadius: R, borderTopRightRadius: R,
          paddingTop: 22, paddingBottom: insets.bottom + 18, paddingLeft: insets.left + 26, paddingRight: insets.right + 26,
        };
    const barTop = insets.top + 16;
    const kcalLeft = Math.round(kcalGoal - todayCalories);
    const proteinLeft = Math.round(proteinTarget - todayProtein);
    const dayCard = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: FINDER, borderWidth: 2, borderColor: LINE }}>
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: YELLOW, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '-4deg' }] }}>
          <Ionicons name="restaurant-outline" size={20} color={INK} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text numberOfLines={1} style={{ fontSize: 16, fontWeight: '800', color: PAPER }}>
            {kcalLeft >= 0 ? t('camera.todayLeft', { kcal: kcalLeft.toLocaleString() }) : t('camera.todayOver', { kcal: (-kcalLeft).toLocaleString() })}
          </Text>
          <Text numberOfLines={1} style={{ fontSize: 13, color: MUTED }}>
            {proteinLeft > 0 ? t('camera.proteinLeft', { g: String(proteinLeft) }) : t('camera.proteinDone')}
          </Text>
        </View>
      </View>
    );

    return (
      <View style={{ flex: 1, backgroundColor: '#000000' }}>
        <View style={[{ position: 'absolute', overflow: 'hidden', backgroundColor: FINDER }, finderBox]}>
          {camera}
          {finderOverlay(false)}
          {flashLayer}
          <View style={{ position: 'absolute', top: barTop, left: insets.left + 16, right: side ? 16 : insets.right + 16, flexDirection: 'row', justifyContent: 'space-between' }}>
            {closeButton}
            {torchButton}
          </View>
          {addedToast(barTop + 56)}
        </View>

        <View style={[{ position: 'absolute', backgroundColor: INK, gap: side ? 18 : 14 }, controlsBox]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40, gap: 10 }}>
            <Text style={{ fontFamily: FONTS.mono, fontSize: 12, letterSpacing: 1, color: '#8C8B86' }}>{t('camera.title')}</Text>
            {listChip}
          </View>

          {sheetOpen ? (
            <Animated.View entering={FadeInDown.duration(220)} style={{ borderRadius: 24, padding: 18, gap: 14, backgroundColor: c.backgroundPrimary }}>
              {scanResult}
            </Animated.View>
          ) : (
            <>
              <View accessibilityRole="tablist" style={{ flexDirection: side ? 'column' : 'row', gap: side ? 10 : 8 }}>
                {(['photo', 'label', 'scan'] as const).map((m) => {
                  const on = m === mode;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => switchMode(m)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      style={{
                        flex: side ? undefined : 1, height: side ? 56 : 50, paddingHorizontal: 16, borderRadius: side ? 18 : 25,
                        borderWidth: 2, borderColor: on ? YELLOW : LINE, backgroundColor: on ? YELLOW : 'transparent',
                        flexDirection: 'row', alignItems: 'center', justifyContent: side ? 'flex-start' : 'center', gap: 10,
                      }}
                    >
                      <Ionicons name={MODE_ICON[m] as any} size={20} color={on ? INK : MUTED} />
                      <Text style={{ fontSize: side ? 17 : 15, fontWeight: on ? '800' : '700', color: on ? INK : MUTED }}>{modeLabel(m)}</Text>
                    </Pressable>
                  );
                })}
                <Pressable
                  onPress={openSearch}
                  accessibilityRole="button"
                  accessibilityHint={t('quickLog.caption')}
                  style={{
                    flex: side ? undefined : 1, height: side ? 56 : 50, paddingHorizontal: 16, borderRadius: side ? 18 : 25,
                    borderWidth: 2, borderColor: LINE, backgroundColor: 'transparent',
                    flexDirection: 'row', alignItems: 'center', justifyContent: side ? 'flex-start' : 'center', gap: 10,
                  }}
                >
                  <Ionicons name="search-outline" size={20} color={MUTED} />
                  <Text style={{ fontSize: side ? 17 : 15, fontWeight: '700', color: MUTED }}>{t('log.searchShort')}</Text>
                </Pressable>
              </View>
              <Text style={{ fontSize: 15, lineHeight: 21, color: MUTED }}>{hint}</Text>
              {dayCard}
            </>
          )}

          <View style={{ flex: 1 }} />
          {/* The bottom half is short when turned a quarter: the product card takes the room. */}
          {sheetOpen && !side ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: side ? 4 : 30 }}>
              {libraryButton(58)}
              {shutterButton(side ? 96 : 92)}
              {listButton(58)}
            </View>
          )}
        </View>

        {cartSheet}
      </View>
    );
  }

  return (
    // Left/right insets: on iPhone Duo the status bar is a column on the right
    // edge, which covered the torch button.
    <View style={{ flex: 1, backgroundColor: INK, paddingLeft: insets.left, paddingRight: insets.right }}>
      {/* Top bar */}
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 18, paddingBottom: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {closeButton}
        {listChip ?? <Text style={{ fontFamily: FONTS.mono, fontSize: 12, letterSpacing: 1, color: '#8C8B86' }}>{t('camera.title')}</Text>}
        {torchButton}
      </View>

      {/* Viewfinder */}
      <View style={{ flex: 1, marginHorizontal: 14, borderRadius: 28, overflow: 'hidden', backgroundColor: FINDER }}>
        {camera}
        {finderOverlay(true)}
        {flashLayer}
        {addedToast(14)}
      </View>

      {/* Modes */}
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: 14, paddingBottom: 10 }}>
        {(['photo', 'label', 'scan'] as const).map((m) => {
          const on = m === mode;
          return (
            <Pressable
              key={m}
              onPress={() => switchMode(m)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, backgroundColor: on ? YELLOW : 'transparent', justifyContent: 'center' }}
            >
              <Text style={{ fontSize: 15, fontWeight: on ? '800' : '700', color: on ? INK : MUTED }}>{modeLabel(m)}</Text>
            </Pressable>
          );
        })}
        {/* Not a camera mode: opens the Log tab's search, for meals nobody photographed. */}
        <Pressable
          onPress={openSearch}
          accessibilityRole="button"
          accessibilityHint={t('quickLog.caption')}
          style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, flexDirection: 'row', alignItems: 'center', gap: 5 }}
        >
          <Ionicons name="search-outline" size={15} color={MUTED} />
          <Text style={{ fontSize: 15, fontWeight: '700', color: MUTED }}>{t('log.searchShort')}</Text>
        </Pressable>
      </View>

      {/* Controls */}
      <View style={{ height: 96, paddingHorizontal: 34, paddingBottom: insets.bottom, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        {libraryButton(54)}
        {shutterButton(80)}
        {listButton(54)}
      </View>

      {/* Scan result */}
      {sheetOpen ? (
        <Animated.View
          entering={SlideInDown.duration(260).easing(Easing.out(Easing.cubic))}
          style={{
            position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 12, paddingHorizontal: 18, paddingBottom: insets.bottom + 18,
            borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: c.backgroundPrimary, gap: 14,
          }}
        >
          <View style={{ alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: c.borderSecondary }} />
          {scanResult}
        </Animated.View>
      ) : null}

      {cartSheet}
    </View>
  );
}
