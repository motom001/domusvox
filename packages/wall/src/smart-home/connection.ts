import { activeHome } from "@domusvox/core";
import { CoreLink, coreStatus } from "@domusvox/hub";
import { loadHomes } from "../homes/store.ts";

/** Where this browser kept which home showed the devices, before systems belonged to a home. */
const OLD_KEY = "domusvox.homey.home";

/**
 * The open home's id, to ask the DomusVox server for that home's smart home
 * systems only (#47): the systems belong to a home, kept on the server, so
 * another home starts without them. Undefined while there is no home yet: then
 * the server shows the systems that have no home either.
 */
export function smartHomeOf(): string | undefined {
  try {
    // The choice per browser is gone: the server knows which home a system belongs to.
    localStorage.removeItem(OLD_KEY);
  } catch {
    // Storage blocked: nothing to tidy up.
  }
  return activeHome(loadHomes())?.id;
}

/**
 * The smart home of the open home, if the DomusVox server this page came from
 * has a smart home system set up for it; started and ready to subscribe. The
 * views only talk to the DomusVox core (D53). A static copy of DomusVox (the
 * demo on GitHub Pages) has no /api: undefined.
 */
export async function connectSmartHome(): Promise<CoreLink | undefined> {
  const home = smartHomeOf();
  const status = await coreStatus({ base: ".", home });
  if (!status) return undefined;
  const link = new CoreLink(status, { base: ".", home });
  link.start();
  return link;
}
