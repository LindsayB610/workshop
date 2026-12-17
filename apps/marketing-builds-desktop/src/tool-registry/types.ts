import type { LucideIcon } from "lucide-react";

export type ToolCapability =
  | "local-workspace"
  | "edition-feed-v1"
  | "file-import"
  | "connector-status"
  | "run-history"
  | "report-export"
  | "open_external_url"
  | "read_secure_service_metadata"
  | "request_configured_secure_service"
  | "managed-secure-service-v1";

export type ToolRoute = {
  id: string;
  label: string;
  path: string;
  sectionId?: string;
};

export type ToolLogoVariant = "redline" | "megaphone" | "pulse" | "slate" | "local-space";

export type ToolInstallMode = "bundled" | "external";

/** Whether Workshop renders its shared route bar or the plugin owns navigation. */
export type ToolNavigationMode = "host" | "plugin";

export type ToolRuntime = {
  kind: "bundled-core" | "bridge-cli" | "native-bridge" | "generic-secure-service";
  entryPoint: string;
};

export type ToolPrivateWorkspace = {
  kind: "client-index" | "runner-root" | "connection" | "plugin-config" | "optional-plugin-config";
  requiredFields: string[];
};

export type ToolManifest = {
  id: string;
  displayName: string;
  description: string;
  docsPath: string;
  defaultWorkspaceRoot: string;
  workspaceRequirement: string;
  uninstallSafetyCopy: string;
  routes: ToolRoute[];
  navigationMode: ToolNavigationMode;
  requiredLocalCapabilities: ToolCapability[];
  dataRoots: string[];
  importActions: string[];
  exportActions: string[];
  status: "ready" | "planned";
  runtime: ToolRuntime;
  privateWorkspace: ToolPrivateWorkspace;
};

export type ToolDefinition = ToolManifest & {
  icon: LucideIcon;
  logoVariant: ToolLogoVariant;
  installMode: ToolInstallMode;
  defaultInstalled: boolean;
};

export type RecentWorkspace = {
  id: string;
  label: string;
  clientId: string;
  toolId: string;
  path: string;
  lastOpened: string;
};
