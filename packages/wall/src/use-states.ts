import type { DeviceStates, Integration } from "@domusvox/core";
import { useEffect, useState } from "preact/hooks";

/** Live device states from an integration. */
export function useStates(integration: Integration): DeviceStates {
  const [states, setStates] = useState(() => integration.states());
  useEffect(() => {
    setStates(integration.states());
    return integration.subscribe(setStates);
  }, [integration]);
  return states;
}
