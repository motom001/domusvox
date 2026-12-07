# Link documents from Ablago

The house memory keeps manuals, warranties and invoices right at the room or device they belong to ([The house memory](../concept/15-house-memory.md)). The documents themselves stay in [Ablago](https://ablago.app/), the self-hosted filing system: DomusVox only keeps a link. Without Ablago, links to web addresses work just the same.

## What you need

- DomusVox running on your server (container, NAS or `npx domusvox`), not the online demo.
- Ablago in the same home network.
- An API key from Ablago with the level **read only** (**My account → Connections → API keys**). Ablago shows it once; DomusVox keeps it on its server, never on a tablet.

Tip: a separate Ablago user for DomusVox that may only read the folders of the house (heating, appliances, contracts for the house) keeps everything else out of reach.

## Connect Ablago

1. Open a room on the hallway tablet or **Open house memory** under the status.
2. **Add to the house memory** → **Document** → **From Ablago**.
3. Enter Ablago's address (for example `http://nas:8080`) and the API key, then **Connect Ablago**. DomusVox asks Ablago once to check the key.

From then on, **From Ablago** searches folders by a word from their title. Choose a folder, and if you like one document in it. Tapping the link later opens the folder in Ablago, with Ablago's own sign-in.

**Done** on a maintenance can carry a proof from Ablago in the same way, for example the heating engineer's invoice.

## Set it up through the environment

In a container, address and key can also come from environment variables. They then win and cannot be changed in DomusVox:

| Variable | Meaning |
| --- | --- |
| `ABLAGO_ADDRESS` | Ablago's address, e.g. `http://nas:8080` |
| `ABLAGO_API_KEY` | the API key (level read only) |
| `ABLAGO_API_KEY_FILE` | instead: a file with the key, e.g. a Docker secret |

With a data folder (`DOMUSVOX_DATA`), a key entered in DomusVox is kept in `integrations/ablago.json`, readable only by the server's user; without one, until the next restart.

## What goes where

- DomusVox → Ablago: only read requests with the key (search folders, read one folder's list of documents).
- Ablago → DomusVox: nothing. Documents are never copied.
- The tablet asks only the DomusVox server; only pages of DomusVox itself may use these requests.
