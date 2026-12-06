import { NaverMapArrowheadPathOverlay } from "@mj-studio/react-native-naver-map";
import { memo, useMemo } from "react";

import { arrowSegments, toCoords } from "@/lib/map/route-shape";
import { ON_TRANSIT_WHITE } from "@/theme/tokens";

type Shape = readonly [number, number][];

const ARROW_WIDTH = 3;
const ARROW_HEAD_RATIO = 2;
/** 진한 노선 선(zIndex 1) 위에 얹는다. */
const ARROW_Z_INDEX = 2;

/**
 * 노선 구간 `[fromM, toM]`의 진행 방향 표시. 25%·50%·75% 지점마다 구간의 2%(최소 80m) 길이 선 끝에 흰 화살촉을 단다.
 * 흰색은 테마 모듈의 `ON_TRANSIT_WHITE`다(CSS 변수는 정의되지 않으면 조용히 비어 화살표가 사라진다).
 */
export const DirectionArrows = memo(function DirectionArrowsView({
	fromM,
	shape,
	toM,
}: {
	fromM: number;
	shape: Shape;
	toM: number;
}) {
	const pieces = useMemo(
		() => arrowSegments(shape, fromM, toM).map((piece) => toCoords(piece)),
		[shape, fromM, toM]
	);
	return (
		<>
			{pieces.map((coords, index) => (
				<NaverMapArrowheadPathOverlay
					color={ON_TRANSIT_WHITE}
					coords={coords}
					headSizeRatio={ARROW_HEAD_RATIO}
					// 조각은 비율 지점(25·50·75%) 순서로 나오고 바뀌지 않는다. 짧은 구간은 첫 좌표가 겹칠 수 있어 순번으로 가른다.
					// biome-ignore lint/suspicious/noArrayIndexKey: 위와 같다.
					key={index}
					outlineWidth={0}
					width={ARROW_WIDTH}
					zIndex={ARROW_Z_INDEX}
				/>
			))}
		</>
	);
});
