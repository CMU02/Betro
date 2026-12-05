import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import Storage from "expo-sqlite/kv-store";
import { ChevronLeftIcon, StarIcon } from "lucide-react-native";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useCSSVariable, withUniwind } from "uniwind";

import { DetailMapScreen } from "@/components/detail/detail-map-screen";
import { MapCallout } from "@/components/map/map-callout";
import { NearbyLines } from "@/components/map/route-lines";
import { VehicleMarkers } from "@/components/map/vehicle-markers";
import { ArrivalRow } from "@/components/transit/arrival-row";
import { LineBadge } from "@/components/transit/line-badge";
import { AppButton } from "@/components/ui/app-button";
import { AppText } from "@/components/ui/app-text";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { OfflineNotice } from "@/components/ui/offline-notice";
import { Section } from "@/components/ui/section";
import { Segmented } from "@/components/ui/segmented";
import { StatusTag } from "@/components/ui/status-tag";
import { useAppTheme } from "@/contexts/app-theme-context";
import { fetchStationView, STATION_VIEW_MAX } from "@/lib/detail/detail-client";
import {
	stationEndedBody,
	stationLinePaths,
	stationMapTrains,
	stationServiceEnded,
	stationSummary,
} from "@/lib/detail/station-map-model";
import {
	type LineMapState,
	type StationDirectionRow,
	stationModel,
	stationSectionPhase,
} from "@/lib/detail/station-model";
import {
	type StationViewPhase,
	type StationViewSnapshot,
	settleStationView,
	stationPollInterval,
	stationViewAt,
	stationViewPhase,
} from "@/lib/detail/station-view-poll";
import { useNowMs } from "@/lib/detail/use-now-ms";
import { useScreenVisible } from "@/lib/detail/use-screen-visible";
import { appFavorites } from "@/lib/favorites/app-favorites";
import { favoriteId } from "@/lib/favorites/favorites";
import { t } from "@/lib/i18n/t";
import type { MessageKey } from "@/lib/i18n/translate";
import { lineColor } from "@/lib/map/line-color";
import type { SubwayMap } from "@/lib/map/map-client";
import { createMapRefCache } from "@/lib/map/map-client";
import { nearbyMarkers } from "@/lib/map/nearby-markers";
import { MAP_REF_STALE_MS, subwayRefMapQuery } from "@/lib/map/use-map-data";
import { useNearbyTrains } from "@/lib/map/use-nearby-trains";
import { usePreferences } from "@/lib/preferences/use-preferences";
import {
	loadSearchIndex,
	type SearchStation,
} from "@/lib/search/search-client";
import { lineNameKey, stationLineKeys } from "@/lib/search/search-view-model";
import { serverClient } from "@/lib/server/app-server";
import type { EtaStatus } from "@/lib/transit/eta-status";
import { hexWithAlpha, type ThemeMode } from "@/theme/tokens";

const Star = withUniwind(StarIcon);
const BackIcon = withUniwind(ChevronLeftIcon);

const STAR_SIZE = 22;
const ICON_SIZE = 20;
/** 두세 역 밖에서 오는 열차까지 화면에 담는 확대 수준. */
const MAP_ZOOM = 13.5;
/** 역 이름표를 역 점 위로 띄운다. 기본 지도의 역 기호와 이름 글자를 가리지 않게 한다. */
const CALLOUT_LIFT = 18;
const MS_PER_SEC = 1000;
/** 고른 노선의 선 두께와 다른 노선의 선 알파. */
const SELECTED_LINE_WIDTH = 6;
const OTHER_LINE_ALPHA = 0.18;
const SELECTED_Z_INDEX = 1;
/** 수집기 ALL 간격(80초)보다 자주 불러도 상류 호출은 늘지 않는다. */
export const STATION_VIEW_POLL_MS = 15_000;

const stationRefCache = createMapRefCache(Storage);

const TAG_KEY: Record<EtaStatus["kind"], MessageKey> = {
	ended: "eta.ended",
	estimated: "commute.lock.tag.estimated",
	live: "commute.lock.tag.live",
};

function lineLabel(line: string): string {
	const key = lineNameKey(line);
	return key === null ? line.slice(line.indexOf(":") + 1) : t(key);
}

