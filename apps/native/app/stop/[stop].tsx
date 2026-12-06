import { NaverMapMarkerOverlay } from "@mj-studio/react-native-naver-map";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import Storage from "expo-sqlite/kv-store";
import { BusFrontIcon, ChevronLeftIcon, StarIcon } from "lucide-react-native";
import {
	useCallback,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable, withUniwind } from "uniwind";

import { DetailMapScreen } from "@/components/detail/detail-map-screen";
import { MapCallout } from "@/components/map/map-callout";
import { VehicleMarkers } from "@/components/map/vehicle-markers";
import { ArrivalRow } from "@/components/transit/arrival-row";
import { LineBadge } from "@/components/transit/line-badge";
import { AppButton } from "@/components/ui/app-button";
import { AppText } from "@/components/ui/app-text";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { Section } from "@/components/ui/section";
import { StatusTag } from "@/components/ui/status-tag";
import { useAppTheme } from "@/contexts/app-theme-context";
import { fetchStopRoutes, type StopRoutes } from "@/lib/detail/detail-client";
import { stopFitRegion } from "@/lib/detail/stop-camera";
import type { StopRouteRow } from "@/lib/detail/stop-model";
import { useScreenVisible } from "@/lib/detail/use-screen-visible";
import { useStopLive } from "@/lib/detail/use-stop-live";
import { appFavorites } from "@/lib/favorites/app-favorites";
import { favoriteId } from "@/lib/favorites/favorites";
import { t } from "@/lib/i18n/t";
import type { MessageKey } from "@/lib/i18n/translate";
import { createMapRefCache } from "@/lib/map/map-client";
import type { MapRegion } from "@/lib/map/route-shape";
import { MAP_REF_STALE_MS } from "@/lib/map/use-map-data";
import { WATCH_MAX } from "@/lib/map/watch-registry";
import { usePreferences } from "@/lib/preferences/use-preferences";
import { refStaleTime } from "@/lib/ref/ref-client";
import { loadSearchIndex } from "@/lib/search/search-client";
import { stopSubtitleKey } from "@/lib/search/search-view-model";
import { serverClient } from "@/lib/server/app-server";
import type { EtaStatus } from "@/lib/transit/eta-status";

const Star = withUniwind(StarIcon);
const BackIcon = withUniwind(ChevronLeftIcon);
const BusIcon = withUniwind(BusFrontIcon);

const STAR_SIZE = 22;
const ICON_SIZE = 20;
/** 몇 정류장 앞에서 오는 버스까지 화면에 담는 확대 수준. */
const MAP_ZOOM = 15;
const MS_PER_SEC = 1000;
/** 정류장 핀: 흰 머리 32 + 아래 꼬리, 이름표는 핀 위로 띄운다. */
const PIN_SIZE = 32;
const PIN_HEIGHT = 40;
const PIN_BUS_ICON_SIZE = 18;
const PIN_ANCHOR = { x: 0.5, y: 1 } as const;
const CALLOUT_LIFT = PIN_HEIGHT + 2;
const PIN_TAIL_STYLE = {
	height: 8,
	marginTop: -2,
	transform: [{ rotate: "45deg" }],
	width: 8,
} as const;

const stopRefCache = createMapRefCache(Storage);

const TAG_KEY: Record<EtaStatus["kind"], MessageKey> = {
	ended: "eta.ended",
	estimated: "commute.lock.tag.estimated",
	live: "commute.lock.tag.live",
};

/**
 * 정류장 핀. iOS는 마커 뷰를 한 번만 찍으므로 테두리 있는 머리에 `overflow-hidden`을 주고,
 * 테마가 바뀔 때만 `key`로 그림을 다시 만든다.
 */
function StopPin({ lat, lng }: { lat: number; lng: number }) {
	const { isDark } = useAppTheme();
	return (
		<NaverMapMarkerOverlay
			anchor={PIN_ANCHOR}
			height={PIN_HEIGHT}
			latitude={lat}
			longitude={lng}
			width={PIN_SIZE}
		>
			<View
				className="items-center"
				collapsable={false}
				key={`stop-pin/${isDark ? "dark" : "light"}`}
				style={{ height: PIN_HEIGHT, width: PIN_SIZE }}
			>
				<View className="size-8 items-center justify-center overflow-hidden rounded-full border-[3px] border-transit-bus-trunk bg-white">
					<BusIcon
						colorClassName="accent-transit-bus-trunk"
						size={PIN_BUS_ICON_SIZE}
					/>
				</View>
				<View className="bg-transit-bus-trunk" style={PIN_TAIL_STYLE} />
			</View>
		</NaverMapMarkerOverlay>
	);
}

