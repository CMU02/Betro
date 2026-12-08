# 상세 화면 큰 지도 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 역·정류장·버스 노선 상세를 "지도 전면 + 3단 바텀 시트" 구조로 바꾸고, 지도에는 그 화면의 주제만 보여 줍니다. 정류장에는 실시간 버스를 띄웁니다.

**Architecture:**
- **공용 틀 하나.** 세 화면이 같은 틀을 씁니다.
  - `DetailMapScreen`: 전면 지도, 반투명 뒤로가기·즐겨찾기 버튼, 내 위치 버튼, 돌아가기 버튼, `DetailSheet`
  - `DetailSheet`: gesture-handler와 reanimated로 만든 3단 시트
- **순수 로직은 `lib/detail/*`에 둡니다.** 시트 단계 계산, 지도 위 열차 고르기, 정류장 실시간 합치기, 접힘 요약 문구를 bun test로 고정합니다.
- **화면 파일은 조립만 합니다.**
- **버스 데이터 훅은 공용으로 뺍니다.** 버스 상세에 있던 스냅샷·마커 훅을 `lib/detail`로 꺼내, 정류장 화면과 같이 씁니다.

**Tech Stack:** Expo 58 (RN 0.88, Hermes), expo-router, `@mj-studio/react-native-naver-map` 2.10, react-native-gesture-handler 3.3, react-native-reanimated 4.7, TanStack Query, uniwind/heroui-native, bun test, Ultracite(Biome).

**Spec:** `docs/superpowers/specs/2026-12-05-detail-screens-map-first-design.md` (Figma 원본 node 표 포함)

## Global Constraints

- 브랜치는 `develop`에서 따고, PR은 `develop`으로 냅니다. 커밋 메시지와 PR 본문에 AI 서명·출처 표기를 넣지 않습니다.
- 작업 트리에 있는 커밋 안 된 `apps/native/components/map/vehicle-markers.tsx` 변경(선택 마커 `overflow-hidden` 수정)은 이 계획 첫 커밋 전에 별도 커밋으로 올립니다. 이 계획의 커밋에 섞지 않습니다.
- 문구는 `apps/native/lib/i18n/messages-ko.ts`에만 둡니다(해요체). 받침에 따라 바뀌는 조사가 붙는 동적 문구("{name}으로")는 만들지 않습니다.
- 색·간격은 uniwind 클래스 토큰(`bg-bg-glass`, `text-text-secondary` 등)으로 씁니다. hex 값을 직접 적지 않습니다(노선색은 `lineColor`).
- 실시간과 추정은 `StatusTag` 글자로 구분합니다.
- 서버에는 노선 ref만 보냅니다(`appWatchRegistry`). 좌표는 보내지 않습니다.
- iOS 마커 뷰에 테두리가 있으면 `overflow-hidden`을 줍니다. 마커 그림을 다시 만들어야 하면 `key`를 바꿉니다.
- Hermes 호환: `toSorted`, `toReversed`, `findLast` 등 ES2023 배열 메서드를 쓰지 않습니다(`lib/hermes-compat.test.ts`).
- 기기 확인은 Task 9에서 한 번에 합니다. iOS는 시뮬레이터, Android는 S20입니다. Metro는 `CI=1` 없이 띄웁니다.
- 테스트는 `cd apps/native && bun test <path>`, 린트는 루트에서 `bunx ultracite check <files>`, 타입 검사는 `cd apps/native && bunx tsc --noEmit -p .`입니다.

## Review Focus

1. **열차 번호 맞추기.** 역 도착판의 `approaching[].vehicleId`와 스냅샷의 `rawTrainNo`가 같은 문자열이 아닐 수 있습니다(시간표 차량은 접두사 `TIMETABLE_PREFIX`). 시간표 차량은 지도에 그리지 않고, 매칭은 정확히 같을 때만 합니다. Task 4에 테스트가 있습니다.
2. **관측 상한.** 지나는 노선이 6개를 넘는 정류장. 즐겨찾기 노선을 먼저 고르고, 나머지 노선 행은 배차간격 상태를 그대로 보여 줘야 합니다. Task 6에 테스트가 있습니다.
3. **도착 정보가 늦게 오는 경우.** 정류장 노선의 `bus-route-view`가 실패하거나 아직 오지 않았을 때, 그 행은 배차간격으로 남아야 합니다. 빈칸이나 "운행 종료"로 바뀌면 안 됩니다. Task 6에 테스트가 있습니다.
4. **짧은 화면과 큰 글꼴.** 높이 667pt(iPhone SE)에서도 시트 접힘·중간 단계가 겹치지 않아야 합니다. 중간 단계는 최소 높이를 지킵니다. Task 1에 테스트가 있습니다.
5. **시트 안 스크롤과 끌기.** 끌기는 손잡이와 머리 영역에서만 받습니다. 본문 ScrollView 스크롤과 충돌하면 안 됩니다. Task 2에서 구조로 막고, Task 9 기기 확인 항목에 넣습니다.

