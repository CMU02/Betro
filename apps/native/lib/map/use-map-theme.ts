import { useCallback, useState } from "react";

import { useAppTheme } from "@/contexts/app-theme-context";
import { ENV } from "@/src/env";

import { type MapThemeProps, mapThemeProps } from "./map-theme";

/**
 * 지금 테마에 맞는 지도 테마. 커스텀 스타일을 불러오지 못하면 이 지도에서는 내비 야간 지도로 돌아간다.
 * 스타일 ID는 `EXPO_PUBLIC_NAVER_MAP_DARK_STYLE_ID`다(비우면 처음부터 내비 야간 지도).
 */
export function useMapTheme(): MapThemeProps & {
	onCustomStyleLoadFailed: () => void;
} {
	const { isDark } = useAppTheme();
	const [styleFailed, setStyleFailed] = useState(false);
	const onCustomStyleLoadFailed = useCallback(() => setStyleFailed(true), []);
	const darkStyleId = styleFailed
		? null
		: (ENV.EXPO_PUBLIC_NAVER_MAP_DARK_STYLE_ID ?? null);
	return { ...mapThemeProps(isDark, darkStyleId), onCustomStyleLoadFailed };
}
