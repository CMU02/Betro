import { expect, it } from "bun:test";

import type { BusSnapshot } from "@/lib/map/map-client";
import { type BusSnapshotEntry, settleBusSnapshot } from "./bus-snapshot-poll";

const FIRST = { vehicles: [] } as unknown as BusSnapshot;
const SECOND = { vehicles: [] } as unknown as BusSnapshot;
const HELD: BusSnapshotEntry = { etag: "a", snapshot: FIRST };

it("takes a fresh snapshot together with its etag", () => {
	const next = settleBusSnapshot(HELD, {
		ok: true,
		value: { etag: "b", snapshot: SECOND },
	});
	expect(next).toEqual({ etag: "b", snapshot: SECOND });
});

it("keeps the held entry on not-modified", () => {
	expect(settleBusSnapshot(HELD, { ok: true, value: "not-modified" })).toBe(
		HELD
	);
});

it("keeps the held entry when the poll fails", () => {
	expect(settleBusSnapshot(HELD, { ok: false, reason: "offline" })).toBe(HELD);
});

it("stays empty when nothing was ever received", () => {
	expect(
		settleBusSnapshot(undefined, { ok: false, reason: "offline" })
	).toEqual({ etag: null, snapshot: null });
});