---

### Task 1: 시트 단계 계산

**Files:**
- Create: `apps/native/lib/detail/sheet-detents.ts`
- Test: `apps/native/lib/detail/sheet-detents.test.ts`

**Interfaces:**
- Produces:
  - `type DetentName = "collapsed" | "medium" | "full"`
  - `interface SheetDetents { collapsed: number; medium: number; full: number }`: 각 단계에서 시트 윗변의 y(pt, 화면 위에서부터)
  - `sheetDetents(input: { screenHeight: number; topInset: number; bottomInset: number }): SheetDetents`
  - `snapDetent(input: { y: number; velocityY: number; detents: SheetDetents }): DetentName`

- [ ] **Step 1: 실패하는 테스트를 씁니다**
  - `sheetDetents({ screenHeight: 852, topInset: 54, bottomInset: 34 })`이 `{ full: 112, medium: 468, collapsed: 676 }`을 돌려줍니다. 시안 값입니다: full = topInset + 58, medium = floor(852 × 0.55), collapsed = screenHeight − 176.
  - 짧은 화면 `{ screenHeight: 667, topInset: 20, bottomInset: 0 }`에서는 `full < medium < collapsed`이고, `collapsed - medium >= 120`입니다(중간 단계가 접힘 단계에 붙지 않게).
  - `snapDetent`
    - 느린 놓기(`|velocityY| < 500`)는 가장 가까운 단계로 갑니다. y=300 → "medium"(468), y=200 → "full".
    - 빠른 아래쪽 놓기(`velocityY >= 500`)는 지금 위치보다 아래의 다음 단계로 갑니다. y=470 → "collapsed".
    - 빠른 위쪽 놓기(`velocityY <= -500`)는 위의 다음 단계로 갑니다. y=600 → "medium".
- [ ] **Step 2:** `cd apps/native && bun test lib/detail/sheet-detents.test.ts`를 돌려 FAIL을 확인합니다(모듈 없음).
- [ ] **Step 3: 구현합니다**
  - 상수 `FULL_GAP = 58`, `MEDIUM_RATIO = 0.55`, `COLLAPSED_HEIGHT = 176`, `MIN_MEDIUM_GAP = 120`, `FLING_VELOCITY = 500`을 둡니다.
  - medium은 `min(floor(screenHeight × 0.55), collapsed − 120)`으로 자릅니다.
- [ ] **Step 4:** 같은 명령으로 PASS를 확인합니다.
- [ ] **Step 5: 커밋합니다**
  `git add apps/native/lib/detail/sheet-detents*.ts && git commit -m "feat(native): detail sheet detent math"`

### Task 2: DetailSheet 컴포넌트

**Files:**
- Create: `apps/native/components/detail/detail-sheet.tsx`
- Modify: `apps/native/lib/i18n/messages-ko.ts` (`detailSheet.expand`, `detailSheet.collapse`)

**Interfaces:**
- Consumes: Task 1 `sheetDetents`, `snapDetent`, `DetentName`
- Produces:

  ```ts
  export interface DetailSheetProps {
    header: ReactNode;          // 손잡이 아래, 끌기를 받는 머리 영역(배지·이름·메타·갱신 시각)
    children: ReactNode;        // ScrollView 안 본문
    initial?: DetentName;       // 기본 "medium"
    onDetentChange?: (detent: DetentName, visibleHeight: number) => void; // 지도 mapPadding용
  }
  export function DetailSheet(props: DetailSheetProps): JSX.Element
  ```

