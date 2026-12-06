import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { BusFrontIcon, ChevronLeftIcon, StarIcon } from "lucide-react-native";
import {
	useCallback,
	useEffect,
	useMemo,
	useState,
	useSyncExternalStore,
} from "react";
import { Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable, withUniwind } from "uniwind";
import { DetailMapScreen } from "@/components/detail/detail-map-screen";
import { DirectionArrows } from "@/components/map/direction-arrows";
import { RouteLines } from "@/components/map/route-lines";
import { VehicleMarkers } from "@/components/map/vehicle-markers";
import { LineBadge } from "@/components/transit/line-badge";
import { TimelineStop } from "@/components/transit/timeline-stop";
import { AppText } from "@/components/ui/app-text";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { InlineNotice } from "@/components/ui/inline-notice";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { Section } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { StatusTag } from "@/components/ui/status-tag";
import { useAppTheme } from "@/contexts/app-theme-context";
import { type BusFreshness, busFreshnessOf } from "@/lib/detail/bus-freshness";
import { busRefMapQuery, busRouteViewQuery } from "@/lib/detail/bus-queries";
import {
	type BusRouteModel,
	type BusTimelineStop,
	busRouteModel,
	directionSpansM,
	lineVehicles,
} from "@/lib/detail/bus-route-model";
import {
	busRouteUnavailable,
	busRouteViewAt,
} from "@/lib/detail/bus-route-view-poll";
import type { BusRouteViewResponse } from "@/lib/detail/detail-client";
import { useBusMarkers } from "@/lib/detail/use-bus-markers";
import { useBusSnapshot } from "@/lib/detail/use-bus-snapshot";
import { useNowMs } from "@/lib/detail/use-now-ms";
import { useScreenVisible } from "@/lib/detail/use-screen-visible";
import { appFavorites } from "@/lib/favorites/app-favorites";
import { favoriteId } from "@/lib/favorites/favorites";
import { t } from "@/lib/i18n/t";
import type { MessageKey } from "@/lib/i18n/translate";
import { appWatchRegistry } from "@/lib/map/app-watch-registry";
import { lineColor } from "@/lib/map/line-color";
import type { BusSnapshotVehicle } from "@/lib/map/map-client";
import { cumulativeM } from "@/lib/map/motion";
import { regionOf } from "@/lib/map/route-shape";
import type { EtaStatus } from "@/lib/transit/eta-status";
import { hexWithAlpha, type ThemeMode } from "@/theme/tokens";

const Star = withUniwind(StarIcon);
const BusIcon = withUniwind(BusFrontIcon);
const BackIcon = withUniwind(ChevronLeftIcon);

const WATCH_OWNER = "bus-detail";
const STAR_SIZE = 22;
const ICON_SIZE = 20;
const ROUTE_PADDING_RATIO = 0.15;
/** 노선 참조 지도를 못 받았을 때 지도를 띄울 서울 시청 근처. */
const SEOUL_CAMERA = {
	latitude: 37.5665,
	longitude: 126.978,
	zoom: 11,
} as const;
const BUS_ICON_SIZE = 16;
const FAINT_LINE_OPACITY = 0.35;
const NO_SPANS: { fromM: number; toM: number }[] = [];
const NO_VEHICLES: BusSnapshotVehicle[] = [];
const NO_DIRECTIONS: string[] = [];
const MS_PER_SEC = 1000;

const TAG_KEY: Record<EtaStatus["kind"], MessageKey> = {
	ended: "eta.ended",
	estimated: "commute.lock.tag.estimated",
	live: "commute.lock.tag.live",
};

function numberParam(value: string | undefined): number | null {
	if (value === undefined) {
		return null;
	}
	const parsed = Number(value);
	return Number.isFinite(parsed) ? parsed : null;
}

/** 보이는 동안만 이 노선을 관측하도록 알린다. 지도 경로의 관측은 registry가 합쳐 지우지 않는다. */
function useWatchLine(line: string, visible: boolean) {
	useEffect(() => {
		if (visible) {
			appWatchRegistry.claim(WATCH_OWNER, [line]);
		} else {
			appWatchRegistry.release(WATCH_OWNER);
		}
	}, [line, visible]);
	useEffect(() => () => appWatchRegistry.release(WATCH_OWNER), []);
}

/** 서버가 모르는 노선(경기·인천 포함)이면 invalid다. 폴링 실패는 마지막 값과 받은 시각을 둔다. */
function useRouteView(line: string, visible: boolean) {
	const queryClient = useQueryClient();
	return useQuery(busRouteViewQuery(line, visible, queryClient));
}

