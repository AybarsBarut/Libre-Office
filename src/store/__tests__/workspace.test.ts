import { describe, expect, it } from "vitest";
import { useWorkspaceStore } from "../workspace";

describe("Workspace store", () => {
  it("toggles theme, sets language with RTL dir, and clamps zoom", () => {
    const store = useWorkspaceStore.getState();
    expect(store.theme).toBe("light");
    store.toggleTheme();
    expect(useWorkspaceStore.getState().theme).toBe("dark");
    store.toggleTheme();
    expect(useWorkspaceStore.getState().theme).toBe("light");

    store.setLanguage("ar");
    expect(document.documentElement.dir).toBe("rtl");
    store.setLanguage("tr");
    expect(document.documentElement.dir).toBe("ltr");

    store.setZoom(300);
    expect(useWorkspaceStore.getState().zoom).toBe(200);
    store.setZoom(10);
    expect(useWorkspaceStore.getState().zoom).toBe(50);
  });
});
