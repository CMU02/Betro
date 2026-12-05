import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
	useAnimatedStyle,
	useReducedMotion,
	useSharedValue,
	withSpring,
	withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";

import {
	type DetentName,
	nextDetent,
	sheetDetents,
	snapDetent,
} from "@/lib/detail/sheet-detents";
import { t } from "@/lib/i18n/t";

/** 본문 아래 여백은 하단 인셋에 이만큼 더한다. */
const CONTENT_BOTTOM_GAP = 16;
/** 손잡이(w-9 h-1)는 작아서 누르기 쉽게 위아래로 이만큼 넓힌다. */
const GRABBER_HIT_SLOP = { bottom: 12, left: 24, right: 24, top: 12 } as const;
/** 세로로 이만큼 움직여야 끌기로 본다. 그 전의 누르기는 손잡이 Pressable이 받는다. */
const PAN_ACTIVE_OFFSET_Y: [number, number] = [-8, 8];
const SPRING = { damping: 28, mass: 1, stiffness: 260 } as const;

export interface DetailSheetProps {
	/** ScrollView 안 본문. */
	children: ReactNode;
	/** 손잡이 아래, 끌기를 받는 머리 영역(배지·이름·메타·갱신 시각). */
	header: ReactNode;
	initial?: DetentName;
	/** 지도 mapPadding용. visibleHeight는 화면에 보이는 시트 높이다. */
	onDetentChange?: (detent: DetentName, visibleHeight: number) => void;
}

/**
 * 지도 위에 얹는 3단계(접힘·중간·펼침) 아래 시트.
 * 손잡이와 머리 영역을 끌면 움직이고, 손잡이를 누르면 단계를 돌아가며 바뀐다.
 */
export function DetailSheet({
	header,
	children,
	initial = "medium",
	onDetentChange,
}: DetailSheetProps) {
	const { height: screenHeight } = useWindowDimensions();
	const { top: topInset, bottom: bottomInset } = useSafeAreaInsets();
	const reduceMotion = useReducedMotion();
	const detents = useMemo(
		() => sheetDetents({ bottomInset, screenHeight, topInset }),
		[bottomInset, screenHeight, topInset]
	);
	const [detent, setDetent] = useState<DetentName>(initial);
	const translateY = useSharedValue(detents[initial]);
	const detentRef = useRef(initial);
	const dragStartY = useSharedValue(0);

	const moveTo = useCallback(
		(name: DetentName, velocityY = 0) => {
			detentRef.current = name;
			setDetent(name);
			translateY.value = reduceMotion
				? withTiming(detents[name], { duration: 0 })
				: withSpring(detents[name], { ...SPRING, velocity: velocityY });
		},
		[detents, reduceMotion, translateY]
	);

	const release = useCallback(
		(y: number, velocityY: number) => {
			moveTo(snapDetent({ detents, velocityY, y }), velocityY);
		},
		[detents, moveTo]
	);

	// 화면 크기나 인셋이 바뀌면 현재 단계의 새 위치로 바로 맞춘다.
	useEffect(() => {
		translateY.value = detents[detentRef.current];
	}, [detents, translateY]);

	useEffect(() => {
		onDetentChange?.(detent, screenHeight - detents[detent]);
	}, [detent, detents, onDetentChange, screenHeight]);

	// 매초 다시 그려도 끌기 도중 제스처가 다시 설정되지 않도록 고정한다.
	const pan = useMemo(
		() =>
			Gesture.Pan()
				.activeOffsetY(PAN_ACTIVE_OFFSET_Y)
				.onBegin(() => {
					"worklet";
					dragStartY.value = translateY.value;
				})
				.onUpdate((event) => {
					"worklet";
					const next = dragStartY.value + event.translationY;
					translateY.value = Math.min(
						detents.collapsed,
						Math.max(detents.full, next)
					);
				})
				.onEnd((event, success) => {
					"worklet";
					// 취소됐으면 끌기 시작 위치의 단계로 돌아간다.
					if (success) {
						scheduleOnRN(release, translateY.value, event.velocityY);
						return;
					}
					scheduleOnRN(release, dragStartY.value, 0);
				}),
		[detents, dragStartY, release, translateY]
	);

	const sheetStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: translateY.value }],
	}));

	const handleGrabberPress = useCallback(
		() => moveTo(nextDetent(detent)),
		[detent, moveTo]
	);
	const grabberLabel = t(
		detent === "full" ? "detailSheet.collapse" : "detailSheet.expand"
	);
	// 접힌 만큼 시트 아래가 화면 밖으로 나가므로, 끝까지 스크롤하면 보이도록 그만큼 더 비운다.
	const contentStyle = useMemo(
		() => ({
			paddingBottom:
				bottomInset + CONTENT_BOTTOM_GAP + (detents[detent] - detents.full),
		}),
		[bottomInset, detent, detents]
	);
	const sheetHeight = screenHeight - detents.full;

	return (
		<Animated.View
			className="absolute top-0 right-0 left-0 overflow-hidden rounded-t-2xl bg-bg-surface"
			style={[{ height: sheetHeight }, sheetStyle]}
		>
			<GestureDetector gesture={pan}>
				<View>
					<View className="items-center pt-2 pb-1">
						<Pressable
							accessibilityLabel={grabberLabel}
							accessibilityRole="button"
							hitSlop={GRABBER_HIT_SLOP}
							onPress={handleGrabberPress}
						>
							<View className="h-1 w-9 rounded-full bg-border-strong" />
						</Pressable>
					</View>
					{header}
				</View>
			</GestureDetector>
			<ScrollView contentContainerStyle={contentStyle}>{children}</ScrollView>
		</Animated.View>
	);
}
