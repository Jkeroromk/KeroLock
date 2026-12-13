/**
 * Lock "receipt" primitives: the day as a thermal-paper receipt.
 *
 * The paper is a physical object, so it keeps the same colors in light and
 * dark mode: off-white paper, ink type, yellow only as a highlighter.
 * Build receipt screens from these: ReceiptPaper, ReceiptRule, ReceiptRow,
 * Marker, DotBar, Barcode, Stamp.
 */
import { ReactNode, useEffect, useMemo, useState } from 'react';
import { View, Pressable, Platform, type StyleProp, type ViewStyle, type TextStyle } from 'react-native';
import Svg, { Path, Line } from 'react-native-svg';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withDelay, withTiming } from 'react-native-reanimated';
import { Text } from '@/components/ui/Text';
import { FONTS } from '@/constants/fonts';

export const RECEIPT = {
  paper: '#FBFAF5',
  ink: '#0A0A0A',
  muted: '#6B6A65',
  faint: '#C9C7BE',
  marker: '#FFD43B',
  danger: '#C8321F',
} as const;

const TOOTH_W = 12;
const TOOTH_H = 7;

/** Torn zig-zag edge, drawn to the measured width. */
function TornEdge({ side }: { side: 'top' | 'bottom' }) {
  const [w, setW] = useState(0);
  const d = useMemo(() => {
    if (w <= 0) return '';
    const n = Math.ceil(w / TOOTH_W);
    let p = side === 'top' ? `M0 ${TOOTH_H}` : 'M0 0';
    for (let i = 0; i < n; i++) {
      const x = i * TOOTH_W;
      p += side === 'top'
        ? ` L${x + TOOTH_W / 2} 0 L${x + TOOTH_W} ${TOOTH_H}`
        : ` L${x + TOOTH_W / 2} ${TOOTH_H} L${x + TOOTH_W} 0`;
    }
    return p + ' Z';
  }, [w, side]);
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height: TOOTH_H }} pointerEvents="none">
      {w > 0 ? (
        <Svg width={w} height={TOOTH_H}>
          <Path d={d} fill={RECEIPT.paper} />
        </Svg>
      ) : null}
    </View>
  );
}

/** A strip of receipt paper with torn top and bottom edges. */
export function ReceiptPaper({ children, style, padding = 18, topEdge = true, bottomEdge = true }: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padding?: number;
  topEdge?: boolean;
  bottomEdge?: boolean;
}) {
  return (
    <View style={[Platform.OS === 'ios' ? { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } } : null, style]}>
      {topEdge ? <TornEdge side="top" /> : null}
      <View style={{ backgroundColor: RECEIPT.paper, paddingHorizontal: padding, paddingVertical: padding - 4 }}>
        {children}
      </View>
      {bottomEdge ? <TornEdge side="bottom" /> : null}
    </View>
  );
}

/** Dashed tear line between receipt sections. */
export function ReceiptRule({ style, color = RECEIPT.ink }: { style?: StyleProp<ViewStyle>; color?: string }) {
  return (
    <View style={[{ height: 2, marginVertical: 10 }, style]} pointerEvents="none">
      <Svg width="100%" height={2}>
        <Line x1="0" y1="1" x2="100%" y2="1" stroke={color} strokeWidth={1.5} strokeDasharray="5 4" />
      </Svg>
    </View>
  );
}

/** Mono line item: label on the left, amount on the right. */
export function ReceiptRow({ label, value, lead, muted, bold, valueColor, onPress, accessibilityLabel, style }: {
  label: string;
  value?: string;
  /** Small column before the label, e.g. the time. */
  lead?: string;
  muted?: boolean;
  bold?: boolean;
  valueColor?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const color = muted ? RECEIPT.muted : RECEIPT.ink;
  const text: TextStyle = { fontFamily: FONTS.mono, fontSize: 14, lineHeight: 21, color, fontWeight: bold ? '700' : '400' };
  const body = (
    <>
      {lead ? <Text style={[text, { color: RECEIPT.muted, width: 50 }]}>{lead}</Text> : null}
      <Text numberOfLines={1} style={[text, { flex: 1 }]}>{label}</Text>
      {value != null ? <Text style={[text, { color: valueColor ?? color, marginLeft: 12 }]}>{value}</Text> : null}
    </>
  );
  const rowStyle: StyleProp<ViewStyle> = [{ flexDirection: 'row', alignItems: 'center', minHeight: 26 }, style];
  if (!onPress) return <View style={rowStyle}>{body}</View>;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} hitSlop={4}
      style={({ pressed }) => [rowStyle, { minHeight: 36, opacity: pressed ? 0.55 : 1 }]}>
      {body}
    </Pressable>
  );
}