/** 노선 지도를 받아 노선 ref로 묶는다. 응답이나 상태가 바뀔 때만 새 객체를 낸다. */
function useLineMaps(lines: string[]): {
	maps: Record<string, SubwayMap>;
	states: Record<string, LineMapState>;
} {
	// 근처 열차(useNearbyTrains)와 같은 쿼리라 노선마다 한 번만 받고, 지도 실패 카드의 다시 시도가 도착 행도 고친다.
	const queries = useQueries({
		queries: lines.map((line) => subwayRefMapQuery(line)),
	});
	// 실패는 dataUpdatedAt을 바꾸지 않으므로 status와 실패 횟수도 함께 본다(안 그러면 loading에 머문다).
	const signature = queries
		.map(
			(query) => `${query.dataUpdatedAt}:${query.status}:${query.failureCount}`
		)
		.join(",");
	// biome-ignore lint/correctness/useExhaustiveDependencies: 지도 응답이나 상태가 바뀔 때만(signature) 다시 만든다.
	return useMemo(() => {
		const maps: Record<string, SubwayMap> = {};
		const states: Record<string, LineMapState> = {};
		lines.forEach((line, index) => {
			const query = queries[index];
			if (query?.data === undefined) {
				// 첫 실패에서 바로 failed로 본다. 재시도(기본 3회)를 다 기다리면 도착 정보가 수십 초 가려진다.
				states[line] =
					query?.status === "error" || (query?.failureCount ?? 0) > 0
						? "failed"
						: "loading";
			} else {
				maps[line] = query.data as SubwayMap;
				states[line] = "ready";
			}
		});
		return { maps, states };
	}, [lines, signature]);
}

function DirectionRows({
	direction,
	line,
	onOpenTrain,
}: {
	direction: StationDirectionRow;
	line: string;
	onOpenTrain: (trainNo: string, line: string) => void;
}) {
	if (direction.rows.length === 0) {
		return (
			<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
				{`${direction.directionLabel} · ${t("stationDetail.noArrivals")}`}
			</AppText>
		);
	}
	return direction.rows.map((row) => (
		<ArrivalRow
			eta={row.status.text}
			key={row.key}
			leading={<LineBadge line={line} mode="subway" name={lineLabel(line)} />}
			onPress={
				row.trainNo === null
					? undefined
					: () => onOpenTrain(row.trainNo as string, line)
			}
			status={{ kind: row.status.kind, label: t(TAG_KEY[row.status.kind]) }}
			subtitle={
				row.trainNo === null
					? undefined
					: t("map.sheet.trainNo", { no: row.trainNo })
			}
			title={direction.directionLabel}
		/>
	));
}

function FirstLastRows({
	directions,
	phase,
}: {
	directions: StationDirectionRow[];
	phase: StationViewPhase;
}) {
	if (phase !== "ready") {
		return (
			<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
				{t(
					phase === "loading"
						? "stationDetail.loading"
						: "stationDetail.unavailable.title"
				)}
			</AppText>
		);
	}
	const hasClock = directions.some(
		(d) => d.firstLabel !== null || d.lastLabel !== null
	);
	if (!hasClock) {
		return (
			<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
				{t("stationDetail.noService")}
			</AppText>
		);
	}
	return directions.map((direction) => (
		<View
			className="flex-row items-center justify-between px-4 py-3"
			key={direction.key}
		>
			<AppText variant="bodyM">{direction.directionLabel}</AppText>
			<AppText className="text-text-secondary" variant="bodyS">
				{`${t("stationDetail.first")} ${direction.firstLabel ?? "-"} · ${t("stationDetail.last")} ${direction.lastLabel ?? "-"}`}
			</AppText>
		</View>
	));
}

function ArrivalsBody({
	directions,
	line,
	onOpenTrain,
	onRetry,
	phase,
}: {
	directions: StationDirectionRow[];
	line: string;
	onOpenTrain: (trainNo: string, line: string) => void;
	onRetry: () => void;
	phase: StationViewPhase;
}) {
	if (phase === "failed") {
		return (
			<EmptyState
				action={
					<AppButton
						label={t("stationDetail.retry")}
						onPress={onRetry}
						size="medium"
						variant="secondary"
					/>
				}
				body={t("stationDetail.unavailable.body")}
				title={t("stationDetail.unavailable.title")}
			/>
		);
	}
	if (phase === "loading") {
		return (
			<AppText className="px-4 py-3 text-text-secondary" variant="bodyS">
				{t("stationDetail.loading")}
			</AppText>
		);
	}
	return directions.map((direction) => (
		<DirectionRows
			direction={direction}
			key={direction.key}
			line={line}
			onOpenTrain={onOpenTrain}
		/>
	));
}

function EndedCard({ body }: { body: string }) {
	return (
		<View className="gap-1 px-4 py-4">
			<AppText variant="bodyMStrong">{t("stationDetail.ended")}</AppText>
			<AppText className="text-text-secondary" variant="bodyS">
				{body}
			</AppText>
		</View>
	);
}

/** 시트 머리의 메타 줄. 접힌 시트에서는 이 줄이 도착 요약이다. */
function metaOf({
	directions,
	ended,
	phase,
}: {
	directions: StationDirectionRow[];
	ended: boolean;
	phase: StationViewPhase;
}): string {
	if (phase === "failed") {
		return t("stationDetail.unavailable.title");
	}
	if (phase === "loading") {
		return t("stationDetail.loading");
	}
	return ended ? t("stationDetail.ended") : stationSummary(directions);
}

