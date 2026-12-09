/**
 * What this DomusVox is (Workbench → Versions and packages): the release and
 * its channel, when it was built and which openPlan3D it carries. The release
 * build fills these in; a build of one's own only knows version.txt.
 */
export interface BuildInfo {
  /** The full version, such as 0.5.0-next.412 for a nightly build. */
  readonly version: string;
  /** next, beta or latest; empty for a build of one's own. */
  readonly channel: string;
  /** When the image was built (ISO 8601), or empty. */
  readonly built: string;
  /** The openPlan3D commit inside the image, or empty. */
  readonly openPlan3D: string;
  /** The online demo on the web, which nobody updates. */
  readonly onlineDemo: boolean;
}

function release(given: string | undefined): string {
  if (given) return given;
  return (import.meta.env.DOMUSVOX_VERSION as string | undefined) ?? "0.0.0";
}

export const BUILD: BuildInfo = {
  // An empty release (a pull request or one's own build) falls back to version.txt.
  version: release(import.meta.env.DOMUSVOX_RELEASE as string | undefined),
  channel: (import.meta.env.DOMUSVOX_CHANNEL as string | undefined) ?? "",
  built: (import.meta.env.DOMUSVOX_BUILT as string | undefined) ?? "",
  openPlan3D: (import.meta.env.DOMUSVOX_OPENPLAN3D as string | undefined) ?? "",
  onlineDemo: (import.meta.env.DOMUSVOX_ONLINE_DEMO as boolean | undefined) === true,
};

/** The release channels (publish.yml). */
export type Channel = "next" | "beta" | "latest";

/** The channel of this build, if it is a known one. */
export function channelOf(info: Pick<BuildInfo, "channel">): Channel | undefined {
  return info.channel === "next" || info.channel === "beta" || info.channel === "latest"
    ? info.channel
    : undefined;
}

/** The build time in the reader's language, or "" when unknown or unreadable. */
export function builtAt(info: Pick<BuildInfo, "built">, language: string): string {
  if (!info.built) return "";
  const at = new Date(info.built);
  if (Number.isNaN(at.getTime())) return "";
  return at.toLocaleString(language, { dateStyle: "long", timeStyle: "short" });
}

/** The commit in short, as GitHub shows it. */
export const shortCommit = (commit: string): string => commit.slice(0, 7);
