import { localize, type House } from "@domusvox/core";
import { placeDevice } from "@domusvox/homey";
import type { CoreLink, HubDevice, HubStatus } from "@domusvox/hub";
import { useEffect, useState } from "preact/hooks";
import type { Language, Translate } from "../i18n/index.ts";
import { loadLater, newDevices, saveLater } from "../new-devices.ts";

/** At most this many are asked about one by one; the rest go to the Workbench. */
const ASK_AT_ONCE = 3;

/** The latest status of the DomusVox server, while this page shows it. */
export function useHubStatus(link: CoreLink | undefined): HubStatus | undefined {
  const [status, setStatus] = useState<HubStatus | undefined>(() => link?.status());
  useEffect(() => {
    if (!link) return undefined;
    setStatus(link.status());
    return link.onStatus(setStatus);
  }, [link]);
  return status;
}

/**
 * "New device: where is it?" (#13): a calm notice under the status when the
 * smart home knows devices that have no room yet. One tap puts a device into
 * its suggested room; "Later" keeps quiet about these devices; the Workbench
 * lists every device without a room, so none is dropped silently.
 */
export function NewDevices({
  house,
  status,
  language,
  t,
  onHouse,
}: {
  readonly house: House;
  readonly status: HubStatus | undefined;
  readonly language: Language;
  readonly t: Translate;
  readonly onHouse: (next: House) => void;
}) {
  const [later, setLater] = useState(loadLater);
  if (!status) return null;
  const found = newDevices(house, status.devices, later);
  if (found.length === 0) return null;
  const source = (d: HubDevice) => status.sources.find((s) => s.id === d.source)?.name ?? d.source;
  const roomName = (id: string) => {
    const room = house.apartment.rooms.find((r) => r.id === id);
    return room ? localize(room.name, language) : id;
  };
  const asked = found.slice(0, ASK_AT_ONCE);
  const more = found.length - asked.length;
  return (
    <section class="new-devices" aria-labelledby="new-devices-title">
      <h2 id="new-devices-title">{t("newDevices.title", { count: found.length })}</h2>
      <ul>
        {asked.map(({ device, roomId }) => (
          <li key={device.id}>
            <span>{t("newDevices.device", { name: device.name, source: source(device) })}</span>
            {roomId && (
              <button
                type="button"
                onClick={() => {
                  onHouse(placeDevice(house, device, { roomId }));
                }}
              >
                {t("newDevices.putIn", { room: roomName(roomId) })}
              </button>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && <p>{t("newDevices.more", { count: more })}</p>}
      <p class="new-devices__actions">
        <a href="./smart-home.html">{t("newDevices.choose")}</a>
        <button
          type="button"
          onClick={() => {
            const next = new Set([...later, ...found.map((f) => f.device.id)]);
            saveLater(next);
            setLater(next);
          }}
        >
          {t("newDevices.later")}
        </button>
      </p>
    </section>
  );
}
