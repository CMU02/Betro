import { NaverMapMarkerOverlay } from "@mj-studio/react-native-naver-map";
import { useWindowDimensions, View } from "react-native";

import { AppText } from "@/components/ui/app-text";
import { useAppTheme } from "@/contexts/app-theme-context";

const CALLOUT_ANCHOR = { x: 0.5, y: 1 } as const;
/** labelS 글자 한 칸의 대략 너비. 한글 기준으로 넉넉히 잡고, 남는 폭은 가운데 정렬로 비운다. */
const CHAR_WIDTH = 13;
/** 칩 좌우 패딩 10씩. */
const CHIP_PADDING_X = 20;
/** 칩이 화면 가장자리에 붙지 않도록 양쪽에서 비우는 폭의 합. */
const SCREEN_MARGIN_TOTAL = 32;
/** 칩 높이(줄 18 + 상하 패딩 4씩)와 꼬리가 칩 밖으로 나오는 만큼. */
const CHIP_HEIGHT = 26;
const TAIL_SIZE = 8;
const TAIL_OVERHANG = 6;
const SHADOW_STYLE = {
	elevation: 3,
	shadowColor: "black",
	shadowOffset: { height: 1, width: 0 },
	shadowOpacity: 0.2,
	shadowRadius: 3,
} as const;
const TAIL_STYLE = {
	height: TAIL_SIZE,
	marginTop: -TAIL_SIZE / 2,
	transform: [{ rotate: "45deg" }],
	width: TAIL_SIZE,
} as const;

export interface MapCalloutProps {
	kind: "subject";
	label: string;
	latitude: number;
	/** 이름표를 좌표에서 이만큼 위로 띄운다(같은 자리에 핀이 있을 때). */
	lift?: number;
	longitude: number;
}

/**
 * 지도 위 주체(역·정류장) 이름표. 글자색과 배경색을 뒤집은 둥근 칩과 아래 꼬리다.
 * iOS는 이 뷰를 한 번만 찍으므로 글자나 테마가 바뀌면 `key`로 그림을 다시 만든다(vehicle-markers.tsx 참고).
 * 틀의 크기가 고정이라 글자 크기 설정을 따르지 않는다(커지면 칩과 꼬리가 잘린다).
 * 칩에는 테두리가 없어 `overflow-hidden`이 필요 없고, 그림자가 잘리지 않게 두지 않는다.
 */
export function MapCallout({
	label,
	lift = 0,
	latitude,
	longitude,
}: MapCalloutProps) {
	const { isDark } = useAppTheme();
	const { width: screenWidth } = useWindowDimensions();
	const width = Math.min(
		Math.ceil(label.length * CHAR_WIDTH) + CHIP_PADDING_X,
		screenWidth - SCREEN_MARGIN_TOTAL
	);
	const height = CHIP_HEIGHT + TAIL_OVERHANG + lift;
	return (
		<NaverMapMarkerOverlay
			anchor={CALLOUT_ANCHOR}
			height={height}
			latitude={latitude}
			longitude={longitude}
			width={width}
		>
			<View
				className="items-center"
				collapsable={false}
				key={`${label}/${isDark ? "dark" : "light"}`}
				style={{ height, width }}
			>
				<View
					className="max-w-full rounded-full bg-text-primary px-2.5 py-1"
					style={SHADOW_STYLE}
				>
					<AppText
						allowFontScaling={false}
						className="text-bg-canvas"
						numberOfLines={1}
						variant="labelS"
					>
						{label}
					</AppText>
				</View>
				<View className="bg-text-primary" style={TAIL_STYLE} />
			</View>
		</NaverMapMarkerOverlay>
	);
}
