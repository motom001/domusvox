import { EXPORT_GROUPS, type ExportEntry, type ExportGroup } from "@domusvox/core";
import {
  approveRequest,
  cancelPairing,
  createPairing,
  denyRequest,
  pairingRequests,
  setShareSettings,
  sharedNow,
  shareSettings,
  type Pairing,
  type PairingRequest,
} from "@domusvox/hub";
import { useEffect, useState } from "preact/hooks";
import { currentHome } from "../homes/store.ts";
import type { MessageKey, Translate } from "../i18n/index.ts";

const GROUP_KEY: Record<ExportGroup, MessageKey> = {
  status: "share.group.status",
  maintenance: "share.group.maintenance",
  climate: "share.group.climate",
  electrical: "share.group.electrical",
  tablets: "share.group.tablets",
};
const GROUP_HINT: Record<ExportGroup, MessageKey> = {
  status: "share.group.statusHint",
  maintenance: "share.group.maintenanceHint",
  climate: "share.group.climateHint",
  electrical: "share.group.electricalHint",
  tablets: "share.group.tabletsHint",
};

/** "ABCD-EFGH": easier to read aloud and to type into Home Assistant or Homey. */
const shown = (code: string) => `${code.slice(0, 4)}-${code.slice(4)}`;

/** How often the Workbench looks for hubs that wait to be let in. */
const REQUESTS_MS = 4000;

/**
 * Hubs that found DomusVox by themselves (mDNS) and ask to be let in (#749):
 * whoever sets up chooses what each may do, or turns it away.
 */
function Requests({ t }: { readonly t: Translate }) {
  const [requests, setRequests] = useState<readonly PairingRequest[]>([]);
  const [roles, setRoles] = useState<Readonly<Record<string, "view" | "switch">>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let gone = false;
    const ask = () => {
      pairingRequests({ base: "." })
        .then((found) => {
          if (!gone) setRequests(found);
        })
        .catch(() => undefined);
    };
    ask();
    const timer = window.setInterval(ask, REQUESTS_MS);
    return () => {
      gone = true;
      window.clearInterval(timer);
    };
  }, [round]);

  if (requests.length === 0) {
    return message ? (
      <p role="status" class="result result--info">
        {message}
      </p>
    ) : null;
  }
  const answered = (text: string) => {
    setMessage(text);
    setRound((r) => r + 1);
  };
  return (
    <div class="tablets__requests">
      <h3>{t("share.requestsTitle")}</h3>
      <p>{t("share.requestsIntro")}</p>
      {requests.map((request) => {
        const role = roles[request.id] ?? "view";
        return (
          <div key={request.id} class="tablets__request">
            <fieldset class="tablets__roles">
              <legend>{t("share.requestFrom", { name: request.name, from: request.from })}</legend>
              {(["view", "switch"] as const).map((r) => (
                <label key={r} class="tablets__role">
                  <input
                    type="radio"
                    name={`request-${request.id}`}
                    checked={role === r}
                    onChange={() => {
                      setRoles({ ...roles, [request.id]: r });
                    }}
                  />
                  <span>
                    <strong>{t(r === "view" ? "share.mayView" : "share.mayAct")}</strong>{" "}
                    {t(r === "view" ? "share.mayViewHint" : "share.mayActHint")}
                  </span>
                </label>
              ))}
            </fieldset>
            <div class="tablets__request-actions">
              <button
                type="button"
                class="primary"
                onClick={() => {
                  approveRequest(request.id, role, currentHome()?.id, { base: "." })
                    .then(() => {
                      answered(t("share.approved", { name: request.name }));
                    })
                    .catch(() => {
                      answered(t("tablets.failed"));
                    });
                }}
              >
                {t("share.approve")}
              </button>
              <button
                type="button"
                onClick={() => {
                  denyRequest(request.id, { base: "." })
                    .then(() => {
                      answered(t("share.denied", { name: request.name }));
                    })
                    .catch(() => {
                      answered(t("tablets.failed"));
                    });
                }}
              >
                {t("share.deny")}
              </button>
            </div>
          </div>
        );
      })}
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>
    </div>
  );
}