/** Text with a yellow highlighter stroke behind its lower half. */
export function Marker({ children, style, color = RECEIPT.marker }: { children: ReactNode; style?: StyleProp<TextStyle>; color?: string }) {
  return (
    <View style={{ alignSelf: 'flex-start' }}>
      <View pointerEvents="none" style={{ position: 'absolute', left: -4, right: -4, top: '42%', bottom: '8%', backgroundColor: color, transform: [{ rotate: '-1deg' }] }} />
      <Text style={style}>{children}</Text>
    </View>
  );
}

/** Dot-matrix progress: a row of filled / empty cells. */
export function DotBar({ progress, cells = 14, color = RECEIPT.ink, style }: {
  progress: number;
  cells?: number;
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const filled = Math.round(Math.max(0, Math.min(1, progress || 0)) * cells);
  return (
    <View style={[{ flexDirection: 'row', gap: 2, alignItems: 'center' }, style]} pointerEvents="none">
      {Array.from({ length: cells }, (_, i) => (
        <View key={i} style={{ flex: 1, height: 10, backgroundColor: i < filled ? color : 'transparent', borderWidth: i < filled ? 0 : 1, borderColor: RECEIPT.faint }} />
      ))}
    </View>
  );
}

/** Decorative barcode; the same seed always gives the same bars. */
export function Barcode({ seed = 'lock', height = 36, style }: { seed?: string; height?: number; style?: StyleProp<ViewStyle> }) {
  const bars = useMemo(() => {
    let h = 0;
    for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
    const out: number[] = [];
    for (let i = 0; i < 46; i++) {
      h = (h * 1103515245 + 12345) >>> 0;
      out.push(1 + ((h >>> 16) % 3));
    }
    return out;
  }, [seed]);
  return (
    <View style={[{ flexDirection: 'row', justifyContent: 'space-between', height }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {bars.map((w, i) => <View key={i} style={{ width: w, height: '100%', backgroundColor: RECEIPT.ink }} />)}
    </View>
  );
}

/** Rubber stamp ("LOCKED", "LOGGED"). Thumps in when it first appears. */
export function Stamp({ label, color = RECEIPT.ink, rotate = -12, style }: {
  label: string;
  color?: string;
  rotate?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const scale = useSharedValue(1.6);
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.value = withDelay(250, withTiming(0.88, { duration: 120 }));
    scale.value = withDelay(250, withSpring(1, { damping: 11, stiffness: 320, mass: 0.6 }));
  }, [opacity, scale]);
  const anim = useAnimatedStyle(() => ({ opacity: opacity.value, transform: [{ rotate: `${rotate}deg` }, { scale: scale.value }] }));
  return (
    <Animated.View pointerEvents="none" style={[{ borderWidth: 3, borderColor: color, borderRadius: 4, paddingHorizontal: 10, paddingVertical: 3 }, anim, style]}>
      <Text style={{ fontFamily: FONTS.mono, fontWeight: '700', fontSize: 16, letterSpacing: 2, color }}>{label}</Text>
    </Animated.View>
  );
}

/** Dotted leader between a menu item and its price. */
export function Leader({ color = RECEIPT.muted, style }: { color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flex: 1, height: 4, marginHorizontal: 6, alignSelf: 'flex-end', marginBottom: 6 }, style]} pointerEvents="none">
      <Svg width="100%" height={4}>
        <Line x1="2" y1="2" x2="100%" y2="2" stroke={color} strokeWidth={2} strokeDasharray="0.1 5" strokeLinecap="round" />
      </Svg>
    </View>
  );
}

/** Centered section heading between rules: "—— 最近吃过 ——". */
export function ReceiptHeading({ children, style }: { children: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 8 }, style]}>
      <View style={{ flex: 1, height: 1.5, backgroundColor: RECEIPT.ink }} />
      <Text style={{ fontFamily: FONTS.mono, fontSize: 12, letterSpacing: 2, color: RECEIPT.ink }}>{children}</Text>
      <View style={{ flex: 1, height: 1.5, backgroundColor: RECEIPT.ink }} />
    </View>
  );
}
