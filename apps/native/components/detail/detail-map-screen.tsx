import {
	NaverMapView,
	type NaverMapViewRef,
} from "@mj-studio/react-native-naver-map";
import { useRouter } from "expo-router";
import {
	ChevronLeftIcon,
	LocateFixedIcon,
	MapIcon,
	MapPinIcon,
} from "lucide-react-native";
import { type ReactNode, useCallback, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";

import { DetailSheet } from "@/components/detail/detail-sheet";
import { AppButton } from "@/components/ui/app-button";
import { AppText } from "@/components/ui/app-text";
import { IconButton } from "@/components/ui/icon-button";
import { useAppTheme } from "@/contexts/app-theme-context";
import { t } from "@/lib/i18n/t";
import { mapThemeProps } from "@/lib/map/map-theme";
import type { MapRegion } from "@/lib/map/route-shape";
import { useHere } from "@/lib/map/use-here";

const BackIcon = withUniwind(ChevronLeftIcon);
const LocateIcon = withUniwind(LocateFixedIcon);
const PinIcon = withUniwind(MapPinIcon);
const FailedMapIcon = withUniwind(MapIcon);

const MAP_STYLE = { flex: 1 } as const;
const TOP_GAP = 8;
/** 시트 윗변과 그 위에 뜨는 버튼 사이. */
const SHEET_GAP = 16;
const ICON_SIZE = 20;
const FAILED_ICON_SIZE = 32;
/** 내 위치로 옮길 때 확대 수준. */
const HERE_ZOOM = 16;

export interface DetailMapScreenProps {
	/** 처음 위치이자 돌아가기 목표. */
	camera:
		| { latitude: number; longitude: number; zoom: number }
		| { region: MapRegion };
	/** 오른쪽 위 반투명 버튼 자리. */
	favorite: ReactNode;
	mapFailed?: { onRetry: () => void } | null;
	/** NaverMapView 자식(선·마커). */
	overlays: ReactNode;
	recenterLabel: string;
	sheetBody: ReactNode;
	sheetHeader: ReactNode;
}

/**
 * 역·정류장·노선 상세의 공통 틀. 전면 지도 위에 위쪽 버튼 줄, 내 위치 버튼, 돌아가기 알약, 3단계 시트를 얹는다.
 * 시트가 가린 만큼 `mapPadding.bottom`을 줘서 카메라 중심이 보이는 지도 영역 가운데에 오게 한다.
 */
export function DetailMapScreen({
	camera,
	favorite,
	mapFailed,
	overlays,
	recenterLabel,
	sheetBody,
	sheetHeader,
}: DetailMapScreenProps) {
	const router = useRouter();
	const { isDark } = useAppTheme();
	const { top: topInset } = useSafeAreaInsets();
	const mapRef = useRef<NaverMapViewRef | null>(null);
	const [sheetHeight, setSheetHeight] = useState(0);
	const [userMoved, setUserMoved] = useState(false);
	const here = useHere();

	const handleDetentChange = useCallback(
		(_detent: unknown, visibleHeight: number) => setSheetHeight(visibleHeight),
		[]
	);
	const handleCameraChanged = useCallback(({ reason }: { reason: string }) => {
		if (reason === "Gesture") {
			setUserMoved(true);
		}
	}, []);
	const handleBack = useCallback(() => router.back(), [router]);
	const handleRecenter = useCallback(() => {
		if ("region" in camera) {
			mapRef.current?.animateRegionTo(camera.region);
		} else {
			mapRef.current?.animateCameraTo(camera);
		}
		setUserMoved(false);
	}, [camera]);
	const handleLocate = useCallback(() => {
		if (here) {
			mapRef.current?.animateCameraTo({ ...here, zoom: HERE_ZOOM });
		}
	}, [here]);

	const mapPadding = useMemo(() => ({ bottom: sheetHeight }), [sheetHeight]);
	const topRowStyle = useMemo(() => ({ top: topInset + TOP_GAP }), [topInset]);
	const aboveSheetStyle = useMemo(
		() => ({ bottom: sheetHeight + SHEET_GAP }),
		[sheetHeight]
	);
	const failedStyle = useMemo(() => ({ bottom: sheetHeight }), [sheetHeight]);
	const initialView =
		"region" in camera
			? { initialRegion: camera.region }
			: { initialCamera: camera };

	return (
		<View className="flex-1 bg-bg-canvas">
			<NaverMapView
				isExtentBoundedInKorea
				isShowLocationButton={false}
				isShowZoomControls={false}
				locale="ko"
				mapPadding={mapPadding}
				{...initialView}
				{...mapThemeProps(isDark)}
				onCameraChanged={handleCameraChanged}
				ref={mapRef}
				style={MAP_STYLE}
			>
				{overlays}
			</NaverMapView>
			{mapFailed ? (
				<View
					className="absolute top-0 right-0 left-0 items-center justify-center gap-2 px-8"
					pointerEvents="box-none"
					style={failedStyle}
				>
					<FailedMapIcon
						colorClassName="accent-icon-tertiary"
						size={FAILED_ICON_SIZE}
					/>
					<AppText className="text-center" variant="bodyMStrong">
						{t("detailMap.mapFailed.title")}
					</AppText>
					<AppText className="text-center text-text-secondary" variant="bodyS">
						{t("detailMap.mapFailed.body")}
					</AppText>
					<AppButton
						className="mt-2"
						label={t("errorBoundary.retry")}
						onPress={mapFailed.onRetry}
						size="medium"
						variant="secondary"
					/>
				</View>
			) : null}
			<View
				className="absolute right-0 left-0 flex-row items-center justify-between px-4"
				pointerEvents="box-none"
				style={topRowStyle}
			>
				<IconButton
					accessibilityLabel={t("common.back")}
					onPress={handleBack}
					variant="glass"
				>
					<BackIcon colorClassName="accent-icon-primary" size={ICON_SIZE} />
				</IconButton>
				{favorite}
			</View>
			{here ? (
				<View
					className="absolute right-4"
					pointerEvents="box-none"
					style={aboveSheetStyle}
				>
					<IconButton
						accessibilityLabel={t("detailMap.myLocation")}
						onPress={handleLocate}
						variant="glass"
					>
						<LocateIcon colorClassName="accent-icon-primary" size={ICON_SIZE} />
					</IconButton>
				</View>
			) : null}
			{userMoved ? (
				<View
					className="absolute right-0 left-0 items-center"
					pointerEvents="box-none"
					style={aboveSheetStyle}
				>
					<Pressable
						accessibilityRole="button"
						className="h-10 flex-row items-center gap-1.5 rounded-full bg-bg-glass px-4"
						onPress={handleRecenter}
					>
						<PinIcon colorClassName="accent-icon-primary" size={16} />
						<AppText variant="labelM">{recenterLabel}</AppText>
					</Pressable>
				</View>
			) : null}
			<DetailSheet header={sheetHeader} onDetentChange={handleDetentChange}>
				{sheetBody}
			</DetailSheet>
		</View>
	);
}