function StopRow({
	first,
	last,
	onSelect,
	stop,
}: {
	first: boolean;
	last: boolean;
	onSelect: (seq: number) => void;
	stop: BusTimelineStop;
}) {
	const { seq } = stop;
	const select = useCallback(() => onSelect(seq), [onSelect, seq]);
	const trailing =
		stop.status === null && !stop.vehicleHere ? undefined : (
			<View className="flex-row items-center gap-2">
				{stop.vehicleHere ? (
					<BusIcon colorClassName="accent-text-accent" size={BUS_ICON_SIZE} />
				) : null}
				{stop.status === null ? null : (
					<AppText variant="bodyMStrong">{stop.status.text}</AppText>
				)}
			</View>
		);
	return (
		<Pressable accessibilityRole="button" onPress={select}>
			<TimelineStop
				first={first}
				last={last}
				name={stop.name}
				state={stop.state}
				trailing={trailing}
			/>
		</Pressable>
	);
}

function VehicleSummary({
	selected,
}: {
	selected: NonNullable<BusRouteModel["selectedVehicle"]>;
}) {
	return (
		<View className="gap-1 rounded-lg bg-bg-surface p-4">
			<View className="flex-row items-center gap-2">
				{selected.plate === null ? null : (
					<AppText variant="bodyMStrong">{selected.plate}</AppText>
				)}
				{selected.lowFloor ? (
					<AppText className="text-text-secondary" variant="caption">
						{t("busDetail.lowFloor")}
					</AppText>
				) : null}
			</View>
			{selected.nextStopName === null ? null : (
				<AppText className="text-text-secondary" variant="bodyS">
					{`${t("busDetail.nextStop")} · ${selected.nextStopName}`}
				</AppText>
			)}
			{selected.status === null || selected.status.text === "" ? null : (
				<AppText variant="bodyS">
					{`${t("busDetail.arrival")} · ${selected.status.text}`}
				</AppText>
			)}
		</View>
	);
}

function FreshnessRow({
	freshness,
	headway,
	running,
	updatedSeconds,
}: {
	freshness: BusFreshness;
	headway: EtaStatus | null;
	running: number;
	/** 노선 보기의 상류 시각에서 지난 초. 받은 적이 없으면 null이다. */
	updatedSeconds: number | null;
}) {
	const { live, showRunning, showTag } = freshness;
	return (
		<View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
			{showTag ? (
				<StatusTag
					kind={live ? "live" : "estimated"}
					label={t(TAG_KEY[live ? "live" : "estimated"])}
				/>
			) : null}
			{showRunning ? (
				<AppText className="text-text-secondary" variant="caption">
					{t("busDetail.running", { n: running })}
				</AppText>
			) : null}
			{headway === null ? null : (
				<AppText className="text-text-secondary" variant="caption">
					{headway.text}
				</AppText>
			)}
			{showTag && updatedSeconds !== null ? (
				<AppText className="text-text-secondary" variant="caption">
					{t("busDetail.updated", { seconds: updatedSeconds })}
				</AppText>
			) : null}
		</View>
	);
}

function Timeline({
	model,
	onSelect,
}: {
	model: BusRouteModel;
	onSelect: (seq: number) => void;
}) {
	const lastIndex = model.stops.length - 1;
	return (
		<Section title={t("busDetail.route")}>
			{model.stops.map((stop, index) => (
				<StopRow
					first={index === 0}
					key={stop.seq}
					last={index === lastIndex}
					onSelect={onSelect}
					stop={stop}
				/>
			))}
		</Section>
	);
}

function routeColor(
	route: BusRouteViewResponse["route"] | null,
	mode: ThemeMode
): string {
	return lineColor(
		{
			mode: "bus",
			name: route?.shortName ?? "",
			region: "seoul",
			routeType: route?.routeType ?? "",
		},
		mode
	);
}

/** 방향이 둘 이상일 때만 보인다. 이름이 없는 노선은 방향 칸이 없다. */
function DirectionTabs({
	directions,
	onChange,
	selected,
}: {
	directions: string[];
	onChange: (key: string) => void;
	selected: string | null;
}) {
	const options = useMemo(
		() =>
			directions.map((name) => ({
				key: name,
				label: t("busDetail.direction", { name }),
			})),
		[directions]
	);
	if (directions.length < 2) {
		return null;
	}
	const value =
		selected !== null && directions.includes(selected)
			? selected
			: (directions[0] ?? "");
	return <Segmented onChange={onChange} options={options} value={value} />;
}

