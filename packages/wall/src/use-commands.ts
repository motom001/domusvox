import {
  localize,
  PendingCommands,
  type Command,
  type Device,
  type DeviceStates,
  type House,
  type Integration,
} from "@domusvox/core";
import { createContext } from "preact";
import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { Language, Translate } from "./i18n/index.ts";

/** The devices whose command waits for its answer; DeviceControl shows them as "switching". */
export const PendingContext = createContext<ReadonlyMap<string, Command>>(new Map());

/**
 * Sends commands the way D53 describes: accepted at once, "switching" until
 * the state answers, and a message if the system refused or stayed silent.
 */
export function useCommands(
  integration: Integration,
  house: House,
  states: DeviceStates,
  t: Translate,
  language: Language,
): {
  readonly pending: ReadonlyMap<string, Command>;
  readonly error: string | null;
  readonly onCommand: (device: Device, command: Command) => void;
} {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<ReadonlyMap<string, Command>>(new Map());

  // The newest words and names for messages that come later.
  const say = useCallback(
    (deviceId: string, kind: "noAnswer" | "refused") => {
      const device = house.household.devices.find((d) => d.id === deviceId);
      const name = device ? localize(device.name, language) : deviceId;
      const source = integration.sourceName?.(deviceId);
      if (kind === "refused") {
        setError(
          source
            ? t("device.refused", { source, device: name })
            : t("device.switchFailed", { device: name }),
        );
      } else {
        setError(
          source
            ? t("device.noAnswer", { source, device: name })
            : t("device.noAnswerDevice", { device: name }),
        );
      }
    },
    [house, integration, t, language],
  );

  // The tracker lives as long as the integration; its late messages use the newest words.
  const sayLater = useRef(say);
  sayLater.current = say;
  const tracker = useMemo(
    () =>
      new PendingCommands({
        onNoAnswer: (command) => {
          sayLater.current(command.deviceId, "noAnswer");
        },
      }),
    // One tracker per integration.
    [integration],
  );
  useEffect(() => {
    const unsubscribe = tracker.subscribe(setPending);
    return () => {
      unsubscribe();
      tracker.clear();
    };
  }, [tracker]);
  useEffect(() => {
    tracker.settle(states);
  }, [tracker, states]);
  useEffect(
    () =>
      integration.onCommandFailed?.((failed) => {
        const waiting = tracker.pending().get(failed.deviceId);
        if (waiting) tracker.cancel(waiting);
        say(failed.deviceId, "refused");
      }),
    [integration, tracker, say],
  );

  const onCommand = useCallback(
    (device: Device, command: Command) => {
      setError(null);
      tracker.start(command);
      integration.execute(command).catch(() => {
        tracker.cancel(command);
        say(device.id, "refused");
      });
    },
    [integration, tracker, say],
  );

  return { pending, error, onCommand };
}