function StationHeader({
	freshness,
	lines,
	meta,
	name,
}: {
	freshness: { kind: "estimated" | "live"; seconds: number } | null;
	lines: string[];
	meta: string;
	name: string;
}) {
	return (
		<View className="gap-1 px-4 pt-1 pb-3">
			<View className="flex-row gap-1">
				{lines.map((line) => (
					<LineBadge
						key={line}
						line={line}
						mode="subway"
						name={lineLabel(line)}
					/>
				))}
			</View>
			<AppText numberOfLines={1} variant="title3">
				{name}
			</AppText>
			<AppText
				className="text-text-secondary"
				numberOfLines={1}
				variant="bodyS"
			>
				{meta}
			</AppText>
			{freshness === null ? null : (
				<View className="flex-row items-center gap-1.5">
					<StatusTag kind={freshness.kind} label={t(TAG_KEY[freshness.kind])} />
					<AppText className="text-text-secondary" variant="caption">
						{t("stationDetail.updated", { seconds: freshness.seconds })}
					</AppText>
				</View>
			)}
		</View>
	);
}

function StationScreen({ station }: { station: SearchStation }) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { isDark } = useAppTheme();
	const [preferences] = usePreferences();
	const themeMode: ThemeMode = isDark ? "dark" : "light";
	const favorites = useSyncExternalStore(
		appFavorites.subscribe,
		appFavorites.get
	);
	const lines = useMemo(() => stationLineKeys(station), [station]);
	// 화면이 가려지거나 앱이 뒤로 가면 폴링을 멈춘다.
	const visible = useScreenVisible();
	const viewKey = ["station-view", station.key];
	const viewQuery = useQuery({
		enabled: visible,
		queryFn: async () =>
			settleStationView(
				queryClient.getQueryData<StationViewSnapshot>(viewKey),
				await fetchStationView(
					serverClient,
					station.members.slice(0, STATION_VIEW_MAX)
				),
				Date.now()
			),
		queryKey: viewKey,
		refetchInterval: stationPollInterval(visible, STATION_VIEW_POLL_MS),
	});
	const [picked, setPicked] = useState<string | null>(null);
	const { maps, states } = useLineMaps(lines);
	const phase = stationViewPhase(viewQuery.data);
	// 도착은 1초마다 다시 센다. 폴링이 오래 실패하면 마지막 도착판을 추정으로 내리고 지난 열차는 뺀다.
	const now = useNowMs(visible);
	const view = stationViewAt(viewQuery.data, now);
	const models = useMemo(
		() => (view === null ? [] : stationModel(view, maps, now)),
		[view, maps, now]
	);
	const selectedLine =
		picked !== null && lines.includes(picked) ? picked : (lines[0] ?? "");
	const directions = models
		.filter((model) => model.line === selectedLine)
		.flatMap((model) => model.directions);
	const rawDirections =
		view?.stations
			.filter((entry) => entry.line === selectedLine)
			.flatMap((entry) => entry.directions) ?? [];
	// 고른 노선의 지도를 받기 전에는 방면 대신 상행·하행이 먼저 보이지 않도록 두 카드를 loading에 둔다.
	const sectionPhase = stationSectionPhase(
		phase,
		states[selectedLine] ?? "failed"
	);
	const ended =
		sectionPhase === "ready" && stationServiceEnded(rawDirections, now);

	const here = useMemo(
		() => ({ latitude: station.lat, longitude: station.lng }),
		[station.lat, station.lng]
	);
	const camera = useMemo(() => ({ ...here, zoom: MAP_ZOOM }), [here]);
	// 노선 키는 둘 다 노선 ref(`seoul-subway:line2`)라 그대로 맞춘다.
	const nearby = useNearbyTrains(here, lines);
	const trainMarkers = useMemo(() => {
		const entries = stationMapTrains(nearby.trains, selectedLine, directions);
		const markers = nearbyMarkers(
			entries.map((entry) => entry.train),
			themeMode
		);
		return markers.map((marker, index) => ({
			...marker,
			caption: entries[index]?.caption,
		}));
	}, [nearby.trains, selectedLine, directions, themeMode]);
	const linePaths = useMemo(
		() =>
			stationLinePaths(nearby.paths, selectedLine).map((path) => {
				const selected = path.line === selectedLine;
				const color = lineColor(
					{ line: path.line, mode: "subway", name: "" },
					themeMode
				);
				return {
					color: selected ? color : hexWithAlpha(color, OTHER_LINE_ALPHA),
					key: path.key,
					shape: path.shape,
					width: selected ? SELECTED_LINE_WIDTH : undefined,
					zIndex: selected ? SELECTED_Z_INDEX : 0,
				};
			}),
		[nearby.paths, selectedLine, themeMode]
	);

	const { failed: mapLoadFailed, retry: retryMap } = nearby;
	const mapFailed = useMemo(
		() =>
			mapLoadFailed
				? { body: t("detailMap.mapFailed.body"), onRetry: retryMap }
				: null,
		[mapLoadFailed, retryMap]
	);
	const retry = useCallback(() => {
		viewQuery.refetch();
	}, [viewQuery]);

	// lucide는 color를 stroke에만 써서 fill=currentColor가 검정이 된다. 토큰 색을 직접 넘긴다.
	const starColor = useCSSVariable("--color-icon-primary");
	const favoriteKey = favoriteId({ key: station.key, kind: "station" });
	const isFavorite = favorites.some((entry) => entry.id === favoriteKey);
	const toggleFavorite = useCallback(() => {
		appFavorites.toggle({
			addedAt: Date.now(),
			id: favoriteKey,
			kind: "station",
			members: station.members,
			name: station.name,
		});
	}, [favoriteKey, station]);
	const openTrain = useCallback(
		(trainNo: string, line: string) =>
			router.push(
				`/train/${encodeURIComponent(trainNo)}?line=${encodeURIComponent(line)}` as never
			),
		[router]
	);

	const generatedAt =
		viewQuery.data?.result.ok === true
			? viewQuery.data.result.value.generatedAt
			: null;
	const freshness =
		sectionPhase === "ready" && generatedAt !== null
			? {
					kind: rawDirections.some((entry) => entry.etaState === "live")
						? ("live" as const)
						: ("estimated" as const),
					seconds: Math.max(0, Math.floor((now - generatedAt) / MS_PER_SEC)),
				}
			: null;

	const favorite = (
		<IconButton
			accessibilityLabel={t(
				isFavorite ? "stationDetail.favoriteRemove" : "stationDetail.favorite"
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

	return (
		<DetailMapScreen
			camera={camera}
			favorite={favorite}
			mapFailed={mapFailed}
			overlays={
				<>
					<NearbyLines paths={linePaths} />
					<MapCallout
						kind="subject"
						label={station.name}
						latitude={station.lat}
						lift={CALLOUT_LIFT}
						longitude={station.lng}
					/>
					<VehicleMarkers
						selectedKey={null}
						smooth={preferences.smoothVehicleMotion}
						vehicles={trainMarkers}
					/>
				</>
			}
			recenterLabel={t("detailMap.recenterStation")}
			sheetBody={
				<View className="gap-4 px-4">
					<OfflineNotice />
					{lines.length > 1 ? (
						<Segmented
							onChange={setPicked}
							options={lines.map((line) => ({
								key: line,
								label: lineLabel(line),
							}))}
							value={selectedLine}
						/>
					) : null}
					<View className="overflow-hidden rounded-lg bg-bg-surface-raised">
						{ended ? (
							<EndedCard body={stationEndedBody(directions)} />
						) : (
							<ArrivalsBody
								directions={directions}
								line={selectedLine}
								onOpenTrain={openTrain}
								onRetry={retry}
								phase={sectionPhase}
							/>
						)}
					</View>
					<Section title={t("stationDetail.firstLast")}>
						<FirstLastRows directions={directions} phase={sectionPhase} />
					</Section>
				</View>
			}
			sheetHeader={
				<StationHeader
					freshness={freshness}
					lines={lines}
					meta={metaOf({ directions, ended, phase: sectionPhase })}
					name={station.name}
				/>
			}
		/>
	);
}

/** 역을 못 찾았거나 아직 찾는 중일 때의 전체 화면. 지도는 그리지 않는다. */
function StationFallback({ notFound }: { notFound: boolean }) {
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
			{notFound ? (
				<EmptyState
					body={t("stationDetail.notFound.body")}
					title={t("stationDetail.notFound.title")}
				/>
			) : null}
		</View>
	);
}

/** 08 역 상세. 전면 지도와 3단계 시트. 도착판은 15초마다 다시 받는다. */
export default function StationDetailScreen() {
	const { key } = useLocalSearchParams<{ key: string }>();
	const indexQuery = useQuery({
		queryFn: () => loadSearchIndex(serverClient, stationRefCache),
		queryKey: ["search-index"],
		staleTime: MAP_REF_STALE_MS,
	});
	const station = useMemo(
		() => indexQuery.data?.stations.find((entry) => entry.key === key) ?? null,
		[indexQuery.data, key]
	);
	if (station === null) {
		const notFound = indexQuery.isError || indexQuery.data !== undefined;
		return <StationFallback notFound={notFound} />;
	}
	return <StationScreen station={station} />;
}
