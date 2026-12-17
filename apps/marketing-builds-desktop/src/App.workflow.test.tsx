/* @vitest-environment jsdom */
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

const readerLoaded = vi.hoisted(() => vi.fn());
vi.mock("@workshop/local-space/view", () => {
  readerLoaded();
  return { WorkshopToolView: () => <p>Test edition</p> };
});

vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn(async () => () => undefined),
}));

import { App } from "./App";
import { toolInstallStorageKey } from "./tool-registry/installState";

afterEach(() => {
  cleanup();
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