function FavoriteStar({
	line,
	route,
}: {
	line: string;
	route: BusRouteViewResponse["route"] | null;
}) {
	const favorites = useSyncExternalStore(
		appFavorites.subscribe,
		appFavorites.get
	);
	// lucide는 color를 stroke에만 써서 fill=currentColor가 검정이 된다. 토큰 색을 직접 넘긴다.
	const starColor = useCSSVariable("--color-icon-primary");
	const favoriteKey = favoriteId({ kind: "route", line });
	const isFavorite = favorites.some((entry) => entry.id === favoriteKey);
	const toggleFavorite = useCallback(() => {
		if (route === null) {
			return;
		}
		appFavorites.toggle({
			addedAt: Date.now(),
			id: favoriteKey,
			kind: "route",
			line,
			name: route.name,
			routeType: route.routeType,
			shortName: route.shortName,
		});
	}, [favoriteKey, line, route]);
	return (
		<IconButton
			accessibilityLabel={t(
				isFavorite ? "busDetail.favoriteRemove" : "busDetail.favorite"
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
}

function RouteHeader({
	direction,
	freshness,
	headway,
	route,
	running,
	updatedSeconds,
}: {
	direction: string | null;
	freshness: BusFreshness;
	headway: EtaStatus | null;
	route: BusRouteViewResponse["route"] | null;
	running: number;
	updatedSeconds: number | null;
}) {
	return (
		<View className="gap-2 px-4 pt-1 pb-3">
			{route === null ? null : (
				<View className="flex-row items-center gap-3">
					<LineBadge
						mode="bus"
						name={route.shortName}
						region="seoul"
						routeType={route.routeType}
					/>
					<AppText className="flex-1" numberOfLines={1} variant="title3">
						{route.name}
					</AppText>
				</View>
			)}
			{direction === null ? null : (
				<AppText
					className="text-text-secondary"
					numberOfLines={1}
					variant="bodyS"
				>
					{t("busDetail.direction", { name: direction })}
				</AppText>
			)}
			<FreshnessRow
				freshness={freshness}
				headway={headway}
				running={running}
				updatedSeconds={updatedSeconds}
			/>
		</View>
	);
}

/** 노선 정보를 받기 전이거나 찾을 수 없을 때의 전체 화면. 지도는 그리지 않는다. */
function BusFallback({ unavailable }: { unavailable: boolean }) {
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
			{unavailable ? (
				<EmptyState
					body={t("busDetail.unavailable.body")}
					title={t("busDetail.unavailable.title")}
				/>
			) : (
				<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
					{t("busDetail.loading")}
				</AppText>
			)}
		</View>
	);
}

/** 07 버스 노선 상세. 전면 지도에 고른 방향의 노선과 차량을 그리고, 시트에 방면별 운행 경로를 보인다. */
export default function BusRouteDetailScreen() {
	const params = useLocalSearchParams<{
		line: string;
		stop?: string;
		veh?: string;
	}>();
	const { line } = params;
	const { isDark } = useAppTheme();
	const visible = useScreenVisible();
	const [selectedDirection, setSelectedDirection] = useState<string | null>(
		null
	);
	const [selectedSeq, setSelectedSeq] = useState<number | null>(
		numberParam(params.stop)
	);
	const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
		params.veh ?? null
	);

	useWatchLine(line, visible);
	const viewQuery = useRouteView(line, visible);
	const snapshot = useBusSnapshot(visible);
	const mapQuery = useQuery(busRefMapQuery(line, visible));
	// 도착은 1초마다 다시 센다. 폴링이 오래 실패하면 마지막 응답을 추정으로 내린다.
	const now = useNowMs(visible);
	const viewSnapshot = viewQuery.data;
	const view = busRouteViewAt(viewSnapshot, now);
	const map = mapQuery.data ?? null;
	const snapshotVehicles = snapshot?.vehicles ?? NO_VEHICLES;
	// 스냅샷은 모든 노선의 차량이라 이 노선 차량만 지도와 모델에 쓴다.
	const vehicles = useMemo(
		() => (map === null ? NO_VEHICLES : lineVehicles(map, snapshotVehicles)),
		[map, snapshotVehicles]
	);
	const route = view?.route ?? null;
	const color = useMemo(
		() => routeColor(route, isDark ? "dark" : "light"),
		[route, isDark]
	);

	// 고른 차량은 이 노선 차량 중에서만 찾는다. 스냅샷에서 빠지면 모델이 null을 낸다.
	const model = useMemo(
		() =>
			map === null
				? null
				: busRouteModel({
						map,
						now,
						selectedDirection,
						selectedSeq,
						selectedVehicleId,
						vehicles,
						view,
					}),
		[
			map,
			now,
			selectedDirection,
			selectedSeq,
			selectedVehicleId,
			vehicles,
			view,
		]
	);
	// 고른 차량에만 번호를 캡션으로 붙인다.
	const caption = useCallback(
		(vehicleId: string) =>
			vehicleId === selectedVehicleId
				? (vehicles.find((entry) => entry.vehId === vehicleId)?.plainNo ??
					undefined)
				: undefined,
		[selectedVehicleId, vehicles]
	);
	const markers = useBusMarkers(map, vehicles, color, caption);
	const running = model === null ? 0 : markers.length;

	const direction = model?.direction ?? null;
	// 고른 방향의 구간들만 진하게, 나머지(반대 방향)는 옅은 선으로 남는다. 방향 이름이 없으면 노선 전체가 진하다.
	const spans = useMemo(() => {
		if (map === null) {
			return NO_SPANS;
		}
		const found = directionSpansM(map, direction);
		if (found.length > 0) {
			return found;
		}
		return [{ fromM: 0, toM: cumulativeM(map.shape).at(-1) ?? 0 }];
	}, [map, direction]);
	const lines = useMemo(
		() =>
			map === null
				? []
				: spans.map((span, index) => ({
						alightM: span.toM,
						// 진한 구간의 시작일 뿐 승차가 아니라 점은 찍지 않는다.
						boardDot: false,
						boardM: span.fromM,
						color,
						// 옅은 전체 선은 한 번만 그려야 겹쳐 진해지지 않는다.
						faintColor: hexWithAlpha(
							color,
							index === 0 ? FAINT_LINE_OPACITY : 0
						),
						key: `${map.line}:${span.fromM}`,
						shape: map.shape,
					})),
		[map, spans, color]
	);
	const camera = useMemo(() => {
		const region =
			map === null ? null : regionOf(map.shape, ROUTE_PADDING_RATIO);
		return region === null ? SEOUL_CAMERA : { region };
	}, [map]);
	const mapFailed = useMemo(
		() =>
			map === null && mapQuery.isError
				? {
						onRetry: () => {
							mapQuery.refetch();
						},
					}
				: null,
		[map, mapQuery]
	);

	const pickDirection = useCallback((key: string) => {
		setSelectedDirection(key);
		setSelectedSeq(null);
	}, []);
	const pickVehicle = useCallback((key: string) => {
		setSelectedVehicleId((current) => (current === key ? null : key));
	}, []);

	// 서버가 모르는 노선(경기·인천 면허 포함)은 400(invalid)일 때만 찾을 수 없음이다. 오프라인·503은 화면을 지우지 않는다.
	if (busRouteUnavailable(viewSnapshot)) {
		return <BusFallback unavailable />;
	}
	// 다시 받는 중에는 isError가 풀리므로, 실패한 적이 없을 때만 전체 화면 로딩을 쓴다.
	if (map === null && mapQuery.errorUpdateCount === 0) {
		return <BusFallback unavailable={false} />;
	}
	const freshness = busFreshnessOf({
		etaState: view?.etaState ?? null,
		loading: viewQuery.isPending,
		running,
	});
	const fetchedAt = view?.fetchedAt ?? null;
	const updatedSeconds =
		fetchedAt === null
			? null
			: Math.max(0, Math.floor((now - fetchedAt) / MS_PER_SEC));
	return (
		// 지도가 생기면 새 노선 영역으로 카메라를 다시 잡도록 지도 유무로 key를 가른다.
		<DetailMapScreen
			camera={camera}
			favorite={<FavoriteStar line={line} route={route} />}
			key={map === null ? "no-map" : "map"}
			mapFailed={mapFailed}
			overlays={
				map === null ? null : (
					<>
						<RouteLines legs={lines} />
						{spans.map((span) => (
							<DirectionArrows
								fromM={span.fromM}
								key={span.fromM}
								shape={map.shape}
								toM={span.toM}
							/>
						))}
						<VehicleMarkers
							onPress={pickVehicle}
							selectedKey={selectedVehicleId}
							smooth
							vehicles={markers}
						/>
					</>
				)
			}
			recenterLabel={t("detailMap.recenterRoute")}
			sheetBody={
				<View className="gap-4 px-4">
					<OfflineNotice />
					{model?.selectedVehicle ? (
						<VehicleSummary selected={model.selectedVehicle} />
					) : null}
					{freshness.showNotice && !model?.selectedVehicle ? (
						<InlineNotice body={t("busDetail.notice")} />
					) : null}
					<DirectionTabs
						directions={model?.directions ?? NO_DIRECTIONS}
						onChange={pickDirection}
						selected={direction}
					/>
					{model === null ? null : (
						<Timeline model={model} onSelect={setSelectedSeq} />
					)}
				</View>
			}
			sheetHeader={
				<RouteHeader
					direction={direction}
					freshness={freshness}
					headway={model?.headway ?? null}
					route={route}
					running={running}
					updatedSeconds={updatedSeconds}
				/>
			}
		/>
	);
}
