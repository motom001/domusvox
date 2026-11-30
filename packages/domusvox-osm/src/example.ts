import type { FetchLike } from "@domusvox/core";
import nominatim from "./fixtures/nominatim-town-hall.json" with { type: "json" };
import overpass from "./fixtures/overpass-town-hall.json" with { type: "json" };

/** A fictional address that the example answers know. Nothing is sent anywhere. */
export const EXAMPLE_ADDRESS = "Town hall, Example Square 1, Example Town";

const EMPTY_GML =
  '<wfs:FeatureCollection xmlns:wfs="http://www.opengis.net/wfs/2.0" numberReturned="0"></wfs:FeatureCollection>';

/**
 * A fetch that answers from synthetic data around a fictional town hall, so the
 * setup assistant can be tried and tested without sending an address.
 */
export const exampleFetch: FetchLike = (url) => {
  const body: unknown = url.includes("/search?")
    ? nominatim
    : url.includes("/reverse?")
      ? nominatim[0]
      : url.includes("interpreter")
        ? overpass
        : undefined;
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body ?? {}),
    text: () => Promise.resolve(body === undefined ? EMPTY_GML : JSON.stringify(body)),
  });
};