- [ ] **Step 1: 구현합니다**
  - 화면 높이는 `useWindowDimensions`, 여백은 `useSafeAreaInsets`로 얻어 `sheetDetents`에 넘깁니다.
  - `translateY`는 reanimated `useSharedValue`로 둡니다. 끌기는 `Gesture.Pan()`을 **손잡이와 `header`를 감싼 `GestureDetector`에만** 붙입니다.
  - 놓으면 `snapDetent` 결과로 `withSpring`합니다. 시스템의 동작 줄이기 설정이 켜져 있으면(`useReducedMotion`) `withTiming(…, { duration: 0 })`으로 바로 옮깁니다.
  - 본문은 `ScrollView`이고, 아래 여백 `bottomInset + 16`을 둡니다.
  - 손잡이는 `Pressable`, `accessibilityRole="button"`입니다. 누르면 collapsed↔medium↔full을 순환하고, 라벨은 `detailSheet.expand`/`detailSheet.collapse`("시트 펼치기"/"시트 접기")입니다.
  - 겉모양: `bg-bg-surface rounded-t-2xl`, 손잡이는 `w-9 h-1 rounded-full bg-border-strong`입니다(Figma Grabber).
- [ ] **Step 2:** 타입 검사와 `bunx ultracite check apps/native/components/detail/detail-sheet.tsx`를 통과시킵니다.
- [ ] **Step 3: 커밋합니다** `feat(native): three-detent detail sheet`

### Task 3: DetailMapScreen 틀과 MapCallout

**Files:**
- Create: `apps/native/components/detail/detail-map-screen.tsx`, `apps/native/components/map/map-callout.tsx`
- Modify: `apps/native/components/map/vehicle-markers.tsx` (`MarkerVehicle.caption?: string`. 있으면 `NaverMapMarkerOverlay`의 `caption={{ text: caption }}`로 넘깁니다)
- Modify: `apps/native/lib/i18n/messages-ko.ts` (`detailMap.recenterStation` "역으로 돌아가기", `detailMap.recenterStop` "정류장으로 돌아가기", `detailMap.recenterRoute` "노선 전체 보기", `detailMap.myLocation` "내 위치", `detailMap.mapFailed.title` "지도를 불러오지 못했어요", `detailMap.mapFailed.body` "도착 정보는 아래에서 계속 볼 수 있어요")

**Interfaces:**
- Consumes: Task 2 `DetailSheet`, 기존 `IconButton variant="glass"`, `mapThemeProps`, `useHere`(`lib/map/use-here.ts`)
- Produces:

  ```ts
  export interface DetailMapScreenProps {
    camera: { latitude: number; longitude: number; zoom: number } | { region: MapRegion }; // 처음 위치와 돌아가기 목표
    recenterLabel: string;
    favorite: ReactNode;               // 오른쪽 위 반투명 버튼 자리
    overlays: ReactNode;               // NaverMapView 자식(선·마커)
    mapFailed?: { onRetry: () => void } | null;
    sheetHeader: ReactNode;
    sheetBody: ReactNode;
  }
  export function DetailMapScreen(props: DetailMapScreenProps): JSX.Element

  export function MapCallout(props: { kind: "subject"; label: string; latitude: number; longitude: number }): JSX.Element
  // vehicle-markers.tsx
  export interface MarkerVehicle { /* 기존 필드 */ caption?: string }
  ```

- [ ] **Step 1: `MapCallout`을 구현합니다.** `NaverMapMarkerOverlay` 안에 반전 칩과 꼬리를 그립니다.
  - 칩: `bg-text-primary`, 글자 `text-bg-canvas`, Label/S
  - `anchor={{ x: 0.5, y: 1 }}`로 둡니다. `collapsable={false}`를 주고, `key={label}`로 그림을 다시 만들게 합니다.
- [ ] **Step 2: `DetailMapScreen`을 구현합니다.**
  - 레이어 순서: 전면 `NaverMapView`(`mapPadding.bottom` = 시트 보이는 높이) → 위쪽 반투명 버튼 줄(뒤로가기 = `router.back()`, `favorite`) → 시트 위 오른쪽 내 위치 버튼(`useHere`) → 돌아가기 알약 → `DetailSheet`
  - `onCameraChanged`의 `reason === "Gesture"`이면 `userMoved`를 true로 둡니다. 이때만 돌아가기 알약을 시트 위 가운데에 보여 줍니다.
  - 알약을 누르면 `animateCameraTo`(또는 `animateRegionTo`)로 처음 위치에 돌아가고, `userMoved`를 false로 되돌립니다.
  - 뒤로가기의 `accessibilityLabel`은 기존 TopBar와 같은 키를 씁니다.
  - `mapFailed`가 있으면 지도 위에 Figma `201:10705`의 카드를 띄웁니다. 지도 아이콘, 제목, 본문, `AppButton` "다시 시도"로 구성합니다.
