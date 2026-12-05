import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { usePendingPeople } from "@/features/members/pending-people";

/**
 * A team's or a board's people while a save is in flight: someone added shows
 * as pending until the list holds them, someone removed fades until they are
 * gone, and a failed save puts things back.
 */
describe("usePendingPeople", () => {
  it("shows an add until the person is in the list, and a removal until they are gone", () => {
    const { result, rerender } = renderHook(({ present }) => usePendingPeople(present), { initialProps: { present: ["a"] } });
    act(() => result.current.startAdd("b"));
    expect(result.current.adding).toEqual(["b"]);
    // The save lands: the real row takes over.
    rerender({ present: ["a", "b"] });
    expect(result.current.adding).toEqual([]);

    act(() => result.current.startRemove("a"));
    expect(result.current.isRemoving("a")).toBe(true);
    rerender({ present: ["b"] });
    expect(result.current.isRemoving("a")).toBe(false);
  });

  it("drops a pending row when the save fails", () => {
    const { result } = renderHook(() => usePendingPeople(["a"]));
    act(() => result.current.startAdd("b"));
    act(() => result.current.failed("b"));
    expect(result.current.adding).toEqual([]);
    act(() => result.current.startRemove("a"));
    act(() => result.current.failed("a"));
    expect(result.current.isRemoving("a")).toBe(false);
  });

  it("does not come back as pending when someone added earlier is taken off again", () => {
    const { result, rerender } = renderHook(({ present }) => usePendingPeople(present), { initialProps: { present: [] as string[] } });
    act(() => result.current.startAdd("b"));
    rerender({ present: ["b"] });
    act(() => result.current.startRemove("b"));
    rerender({ present: [] });
    expect(result.current.adding).toEqual([]);
  });
});