function RouteRow({
	onOpen,
	row,
}: {
	onOpen: (href: string) => void;
	row: StopRouteRow;
}) {
	// 렌더마다 새 함수를 만들지 않도록 고정한다
	const { href } = row;
	const open = useCallback(() => onOpen(href), [onOpen, href]);
	return (
		<ArrivalRow
			eta={row.status?.text ?? ""}
			leading={
				<View className="min-w-13 items-start">
					<LineBadge
						mode="bus"
						name={row.shortName}
						region="seoul"
						routeType={row.routeType}
					/>
				</View>
			}
			onPress={open}
			status={
				row.status === null
					? { kind: "estimated", label: "" }
					: { kind: row.status.kind, label: t(TAG_KEY[row.status.kind]) }
			}
			title={row.directionLabel ?? row.shortName}
		/>
	);
}

function RoutesBody({
	onOpen,
	rows,
}: {
	onOpen: (href: string) => void;
	rows: StopRouteRow[] | null;
}) {
	if (rows === null) {
		return (
			<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
				{t("stopDetail.loading")}
			</AppText>
		);
	}
	if (rows.length === 0) {
		return (
			<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
				{t("stopDetail.noRoutes")}
			</AppText>
		);
	}
	return rows.map((row) => (
		<RouteRow key={row.line} onOpen={onOpen} row={row} />
	));
}

function subtitleOf(
	arsId: string | null,
	towards: string | null
): string | null {
	const key = stopSubtitleKey({
		arsId,
		lat: 0,
		lng: 0,
		name: "",
		stop: "",
		towards,
	});
	return key === null
		? null
		: t(key, { arsId: arsId ?? "", towards: towards ?? "" });
}

function StopHeader({
	freshness,
	name,
	subtitle,
}: {
	freshness: { kind: "estimated" | "live"; seconds: number } | null;
	name: string;
	subtitle: string | null;
}) {
	return (
		<View className="gap-1 px-4 pt-1 pb-3">
			<AppText numberOfLines={1} variant="title3">
				{name}
			</AppText>
			{subtitle === null ? null : (
				<AppText
					className="text-text-secondary"
					numberOfLines={1}
					variant="bodyS"
				>
					{subtitle}
				</AppText>
			)}
			{freshness === null ? null : (
				<View className="flex-row items-center gap-1.5">
					<StatusTag kind={freshness.kind} label={t(TAG_KEY[freshness.kind])} />
					<AppText className="text-text-secondary" variant="caption">
						{t("stopDetail.updated", { seconds: freshness.seconds })}
					</AppText>
				</View>
			)}
		</View>
	);
}

