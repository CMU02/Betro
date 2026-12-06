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
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { Pressable, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { withUniwind } from "uniwind";

import { DetailSheet } from "@/components/detail/detail-sheet";
import { AppButton } from "@/components/ui/app-button";
import { AppText } from "@/components/ui/app-text";
import { IconButton } from "@/components/ui/icon-button";
import { type DetentName, sheetDetents } from "@/lib/detail/sheet-detents";
import { t } from "@/lib/i18n/t";
import type { MapRegion } from "@/lib/map/route-shape";
import { useHere } from "@/lib/map/use-here";
import { useMapTheme } from "@/lib/map/use-map-theme";

const BackIcon = withUniwind(ChevronLeftIcon);
const LocateIcon = withUniwind(LocateFixedIcon);
const PinIcon = withUniwind(MapPinIcon);
const FailedMapIcon = withUniwind(MapIcon);

const MAP_STYLE = { flex: 1 } as const;
const TOP_GAP = 8;
/** 위쪽 버튼 줄 높이(IconButton size-10). 지도 위쪽 여백과 실패 안내의 윗변에 쓴다. */
const TOP_ROW_HEIGHT = 40;
/** 오른쪽 내 위치 버튼(right-4 + size-10)과 그 옆 간격. 돌아가기 알약은 양쪽에서 이만큼 비운다. */
const LOCATE_COLUMN = 16 + 40 + 8;
/** 시트 윗변과 그 위에 뜨는 버튼 사이. */
const SHEET_GAP = 16;
const ICON_SIZE = 20;
const FAILED_ICON_SIZE = 32;
/** 내 위치로 옮길 때 확대 수준. */
const HERE_ZOOM = 16;

export interface DetailMapScreenProps {
	/** 처음 위치이자 돌아가기 목표. 나중에 바뀌면 사용자가 지도를 옮기지 않았을 때만 그리로 옮긴다. */
	camera:
		| { latitude: number; longitude: number; zoom: number }
		| { region: MapRegion };
	/** 오른쪽 위 반투명 버튼 자리. */
	favorite: ReactNode;
	/** 지도를 못 받았을 때 가운데 안내. `body`는 화면마다 맞는 설명이고, 없으면 제목과 다시 시도만 보인다. */
	mapFailed?: { body?: string; onRetry: () => void } | null;
	/** NaverMapView 자식(선·마커). */
	overlays: ReactNode;
	recenterLabel: string;
	sheetBody: ReactNode;
	sheetHeader: ReactNode;
}

/**
 * 역·정류장·노선 상세의 공통 틀. 전면 지도 위에 위쪽 버튼 줄, 내 위치 버튼, 돌아가기 알약, 3단계 시트를 얹는다.
 * 시트가 가린 만큼 `mapPadding.bottom`, 위쪽 버튼 줄만큼 `mapPadding.top`을 줘서 카메라 중심과 영역 맞춤이
 * 보이는 지도 영역 안에 오게 한다. 펼침 단계에서는 지도 위 버튼·알약·실패 안내를 감춘다.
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
	const mapTheme = useMapTheme();
	const { top: topInset, bottom: bottomInset } = useSafeAreaInsets();
	const { height: screenHeight, width: screenWidth } = useWindowDimensions();
	const mapRef = useRef<NaverMapViewRef | null>(null);
	// 시트는 중간 단계로 뜬다. 첫 렌더부터 그 높이를 여백으로 줘야 처음 카메라가 시트 밑으로 들어가지 않는다.
	const [sheetHeight, setSheetHeight] = useState(
		() =>
			screenHeight -
			sheetDetents({ bottomInset, screenHeight, topInset }).medium
	);
	const [detent, setDetent] = useState<DetentName>("medium");
	// 펼침에서는 지도가 거의 다 가려진다. 그때 여백을 따라 키우면 보이는 영역이 몇 pt만 남아 카메라가 튀므로 마지막 값을 둔다.
	const [mapBottom, setMapBottom] = useState(sheetHeight);
	const [userMoved, setUserMoved] = useState(false);
	const here = useHere();

	const handleDetentChange = useCallback(
		(next: DetentName, visibleHeight: number) => {
			setDetent(next);
			setSheetHeight(visibleHeight);
			if (next !== "full") {
				setMapBottom(visibleHeight);
			}
		},
		[]
	);
	const handleCameraChanged = useCallback(({ reason }: { reason: string }) => {
		if (reason === "Gesture") {
			setUserMoved(true);
		}
	}, []);
	// 화면이 처음 카메라를 나중에 바꾸면(예: 정류장 지도가 다가오는 버스를 받은 뒤) 사용자가 지도를 옮기지 않았을 때만 따라간다.
	const shownCamera = useRef(camera);
	useEffect(() => {
		if (shownCamera.current === camera) {
			return;
		}
		shownCamera.current = camera;
		if (userMoved) {
			return;
		}
		if ("region" in camera) {
			mapRef.current?.animateRegionTo(camera.region);
		} else {
			mapRef.current?.animateCameraTo(camera);
		}
	}, [camera, userMoved]);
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
			// 코드로 옮긴 카메라는 Gesture가 아니라서 여기서 돌아가기 알약을 띄운다.
			setUserMoved(true);
		}
	}, [here]);
	// 첫 영역 맞춤(initialRegion)은 여백이 적용되기 전에 한 번만 돌 수 있어, 지도가 준비되면 여백 안에 다시 맞춘다.
	const handleInitialized = useCallback(() => {
		if ("region" in camera) {
			mapRef.current?.animateRegionTo({ ...camera.region, duration: 0 });
		}
	}, [camera]);

	const topRowBottom = topInset + TOP_GAP + TOP_ROW_HEIGHT;
	const mapPadding = useMemo(
		() => ({ bottom: mapBottom, top: topRowBottom }),
		[mapBottom, topRowBottom]
	);
	const topRowStyle = useMemo(() => ({ top: topInset + TOP_GAP }), [topInset]);
	const aboveSheetStyle = useMemo(
		() => ({ bottom: sheetHeight + SHEET_GAP }),
		[sheetHeight]
	);
	const pillStyle = useMemo(
		() => ({ maxWidth: Math.max(0, screenWidth - 2 * LOCATE_COLUMN) }),
		[screenWidth]
	);
	const failedStyle = useMemo(
		() => ({ bottom: sheetHeight, top: topRowBottom }),
		[sheetHeight, topRowBottom]
	);
	// 펼침에서는 시트가 지도를 거의 덮어 지도 위 버튼과 안내가 시트·위쪽 버튼과 겹친다.
	const showMapControls = detent !== "full";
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
				{...mapTheme}
				onCameraChanged={handleCameraChanged}
				onInitialized={handleInitialized}
				ref={mapRef}
				style={MAP_STYLE}
			>
				{overlays}
			</NaverMapView>
			{mapFailed && showMapControls ? (
				<View
					className="absolute right-0 left-0 items-center justify-center px-8"
					pointerEvents="box-none"
					style={failedStyle}
				>
					<View className="w-full items-center gap-2 rounded-2xl bg-bg-surface p-6">
						<FailedMapIcon
							colorClassName="accent-icon-tertiary"
							size={FAILED_ICON_SIZE}
						/>
						<AppText className="text-center" variant="bodyMStrong">
							{t("detailMap.mapFailed.title")}
						</AppText>
						{mapFailed.body === undefined ? null : (
							<AppText
								className="text-center text-text-secondary"
								variant="bodyS"
							>
								{mapFailed.body}
							</AppText>
						)}
						<AppButton
							className="mt-2"
							label={t("errorBoundary.retry")}
							onPress={mapFailed.onRetry}
							size="medium"
							variant="secondary"
						/>
					</View>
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
			{here && showMapControls ? (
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
			{userMoved && showMapControls ? (
				<View
					className="absolute right-0 left-0 items-center"
					pointerEvents="box-none"
					style={aboveSheetStyle}
				>
					<Pressable
						accessibilityRole="button"
						className="h-10 flex-row items-center gap-1.5 rounded-full bg-bg-glass px-4"
						onPress={handleRecenter}
						style={pillStyle}
					>
						<PinIcon colorClassName="accent-icon-primary" size={16} />
						<AppText className="shrink" numberOfLines={1} variant="labelM">
							{recenterLabel}
						</AppText>
					</Pressable>
				</View>
			) : null}
			<DetailSheet header={sheetHeader} onDetentChange={handleDetentChange}>
				{sheetBody}
			</DetailSheet>
		</View>
	);
}
