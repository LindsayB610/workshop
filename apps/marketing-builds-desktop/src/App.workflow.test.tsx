/* @vitest-environment jsdom */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const readerLoaded = vi.hoisted(() => vi.fn());
vi.mock("@workshop/local-space/view", () => {
  readerLoaded();
  return { WorkshopToolView: ({openSlateSection}: {openSlateSection?: (section: string) => void}) =>
    <><p>Test edition</p>{openSlateSection && <button onClick={() => openSlateSection("Deliveries")}>Open section</button>}</> };
});

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => undefined),
}));

import { App } from "./App";
import { toolInstallStorageKey } from "./tool-registry/installState";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("Workshop host workflow", () => {
  it("installs an app, opens it, and opens host Preferences from the native event contract", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(screen.getByText("Choose apps from Add New Tools.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add New Tools" }));
    await user.click(screen.getAllByRole("button", { name: "Install" })[0]);
    expect(await screen.findByText(/is installed\. Local workspaces were not changed/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /Slate/ }));
    expect(await screen.findByRole("heading", { name: "Slate" })).toBeTruthy();

    expect(screen.queryByRole("button", { name: "Telemetry" })).toBeNull();

    window.dispatchEvent(new Event("workshop:open-preferences"));
    expect(await screen.findByRole("dialog", { name: "Preferences" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Close Preferences" }));
    expect(screen.queryByRole("dialog", { name: "Preferences" })).toBeNull();
  });

  it("loads Local Space only on open and leaves no folder controls on the shelf", async () => {
    const user = userEvent.setup();
    render(<App />);
    expect(screen.queryByRole("button", { name: /^Local Space/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Add New Tools" }));
    const card = screen.getByRole("heading", { name: "Local Space" }).closest("article")!;
    await user.click(within(card).getByRole("button", { name: "Install" }));
    expect(readerLoaded).not.toHaveBeenCalled();
    expect(screen.queryByText(/Demo root|Open workspace|Set private workspace|Use demo workspace/)).toBeNull();

    await user.click(screen.getByRole("button", { name: /^Local Space/ }));
    expect(await screen.findByText("Test edition")).toBeTruthy();
    expect(readerLoaded).toHaveBeenCalledOnce();
    expect(screen.queryByText("Open section")).toBeNull();
    expect(screen.queryByLabelText("Local Space functions")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Tools" }));
    expect(screen.queryByText("Test edition")).toBeNull();
    await user.click(screen.getByLabelText("Local Space tool actions"));
    await user.click(screen.getByText("Disable tool"));
    expect(screen.queryByRole("button", { name: /^Local Space/ })).toBeNull();
    expect(JSON.parse(window.localStorage.getItem(toolInstallStorageKey)!)).toEqual({
      schemaVersion: 5, enabledToolIds: [],
    });
  });

  it("switches from the reader to installed Slate without changing the shelf", async () => {
    const user = userEvent.setup();
    const saved = JSON.stringify({ schemaVersion: 5, enabledToolIds: ["slate", "local-space"] });
    vi.stubGlobal("__TAURI_EVENT_PLUGIN_INTERNALS__", { unregisterListener: vi.fn() });
    vi.stubGlobal("__TAURI_INTERNALS__", {
      transformCallback: () => 1,
      invoke: async (command: string) => {
        if (command === "read_configured_markdown_sources")
          return [{ id: "notes", label: "Notes", view: "markdown-tabs" }];
        if (command === "read_configured_markdown_source")
          return { contents: "# Overview\nWelcome\n# 📦 Deliveries\nParcel status", updatedAt: 1 };
        if (command === "start_configured_markdown_watch") return;
        if (command === "plugin:event|listen") return 1;
        if (command === "plugin:event|unlisten") return;
        throw new Error("Unexpected command");
      },
    });
    window.localStorage.setItem("workshop.toolWorkspaceState.v1", JSON.stringify({
      selections: [{ toolId: "slate", root: "/sample/slate" }],
    }));
    window.localStorage.setItem(toolInstallStorageKey, saved);
    render(<App />);
    await user.click(screen.getByRole("button", { name: /^Local Space/ }));
    await user.click(await screen.findByText("Open section"));
    expect((await screen.findByRole("tab", {name: /Deliveries/})).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("Parcel status")).toBeTruthy();
    expect(screen.queryByText("Test edition")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Telemetry" }));
    expect(await screen.findByText("Test edition")).toBeTruthy();
    expect(screen.queryByText("Parcel status")).toBeNull();
    await user.click(screen.getByRole("button", {name: "Tools"}));
    expect(screen.getByRole("button", { name: /^Local Space/ })).toBeTruthy();
    expect(window.localStorage.getItem(toolInstallStorageKey)).toEqual(saved);
    await user.click(screen.getByRole("button", {name: /^Slate/}));
    expect(await screen.findByRole("button", {name: "Open Notes"})).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Telemetry" }));
    expect(await screen.findByText("Test edition")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Open Notes" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Tools" }));
    await user.click(screen.getByLabelText("Local Space tool actions"));
    await user.click(within(screen.getByLabelText("Local Space tool actions").closest("details")!).getByText("Disable tool"));
    await user.click(screen.getByRole("button", { name: /^Slate/ }));
    expect(await screen.findByRole("button", { name: "Open Notes" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Telemetry" })).toBeNull();
  });

  it("recovers the affected version-four shelf without changing the fresh-install catalog behavior", async () => {
    window.localStorage.setItem(
      toolInstallStorageKey,
      JSON.stringify({ schemaVersion: 4, enabledToolIds: [] }),
    );
    render(<App />);

    expect(screen.getByRole("button", { name: /^Slate/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Pulse/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add New Tools" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("Add New Tools catalog")).toBeNull();
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();

    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(toolInstallStorageKey) ?? "{}")).toEqual({
        schemaVersion: 5,
        enabledToolIds: ["slate", "pulse"],
      });
    });
  });
});