function StopScreen({
	data,
	towards,
}: {
	data: StopRoutes;
	towards: string | null;
}) {
	const router = useRouter();
	const [preferences] = usePreferences();
	const visible = useScreenVisible();
	const favorites = useSyncExternalStore(
		appFavorites.subscribe,
		appFavorites.get
	);
	const { live, mapRetry, markers, now, rows, updatedAt } = useStopLive(
		data,
		visible
	);
	// 다가오는 버스를 처음 받았을 때 한 번만 영역을 정한다(undefined는 아직 정하지 않음, null은 줌 15 그대로).
	// 버스가 움직일 때마다 카메라를 다시 맞추면 지도가 계속 흔들린다.
	const [fitRegion, setFitRegion] = useState<MapRegion | null | undefined>(
		undefined
	);
	useEffect(() => {
		if (fitRegion !== undefined || markers.length === 0) {
			return;
		}
		setFitRegion(
			stopFitRegion(
				{ latitude: data.lat, longitude: data.lng },
				markers.map((marker) => marker.observedPosition)
			)
		);
	}, [data.lat, data.lng, fitRegion, markers]);
	const camera = useMemo(
		() =>
			fitRegion
				? { region: fitRegion }
				: { latitude: data.lat, longitude: data.lng, zoom: MAP_ZOOM },
		[data.lat, data.lng, fitRegion]
	);
	const mapFailed = useMemo(
		() =>
			mapRetry === null
				? null
				: { body: t("detailMap.mapFailed.body"), onRetry: mapRetry },
		[mapRetry]
	);
	const openRoute = useCallback(
		(href: string) => router.push(href as never),
		[router]
	);
	// lucide는 color를 stroke에만 써서 fill=currentColor가 검정이 된다. 토큰 색을 직접 넘긴다.
	const starColor = useCSSVariable("--color-icon-primary");
	const favoriteKey = favoriteId({ kind: "stop", stop: data.stop });
	const isFavorite = favorites.some((entry) => entry.id === favoriteKey);
	const toggleFavorite = useCallback(() => {
		appFavorites.toggle({
			addedAt: Date.now(),
			arsId: data.arsId,
			id: favoriteKey,
			kind: "stop",
			name: data.name,
			stop: data.stop,
			towards,
		});
	}, [data, favoriteKey, towards]);

	const favorite = (
		<IconButton
			accessibilityLabel={t(
				isFavorite ? "stopDetail.favoriteRemove" : "stopDetail.favorite"
			)}
			onPress={toggleFavorite}
			variant="glass"
		>
			<Star
				colorClassName="accent-icon-primary"
				fill={isFavorite && typeof starColor === "string" ? starColor : "none"}
				size={STAR_SIZE}
			/>
		</IconButton>
	);
	// 노선 보기를 한 번도 받지 못했으면 갱신 줄을 감춘다.
	const freshness =
		updatedAt === null
			? null
			: {
					kind: live ? ("live" as const) : ("estimated" as const),
					seconds: Math.max(0, Math.floor((now - updatedAt) / MS_PER_SEC)),
				};
	const overLimit =
		new Set(data.routes.map((route) => route.line)).size > WATCH_MAX;

	return (
		<DetailMapScreen
			camera={camera}
			favorite={favorite}
			mapFailed={mapFailed}
			overlays={
				<>
					<StopPin lat={data.lat} lng={data.lng} />
					<MapCallout
						kind="subject"
						label={data.name}
						latitude={data.lat}
						lift={CALLOUT_LIFT}
						longitude={data.lng}
					/>
					<VehicleMarkers
						selectedKey={null}
						smooth={preferences.smoothVehicleMotion}
						vehicles={markers}
					/>
				</>
			}
			recenterLabel={t("detailMap.recenterStop")}
			sheetBody={
				<View className="gap-4 px-4">
					<OfflineNotice />
					<Section title={t("stopDetail.routes")}>
						{overLimit ? (
							<View className="p-3">
								<InlineNotice body={t("stopDetail.notice")} />
							</View>
						) : null}
						<RoutesBody onOpen={openRoute} rows={rows} />
					</Section>
				</View>
			}
			sheetHeader={
				<StopHeader
					freshness={freshness}
					name={data.name}
					subtitle={subtitleOf(data.arsId, towards)}
				/>
			}
		/>
	);
}

/** 정류장 정보를 받기 전이거나 못 받았을 때의 전체 화면. 지도는 그리지 않는다. */
function StopFallback({
	failed,
	onRetry,
}: {
	failed: boolean;
	onRetry: () => void;
}) {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const goBack = useCallback(() => router.back(), [router]);
	return (
		<View className="flex-1 bg-bg-canvas" style={{ paddingTop: insets.top }}>
			<View className="px-4 pt-2 pb-2">
				<IconButton accessibilityLabel={t("common.back")} onPress={goBack}>
					<BackIcon colorClassName="accent-icon-primary" size={ICON_SIZE} />
				</IconButton>
			</View>
			<OfflineNotice className="px-4 pb-2" />
			{failed ? (
				<EmptyState
					action={
						<AppButton
							label={t("stopDetail.retry")}
							onPress={onRetry}
							size="medium"
							variant="secondary"
						/>
					}
					body={t("stopDetail.unavailable.body")}
					title={t("stopDetail.unavailable.title")}
				/>
			) : (
				<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
					{t("stopDetail.loading")}
				</AppText>
			)}
		</View>
	);
}

/** 08 정류장 상세. 전면 지도와 3단계 시트. 지나는 노선의 도착과 버스 위치를 실시간으로 보인다. */
export default function StopDetailScreen() {
	const { stop } = useLocalSearchParams<{ stop: string }>();
	const routesQuery = useQuery({
		queryFn: () => fetchStopRoutes(serverClient, stop),
		queryKey: ["stop-routes", stop],
		staleTime: refStaleTime,
	});
	// 방면은 검색 색인에만 있다. 색인이 없어도 화면은 뜬다.
	const indexQuery = useQuery({
		queryFn: () => loadSearchIndex(serverClient, stopRefCache),
		queryKey: ["search-index"],
		staleTime: MAP_REF_STALE_MS,
	});
	const retry = useCallback(() => {
		routesQuery.refetch();
	}, [routesQuery]);
	const towards =
		indexQuery.data?.stops.find((entry) => entry.stop === stop)?.towards ??
		null;
	const result = routesQuery.data;
	// 받은 적이 없고 실패했을 때만 실패 칸을 보인다. 서버가 모르는 정류장(경기·인천 포함)도 여기로 온다.
	if (result?.ok) {
		return <StopScreen data={result.value} towards={towards} />;
	}
	return <StopFallback failed={result !== undefined} onRetry={retry} />;
}