- [ ] **Step 3:** 타입 검사와 린트를 통과시킵니다.
- [ ] **Step 4: 커밋합니다** `feat(native): map-first detail screen shell`

### Task 4: 역 지도 모델

**Files:**
- Modify: `apps/native/lib/map/use-nearby-trains.ts`. `NearbyTrain`에 `trainNo: string`(= `vehicle.rawTrainNo`)을 더합니다.
- Create: `apps/native/lib/detail/station-map-model.ts`
- Test: `apps/native/lib/detail/station-map-model.test.ts`

**Interfaces:**
- Consumes: `NearbyTrain`(trainNo 포함), `StationDirectionRow`(`lib/detail/station-model.ts`: `rows: { key; status: EtaStatus; trainNo: string | null }[]`, `directionLabel`)
- Produces:
  - `stationMapTrains(trains: NearbyTrain[], line: string, directions: StationDirectionRow[]): { train: NearbyTrain; caption: string }[]`
  - `stationSummary(directions: StationDirectionRow[]): string`: 접힘 시트의 한 줄

- [ ] **Step 1: 실패하는 테스트를 씁니다**
  - 고른 노선(`line`)에서 도착 행의 trainNo와 정확히 같은 열차만 돌려줍니다. 다른 노선 열차, trainNo가 null인 행(시간표 차량), 행에 없는 열차는 빠집니다.
  - caption은 `"2241 · 2분 14초"` 형식입니다(`${trainNo} · ${row.status.text}`).
  - `stationSummary`는 방면마다 첫 행을 이어 붙입니다: `"성수 방면 (내선) 2분 14초 · 신도림 방면 (외선) 6분"`. 행이 없는 방면은 뺍니다. 전부 없으면 `t("stationDetail.noArrivals")`입니다.
- [ ] **Step 2:** `bun test lib/detail/station-map-model.test.ts`를 돌려 FAIL을 확인합니다.
- [ ] **Step 3:** 구현하고, `use-nearby-trains.ts`의 `advanceLine`에서 `trainNo`를 채웁니다.
- [ ] **Step 4:** PASS를 확인하고, `bun test lib/map`으로 기존 테스트도 PASS인지 봅니다.
- [ ] **Step 5: 커밋합니다** `feat(native): pick trains bound for a station`

### Task 5: 역 상세 화면 갈아 끼우기

**Files:**
- Modify: `apps/native/app/station/[key].tsx`
- Modify: `apps/native/lib/i18n/messages-ko.ts` (`stationDetail.updated` "{seconds}초 전 갱신", `stationDetail.ended` "오늘 운행이 끝났어요", `stationDetail.endedBody` "내일 첫차는 {first}예요")

**Interfaces:**
- Consumes: Task 3 `DetailMapScreen`, `MapCallout`; Task 4 `stationMapTrains`, `stationSummary`; `useNearbyTrains(stationCoord)`; `NearbyLines` / 노선 선(`components/map/route-lines.tsx`); `VehicleMarkers`

- [ ] **Step 1:** `StationMap`과 `TopBar`를 없애고 `DetailMapScreen`으로 조립합니다.
  - `camera`는 역 좌표, zoom 15입니다.
  - `overlays`는 다음 순서로 그립니다.
    - 고른 노선의 선: 노선색, 두께 6
    - 다른 노선의 선: `hexWithAlpha(color, 0.18)`
    - `MapCallout`: 역 이름
    - `VehicleMarkers`: `stationMapTrains` 결과. 각 마커의 `caption`은 Task 3에서 추가한 `MarkerVehicle.caption`을 씁니다.
- [ ] **Step 2:** `sheetHeader`는 노선 배지, 역 이름, 메타, 갱신 줄(`StatusTag` + `stationDetail.updated`)입니다. `sheetBody`는 기존 `OfflineNotice`, `Segmented`, 도착 카드(섹션 제목 없이), 첫차·막차입니다.
  - 접힘 단계에서는 `header`만 보이므로, 메타 자리에 `stationSummary`를 씁니다.