/**
 * Sharing with the smart home (#534, epic #540): what goes to Home Assistant,
 * Homey and MQTT, a preview of it, and a code to pair a hub. Only DomusVox's
 * own results go out; the hubs' own values never do.
 */
export function Share({ t }: { readonly t: Translate }) {
  const [groups, setGroups] = useState<readonly ExportGroup[] | undefined>();
  const [entries, setEntries] = useState<readonly ExportEntry[] | undefined>();
  const [message, setMessage] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [pairing, setPairing] = useState<Pairing | undefined>();
  const homeId = currentHome()?.id;

  useEffect(() => {
    shareSettings(homeId, { base: "." })
      .then((s) => {
        setGroups(s.groups);
      })
      .catch(() => {
        setGroups(undefined);
      });
  }, [homeId]);
  useEffect(() => {
    if (!groups) return;
    sharedNow(homeId, { base: "." })
      .then(setEntries)
      .catch(() => {
        setEntries([]);
      });
  }, [groups, homeId]);

  if (!groups) return null;
  const toggle = (group: ExportGroup, on: boolean) => {
    const next = EXPORT_GROUPS.filter((g) => (g === group ? on : groups.includes(g)));
    setMessage(null);
    setShareSettings(next, homeId, { base: "." })
      .then((s) => {
        setGroups(s.groups);
        setMessage(t("share.saved"));
      })
      .catch(() => {
        setMessage(t("tablets.failed"));
      });
  };

  return (
    <section class="tablets__share" aria-labelledby="tablets-share">
      <h2 id="tablets-share">{t("share.title")}</h2>
      <p>{t("share.intro")}</p>
      <fieldset class="tablets__roles">
        <legend>{t("share.what")}</legend>
        {EXPORT_GROUPS.map((group) => (
          <label key={group} class="tablets__role">
            <input
              type="checkbox"
              checked={groups.includes(group)}
              onChange={(e) => {
                toggle(group, e.currentTarget.checked);
              }}
            />
            <span>
              <strong>{t(GROUP_KEY[group])}</strong> {t(GROUP_HINT[group])}
            </span>
          </label>
        ))}
      </fieldset>
      <p class="note">{t("share.privacy")}</p>
      {entries && <p>{t("share.now", { count: entries.length })}</p>}
      <p role="status" class={message ? "result result--info" : "visually-hidden"}>
        {message}
      </p>

      <Requests t={t} />

      <h3>{t("share.pairTitle")}</h3>
      <p class="note">{t("share.pairByCode")}</p>
      {!pairing && (
        <form
          class="tablets__form"
          onSubmit={(event) => {
            event.preventDefault();
            setMessage(null);
            createPairing(name, "view", { base: "." }, "hub", currentHome()?.id)
              .then(setPairing)
              .catch(() => {
                setMessage(t("tablets.failed"));
              });
          }}
        >
          <label>
            {t("tablets.name")}
            <input
              value={name}
              maxLength={60}
              required
              placeholder={t("share.namePlaceholder")}
              onInput={(e) => {
                setName(e.currentTarget.value);
              }}
            />
          </label>
          <button type="submit" class="primary">
            {t("tablets.showCode")}
          </button>
        </form>
      )}
      {pairing && (
        <div>
          <p>{t("share.enterCode", { name: pairing.name })}</p>
          <p>
            <code class="tablets__code">{shown(pairing.code)}</code>
          </p>
          <p class="note">{t("tablets.validFor", { count: 10 })}</p>
          <button
            type="button"
            onClick={() => {
              setPairing(undefined);
              setName("");
            }}
          >
            {t("share.done")}
          </button>
          <button
            type="button"
            onClick={() => {
              void cancelPairing(pairing.code, { base: "." }).catch(() => undefined);
              setPairing(undefined);
            }}
          >
            {t("tablets.cancel")}
          </button>
        </div>
      )}
    </section>
  );
}
