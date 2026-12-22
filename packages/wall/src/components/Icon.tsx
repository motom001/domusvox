export type IconName =
  | "light"
  | "window"
  | "door"
  | "gate"
  | "shutter"
  | "temperature"
  | "camera"
  | "bell"
  | "fan"
  | "humidity"
  | "thermostat"
  | "soil"
  | "valve"
  | "lock"
  | "alarm"
  | "plug"
  | "motion"
  | "speaker"
  | "energy"
  | "device"
  | "warning"
  | "check"
  | "info"
  | "edit"
  | "switch"
  | "appliance"
  | "fusebox"
  | "power";

const paths: Record<IconName, string> = {
  // A neutral box with a small light: a device of a kind DomusVox does not know yet (#194).
  device:
    "M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zm0 2a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zm6 5a2 2 0 1 1 0 4 2 2 0 0 1 0-4z",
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
  fan: "M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0-8c3 0 4 3 2.5 6.6L12 10 9.6 8.6C8 5 9 2 12 2zm9.3 13.5c-1.5 2.6-4.6 3.2-7.3.8L12 14l2.4-1.4c3.9-.4 6.4 1.6 6.9 2.9zM3 15.5c-1.5-2.6.3-5.6 4.3-6.5L9.6 11v2.8C7.2 16.9 4.5 17 3 15.5z",
  humidity:
    "M12 2s-7 7.6-7 12.5a7 7 0 0 0 14 0C19 9.6 12 2 12 2zm-3 13h2a1 1 0 0 0 1 1v2a3 3 0 0 1-3-3z",
  thermostat:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14zm-1 2v5.3a2.5 2.5 0 1 0 2 0V7z",
  // A sprout above the ground line (#491).
  soil: "M11 21v-6.1C7.7 14.4 5 11.6 5 8V7h1c2.4 0 4.5 1.3 5.6 3.2C12.4 7.8 14.6 6 17.5 6H19v1c0 3.7-2.9 6.8-6 7.4V21zM2 21h20v1H2z",
  // A round alarm on the ceiling with sound waves below (#244).
  alarm:
    "M3 4h18v2a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3zm4 8 1.4 1.4a5 5 0 0 0 0 7L7 21.8a7 7 0 0 1 0-9.8zm10 0a7 7 0 0 1 0 9.8l-1.4-1.4a5 5 0 0 0 0-7zm-5 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z",
  // A person walking (#194).
  motion:
    "M13.5 5.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9.8 8.9 7 23h2.1l1.8-8 2.1 2v6h2v-7.5l-2.1-2 .6-3A7.3 7.3 0 0 0 19 13v-2c-1.9 0-3.5-1-4.3-2.4l-1-1.6c-.4-.6-1-1-1.7-1-.3 0-.5.1-.8.1L6 8.3V13h2V9.6z",
  // A plug with two pins and its cable (#230).
  plug: "M8 2h2v5h4V2h2v5h2v5a6 6 0 0 1-5 5.9V22h-2v-4.1A6 6 0 0 1 6 12V7h2z",
  // A padlock (#236).
  lock: "M12 2a5 5 0 0 0-5 5v3H5v12h14V10h-2V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 0 1 6 0v3zm2 4h2v4h-2z",
  // A tap with a drop (#491).
  valve:
    "M4 7h9V5H9V3h10v2h-4v2h3a3 3 0 0 1 3 3v3h-3v-3H4zm14 9s-2 2.3-2 3.6a2 2 0 0 0 4 0c0-1.3-2-3.6-2-3.6z",
  // A speaker with sound waves (#240).
  speaker:
    "M3 9h4l5-4v14l-5-4H3zm11.5-1.5a6 6 0 0 1 0 9l-1.4-1.4a4 4 0 0 0 0-6.2zm2.8-2.8a10 10 0 0 1 0 14.6l-1.4-1.4a8 8 0 0 0 0-11.8z",
  // A lightning bolt: a power meter (#658).
  energy: "M13 2 4 14h6l-1 8 9-12h-6z",
  warning: "M12 2 1 21h22zm-1 7h2v6h-2zm0 8h2v2h-2z",
  // An i in a circle: something to know, nothing to do (#845).
  info: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 1 1 0 16 8 8 0 0 1 0-16zm-1 3h2v2h-2zm0 4h2v6h-2z",
  check: "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z",
  switch:
    "M7 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm0 2v14h10V5zm3 2h4v6h-4z",
  appliance:
    "M5 2h14a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zm1 2v3h12V4zm0 5v11h12V9zm2-4h2v1H8zm4 5.5a4 4 0 1 1 0 8 4 4 0 0 1 0-8zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  fusebox: "M3 3h18v18H3zm2 2v14h14V5zm2 2h2v4H7zm4 0h2v4h-2zm4 0h2v4h-2zM7 14h10v2H7z",
  power: "M11 2h2v10h-2zm-4.3 3.3 1.4 1.4A6 6 0 1 0 15.9 6.7l1.4-1.4A8 8 0 1 1 6.7 5.3z",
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
