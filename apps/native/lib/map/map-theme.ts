import type { Preferences } from "@/lib/preferences/preferences";

/** 네이버 지도의 테마 값. `NaverMapView`에 그대로 펼쳐 넘긴다. */
export interface MapThemeProps {
	customStyleId?: string;
	isLiteModeEnabled: boolean;
	isNightModeEnabled: boolean;
	mapType: "Basic" | "Navi";
}

export type MapQuality = Preferences["mapQuality"];

/**
 * 지도 홈과 상세 화면 지도가 함께 쓰는 테마.
 * 다크 모드에 커스텀 스타일(네이버 Style Editor)이 있으면 기본 지도 위에 그 스타일을 쓴다.
 * 없으면 밝은 낮 지도가 보이지 않게 야간 모드와 내비 지도를 켠다(야간 모드는 내비 지도에서만 동작한다).
 * 지도 품질이 `standard`면 네이버 지도의 라이트 모드(화질을 낮추고 가볍게 그리는 지도)를 켠다.
 * 라이트 모드는 내비 지도와 야간 모드를 쓸 수 없어서, 내비 야간 지도일 때는 품질과 상관없이 끈다.
 */
export function mapThemeProps(
	isDark: boolean,
	darkStyleId: string | null = null,
	quality: MapQuality = "high3d"
): MapThemeProps {
	const isLiteModeEnabled = quality === "standard";
	if (!isDark) {
		return { isLiteModeEnabled, isNightModeEnabled: false, mapType: "Basic" };
	}
	if (darkStyleId) {
		return {
			customStyleId: darkStyleId,
			isLiteModeEnabled,
			isNightModeEnabled: false,
			mapType: "Basic",
		};
	}
	return {
		isLiteModeEnabled: false,
		isNightModeEnabled: true,
		mapType: "Navi",
	};
}