- [ ] **Step 3: 상태를 연결합니다.**
  - 노선 지도가 `"failed"`이면 `mapFailed.onRetry`가 `refetch`를 부릅니다.
  - 모든 방향의 상태가 `ended`이면 도착 카드 자리에 `stationDetail.ended`와 `stationDetail.endedBody`(방면별 `firstAt`을 "성수 방면 05:30" 꼴로 이은 값)를 보여 줍니다.
- [ ] **Step 4:** 타입 검사, 린트, `bun test lib/detail`을 통과시킵니다.
- [ ] **Step 5: 커밋합니다** `feat(native): map-first station detail`

### Task 6: 정류장 실시간 모델

**Files:**
- Create: `apps/native/lib/detail/stop-live.ts`
- Test: `apps/native/lib/detail/stop-live.test.ts`

**Interfaces:**
- Consumes: `StopRoutes`, `BusRouteViewResponse`(`detail-client.ts`), `StopRouteRow`(`stop-model.ts`), `WATCH_MAX`(`lib/map/watch-registry.ts`), `EtaStatus`
- Produces:
  - `stopWatchLines(routes: StopRoutes["routes"], favoriteLines: ReadonlySet<string>): string[]`: 즐겨찾기 먼저, 나머지는 목록 순서, 최대 `WATCH_MAX`
  - `stopArrival(view: BusRouteViewResponse, seq: number, now: number): { etaAt: number; stopsAway: number | null; vehicleId: string } | null`: 그 seq 행의 차량 중 `etaAt > now`인 가장 빠른 것
  - `stopLiveRows(rows: StopRouteRow[], routes: StopRoutes["routes"], views: ReadonlyMap<string, BusRouteViewResponse>, now: number): StopRouteRow[]`: 도착이 있는 노선만 status를 실시간(`etaState`가 "estimated"면 추정) ETA로 바꿉니다. 나머지는 그대로 둡니다.

- [ ] **Step 1: 실패하는 테스트를 씁니다**
  - 노선 8개, 즐겨찾기 1개(목록 7번째)이면, 결과 길이는 6이고 첫 원소가 그 즐겨찾기입니다.
  - 행에 지난 차량(`etaAt < now`)만 있으면 `stopArrival`은 null입니다.
  - `views`에 없는 노선 행은 입력과 같은 객체입니다(배차간격 유지, `toBe` 비교).
  - `etaState: "estimated"`인 view에서 온 status는 kind가 `"estimated"`입니다.
- [ ] **Step 2:** FAIL을 확인합니다.
- [ ] **Step 3:** 구현합니다. 실시간 status는 기존 `lib/transit/eta-status.ts`의 생성 함수(역 도착판이 쓰는 것)를 재사용합니다.
- [ ] **Step 4:** PASS를 확인합니다.
- [ ] **Step 5: 커밋합니다** `feat(native): live arrivals model for stop detail`

### Task 7: 버스 훅 꺼내기와 정류장 상세 화면

**Files:**
- Create: `apps/native/lib/detail/use-bus-snapshot.ts`, `apps/native/lib/detail/use-bus-markers.ts`, `apps/native/lib/detail/use-stop-live.ts`
- Modify: `apps/native/app/bus/[line].tsx` (꺼낸 훅을 import해서 씁니다. 동작은 같아야 합니다)
- Modify: `apps/native/app/stop/[stop].tsx`
- Modify: `apps/native/lib/i18n/messages-ko.ts` (`stopDetail.notice` → "실시간 도착은 노선 최대 6개까지 보여 드려요"로 교체)

**Interfaces:**
- Produces:
  - `useBusSnapshot(visible: boolean): BusSnapshot | null`: bus/[line]의 같은 이름 함수를 옮깁니다. queryKey는 `["bus-detail","snapshot"]`을 유지합니다.
  - `useBusMarkers(map: BusMap | null, vehicles: BusSnapshotVehicle[], color: string, caption?: (vehicleId: string) => string | undefined): MarkerVehicle[]`
  - `useStopLive(stop: StopRoutes | null, visible: boolean): { rows: StopRouteRow[]; markers: MarkerVehicle[] }`
    - `stopWatchLines`로 고른 노선을 `appWatchRegistry.claim("stop-detail", lines)`합니다. 안 보이면 release하고, unmount 때도 release합니다.
    - `useQueries`로 노선마다 `fetchBusRouteView`를 부릅니다(`refetchInterval` 30초, 보일 때만).
    - 같은 노선들의 참조 지도는 `loadRefMap({ line, mode: "bus" })`로 받습니다.
    - 마커는 `lineVehicles`로 거른 스냅샷을 `useBusMarkers`에 넘겨 만듭니다. caption은 그 노선의 다음 도착 차량에만 `"146 · 3분"`으로 붙입니다.

