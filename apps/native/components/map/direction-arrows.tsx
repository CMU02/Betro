import { NaverMapArrowheadPathOverlay } from "@mj-studio/react-native-naver-map";
import { memo, useMemo } from "react";
import { useCSSVariable } from "uniwind";

import { arrowSegments, toCoords } from "@/lib/map/route-shape";

type Shape = readonly [number, number][];

const ARROW_WIDTH = 3;
const ARROW_HEAD_RATIO = 2;
/** 진한 노선 선(zIndex 1) 위에 얹는다. */
const ARROW_Z_INDEX = 2;

/**
 * 노선 구간 `[fromM, toM]`의 진행 방향 표시. 25%·50%·75% 지점마다 앞뒤 40m 구간 끝에 흰 화살촉을 단다.
 * 흰색은 Tailwind 기본 `--color-white`(정류장 핀의 `bg-white`와 같은 값)이다.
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
	const white = useCSSVariable("--color-white");
	const pieces = useMemo(
		() => arrowSegments(shape, fromM, toM).map((piece) => toCoords(piece)),
		[shape, fromM, toM]
	);
	if (typeof white !== "string") {
		return null;
	}
	return (
		<>
			{pieces.map((coords) => (
				<NaverMapArrowheadPathOverlay
					color={white}
					coords={coords}
					headSizeRatio={ARROW_HEAD_RATIO}
					key={`${coords[0]?.latitude}:${coords[0]?.longitude}`}
					outlineWidth={0}
					width={ARROW_WIDTH}
					zIndex={ARROW_Z_INDEX}
				/>
			))}
		</>
	);
});
