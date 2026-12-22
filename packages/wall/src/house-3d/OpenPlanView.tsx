import {
  localize,
  sunPosition,
  type DeviceStates,
  type GeoPoint,
  type House,
} from "@domusvox/core";
import type { PlanTurn } from "@domusvox/openplan3d";
import { useEffect, useRef } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { fromEditor, toEditor } from "../plan-editor/editor-names.ts";
import { viewLoad } from "../plan-editor/OpenPlan3D.tsx";
import { DAYLIGHT, roomAtTap, viewOverlay, viewStates } from "./openplan-view.ts";

/** openPlan3D's view mode, served by the container next to DomusVox. */
const VIEW_PATH = "/plan/editor?embed=1&view=1";
/** The sun moves slowly; its place is sent again every five minutes. */
const SUN_EVERY_MS = 5 * 60 * 1000;

interface TapMessage {
  type: "openplan3d";
  version: number;
  kind: "tapped";
  element: "room" | "door" | "window" | "furniture";
  id: string;
  level: number;
  at: { x: number; y: number };
}

function tapOf(data: unknown): TapMessage | undefined {
  const m = data as Partial<TapMessage> | null;
  if (m?.type !== "openplan3d" || m.version !== 1 || m.kind !== "tapped") return undefined;
  if (typeof m.level !== "number" || typeof m.at?.x !== "number" || typeof m.at.y !== "number")
    return undefined;
  return m as TapMessage;
}

/**
 * The house in 3D as the editor draws it (#298): openPlan3D's view mode
 * without tools. DomusVox hands over the plan once and then tells only what
 * is live: open windows and doors, lights that are on, the sun. A tap on a
 * room comes back as that room of the house, for its controls.
 */
export function OpenPlanView({
  house,
  level,
  states,
  place,
  air,
  sunShown,
  sunny,
  language,
  t,
  onRoom,
}: {
  house: House;
  /** The floor shown, by its level; null for all floors stacked. */
  level: number | null;
  states: DeviceStates;
  place: GeoPoint;
  /** The air layer: rooms with fresh air, arrows where it comes in, temperature and humidity. */
  air: boolean;
  /** The sun layer: the real sun of this hour, night included; otherwise always day. */
  sunShown: boolean;
  /** Rooms the sun shines into, coloured while the sun layer is on. */
  sunny: readonly string[];
  language: Language;
  t: Translate;
  onRoom: (roomId: string) => void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const view = useRef<Window | undefined>(undefined);
  const turn = useRef<PlanTurn | undefined>(undefined);
  const latest = useRef({ house, level, states, place, air, sunShown, sunny, onRoom });
  latest.current = { house, level, states, place, air, sunShown, sunny, onRoom };

  /** The floor chosen in the views tree, or all floors stacked; the view frames the house anew. */
  const sendFloor = () => {
    view.current?.postMessage(
      toEditor({
        type: "openplan3d",
        version: 1,
        kind: "view",
        floor: latest.current.level ?? "all",
      }),
      window.location.origin,
    );
  };

  const send = () => {
    const { house: h, states: s, place: p, air: a, sunShown: real, sunny: lit } = latest.current;
    const sun = real ? sunPosition(p, new Date()) : DAYLIGHT;
    view.current?.postMessage(
      toEditor(
        viewStates(h, s, turn.current, sun, (device, signal) =>
          t(signal === "talking" ? "doorbell.markerTalking" : "doorbell.markerRinging", {
            name: localize(device.name, language),
          }),
        ),
      ),
      window.location.origin,
    );
    // What DomusVox computed about the rooms, drawn over the house (#298).
    view.current?.postMessage(
      toEditor(viewOverlay(h, s, turn.current, { air: a, sunny: lit, language })),
      window.location.origin,
    );
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.origin !== window.location.origin || event.source !== target) return;
      const data = fromEditor(event.data) as {
        type?: unknown;
        version?: unknown;
        kind?: unknown;
      } | null;
      if (data?.type !== "openplan3d" || data.version !== 1) return;
      if (data.kind === "ready") {
        const { load, turn: laid } = viewLoad(latest.current.house, language, latest.current.level);
        turn.current = laid;
        target.postMessage(toEditor(load), window.location.origin);
        view.current = target;
        sendFloor();
        send();
        return;
      }
      const tap = tapOf(data);
      if (!tap) return;
      const room = roomAtTap(latest.current.house, tap, turn.current);
      if (room) latest.current.onRoom(room);
    };
    window.addEventListener("message", onMessage);
    const sun = window.setInterval(send, SUN_EVERY_MS);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearInterval(sun);
    };
  }, [language]);

  // Another floor goes over as a message: the view keeps its plan and only shows that floor.
  useEffect(sendFloor, [level]);

  // Every change of a light or window goes over at once.
  useEffect(send, [states, house, air, sunShown, sunny.join(",")]);

  return (
    <iframe
      ref={frame}
      class="house3d__openplan"
      src={VIEW_PATH}
      title={t("house3d.viewLabel", { house: localize(house.building.name, language) })}
    />
  );
}