- [ ] **Step 1:** 버스 훅 두 개를 옮긴 뒤 `bus/[line].tsx`가 그 훅을 쓰게 합니다. `bun test`와 타입 검사로 회귀를 확인합니다.
- [ ] **Step 2:** `useStopLive`를 구현합니다.
- [ ] **Step 3:** `stop/[stop].tsx`를 `DetailMapScreen`으로 조립합니다.
  - `overlays`: 정류장 `MapCallout`, 꼬리 핀(흰 머리, 버스 파랑 테두리, `overflow-hidden`), `VehicleMarkers`(smooth)
  - 시트: 이름, `23-182 · {방면}` 메타, 갱신 줄, 노선 행
  - 노선 행: `ArrivalRow`의 leading `LineBadge`를 폭 52pt 고정 칸에 넣습니다(F8).
- [ ] **Step 4:** 타입 검사, 린트, `bun test`를 통과시킵니다.
- [ ] **Step 5: 커밋합니다** `feat(native): map-first stop detail with live buses`

### Task 8: 버스 노선 상세 화면 갈아 끼우기

**Files:**
- Modify: `apps/native/app/bus/[line].tsx`
- Modify: `apps/native/lib/i18n/messages-ko.ts` (`busDetail.notice` → "버스 위치는 실시간 위치 사이를 노선을 따라 이어서 보여 줘요")

**Interfaces:**
- Consumes: Task 3 `DetailMapScreen`; 기존 `RouteLines`, `VehicleMarkers`, `busRouteModel`; 라이브러리 `NaverMapArrowheadPathOverlay`

- [ ] **Step 1:** `RouteMap` 카드를 없애고 `DetailMapScreen`으로 조립합니다.
  - `camera`는 노선 전체 region입니다(`lib/map/camera-region.ts`). 돌아가기 문구는 `detailMap.recenterRoute`입니다.
  - 지도에는 고른 방향의 노선 선만 그리고, 반대 방향은 흐리게 그립니다.
  - 방향 표시: `NaverMapArrowheadPathOverlay` 3개를 노선 길이의 25%·50%·75% 지점에 짧은 구간(앞뒤 40m)으로 놓습니다. 지점은 `pointAlong`으로 구합니다. 화살표 색은 흰색입니다(`neutral-0` 토큰을 `useCSSVariable`로 읽습니다).
  - 차량을 고르면 지금처럼 caption과 선택 표시를 붙입니다.
  - 노선 참조 지도를 불러오지 못하면 `mapFailed.onRetry`가 그 query를 다시 부릅니다. 정류장 화면(Task 7)도 같은 방식입니다.
- [ ] **Step 2:** 시트 머리는 배지, 번호, 방면, 갱신 줄입니다. 본문은 안내 문구, `DirectionTabs`, "운행 경로" 정류장 목록입니다(지금 구성 유지).
- [ ] **Step 3:** 타입 검사, 린트, `bun test`를 통과시킵니다.
- [ ] **Step 4: 커밋합니다** `feat(native): map-first bus line detail`

### Task 9: 마무리 검증과 기기 확인

- [ ] **Step 1:** 루트에서 `bunx ultracite check`, `cd apps/native && bunx tsc --noEmit -p . && bun test`를 돌려 모두 통과하는지 봅니다.
- [ ] **Step 2: iOS 시뮬레이터**에서 확인합니다. Metro는 `EXPO_PUBLIC_SERVER_URL=https://betro.cmu02-studio.com`으로, `CI=1` 없이 띄웁니다. Maestro로 검색 → 각 화면에 들어갑니다.
  - 시트 세 단계와 손잡이 탭
  - 본문 스크롤과 끌기가 충돌하지 않는지
  - 지도를 움직인 뒤 돌아가기 알약이 나오고 동작하는지
  - 역 지도에 오는 열차 이름표가 나오는지
  - 정류장 실시간 버스와 도착 시각
  - 노선 화살표
  - 라이트·다크 두 모드
- [ ] **Step 3: S20(Android)**에서 같은 항목을 보고, 시스템 뒤로가기도 확인합니다.
- [ ] **Step 4:** 기기에서 확인한 내용을 PR 본문에 적고, `develop`으로 PR을 냅니다.
