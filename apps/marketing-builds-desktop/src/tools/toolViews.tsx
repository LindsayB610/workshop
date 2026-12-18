import { lazy, Suspense, type ComponentType } from "react";
import { getToolById } from "../tool-registry/tools";
import { MegaphoneTool } from "./megaphone/MegaphoneTool";
import { ToolPlaceholder } from "./ToolPlaceholder";
import type { ToolViewProps } from "./types";
import type { WorkspaceRootBrowseResult } from "./workspaceRootBrowse";
import type { BrowseMarkdownFile } from "./markdownFileBrowse";

export type ExternalWorkshopToolViewProps = Pick<ToolViewProps, "initialSection" | "openSlateSection"> & {
  activeRouteId?: string;
  workspaceRoot?: string;
  requestWorkspaceRoot: (root?: string) => { ok: true } | { ok: false; message: string } | void;
  clearWorkspaceRoot?: () => void;
  browseWorkspaceRoot?: () => WorkspaceRootBrowseResult | void | Promise<WorkspaceRootBrowseResult | void>;
  browseMarkdownFile?: BrowseMarkdownFile;
};

export function lazyExternalToolView(
  load: () => Promise<{ WorkshopToolView: ComponentType<ExternalWorkshopToolViewProps> }>,
): ComponentType<ToolViewProps> {
  const ExternalToolView = lazy(async () => ({ default: (await load()).WorkshopToolView }));

  return function LazyExternalToolViewAdapter(props) {
    const clearWorkspaceRoot = props.onClearWorkspaceRequest;
    return (
      <Suspense fallback={<section aria-label={`${props.tool.displayName} is loading`}>Loading {props.tool.displayName}…</section>}>
        <ExternalToolView
          activeRouteId={props.activeRouteId}
          initialSection={props.initialSection}
          openSlateSection={props.openSlateSection}
          workspaceRoot={props.workspaceRoot}
          requestWorkspaceRoot={(root) => props.onSetWorkspaceRequest?.(props.tool.id, root)}
          clearWorkspaceRoot={clearWorkspaceRoot ? () => clearWorkspaceRoot(props.tool.id) : undefined}
          browseWorkspaceRoot={props.browseWorkspaceRoot}
          browseMarkdownFile={props.browseMarkdownFile}
        />
      </Suspense>
    );
  };
}

const LazyRedlineView = lazy(async () => ({ default: (await import("./redline/RedlineTool")).RedlineTool }));

const toolViewById: Record<string, ComponentType<ToolViewProps>> = {
  "local-space": lazyExternalToolView(() => import("@workshop/local-space/view")),
  megaphone: MegaphoneTool,
  pulse: lazyExternalToolView(() => import("@marketing-builds/pulse/workshop-plugin")),
  redline: function LazyRedlineTool(props) {
    return (
      <Suspense fallback={<section aria-label="Redline is loading">Loading Redline…</section>}>
        <LazyRedlineView {...props} />
      </Suspense>
    );
  },
  slate: lazyExternalToolView(() => import("slate-core")),
};

export function ToolView({
  activeRouteId,
  initialSection,
  openSlateSection,
  browseWorkspaceRoot,
  browseMarkdownFile,
  onClearWorkspaceRequest,
  onSetWorkspaceRequest,
  tool,
  workspaceRoot,
}: ToolViewProps) {
  const View = toolViewById[tool.id] ?? ToolPlaceholder;
  return (
    <View
      activeRouteId={activeRouteId}
      initialSection={initialSection}
      openSlateSection={openSlateSection}
      browseWorkspaceRoot={browseWorkspaceRoot}
      browseMarkdownFile={browseMarkdownFile}
      onClearWorkspaceRequest={onClearWorkspaceRequest}
      onSetWorkspaceRequest={onSetWorkspaceRequest}
      tool={tool}
      workspaceRoot={workspaceRoot}
    />
  );
}

export function getToolViewById(toolId: string): ComponentType<ToolViewProps> | undefined {
  if (!getToolById(toolId)) {
    return undefined;
  }

  return toolViewById[toolId] ?? ToolPlaceholder;
}
