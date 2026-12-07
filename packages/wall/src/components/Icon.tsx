export type IconName =
  | "light"
  | "window"
  | "door"
  | "gate"
  | "shutter"
  | "temperature"
  | "camera"
  | "bell"
  | "warning"
  | "check"
  | "edit";

const paths: Record<IconName, string> = {
  light:
    "M12 2a7 7 0 0 0-4 12.7V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.3A7 7 0 0 0 12 2zm-3 18h6v1a1 1 0 0 1-1 1h-4a1 1 0 0 1-1-1z",
  window: "M4 3h16v18H4zm2 2v6h5V5zm7 0v6h5V5zm-7 8v6h5v-6zm7 0v6h5v-6z",
  door: "M6 2h12v20H6zm2 2v16h8V4zm5 7h2v2h-2z",
  gate: "M3 6h18v2H3zm0 9h18v2H3zM4 4h2v16H4zm5 2h2v14H9zm4 0h2v14h-2zm5-2h2v16h-2z",
  shutter: "M3 3h18v2H3zm1 3h16v3H4zm0 4h16v3H4zm0 4h16v3H4zm7 4h2v3h-2z",
  temperature:
    "M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0zM12 20a2 2 0 0 1-1-3.7V11h2v5.3A2 2 0 0 1 12 20z",
  camera:
    "M3 6h12a2 2 0 0 1 2 2v1.5l4-2.5v10l-4-2.5V16a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z",
  bell: "M12 22a2.5 2.5 0 0 0 2.4-2h-4.8a2.5 2.5 0 0 0 2.4 2zm7-5v-6a7 7 0 0 0-5.5-6.8V3.5a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v6l-2 2v1h18v-1z",
  warning: "M12 2 1 21h22zm-1 7h2v6h-2zm0 8h2v2h-2z",
  check: "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z",
  edit: "M3 17.3V21h3.7L17.8 9.9l-3.7-3.7zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7z",
};

/** Decorative icon; the meaning is always also given as text. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[name]} fill="currentColor" />
    </svg>
  );
}
