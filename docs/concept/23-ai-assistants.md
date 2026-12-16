# AI assistants

A person describes their home in their own words to an AI of their choice, and the AI turns it into plan elements: "In the bathroom there is a radiator under the window, about 60 cm wide and 50 cm high." DomusVox offers this through an **MCP server** (Model Context Protocol, the open standard Claude, ChatGPT, local models and Home Assistant Assist use to work with other applications). We build no AI and no chat of our own for it (#497; a chat inside DomusVox is #498, later).

## The rule: the AI suggests, a person accepts

```mermaid
flowchart LR
  AI["AI of your choice"] -->|key: read or suggest| MCP["MCP server in DomusVox"]
  MCP -->|read| Main["house, branch main"]
  MCP -->|suggest| S["branch suggestion-1"]
  S --> W["Workbench → AI assistants: a person accepts"]
  W --> Main
  AI -.->|switching| Hub["Homey / Home Assistant MCP"]
```

- Every change an AI makes lands on a **branch of its own** (`suggestion-1`, D57). Main is never touched. The server enforces this; it does not rely on the AI.
- Only a person accepts a suggestion, in DomusVox, with before and after side by side. Accepting brings the suggestion's changes into the house as it is now, so work done in the meantime is kept.
- **The core computes positions.** The AI says "under window w-3, 0.6 m wide"; DomusVox places it with the same rules as the editor: against the wall, centred under the window, within the element's size range, with notes when it stands in front of a door, is higher than the window sill or overlaps another piece. Research on agents for building models shows tools that work every time but models that are right only 40 to 100 % of the time ([Heimig-Elschner et al. 2026](https://arxiv.org/html/2601.00809v1)), so the geometry stays with us.
- **Ask back, don't guess.** When a room, a wall or a window is unclear, the tool answers with the choices, and the AI asks the person.
- **Check what exists.** The AI searches the installed packages; the element list is built with the bundled official packages (`bundled/elements.json`) and holds names, spoken descriptions, sizes and placement rules, no models.
- Described sizes are estimates. A later laser or scan value replaces them (D59).

## Tools

| Tool | Right | What it does |
| --- | --- | --- |
| `list_homes` | read | the homes on the server |
| `house_overview` | read | floors, rooms, area, number of windows, furniture and devices |
| `describe_room` | read | walls seen from inside (number, compass direction, length), doors and windows with their distance from the wall's left end, furniture, devices |
| `search_catalogue` | read | elements that fit the words, with size range and placement rule |
| `house_state` | read | what is open, which lights are on, temperatures; never switches |
| `check_house` | read | the findings of the checks the Workbench shows: plan, lines and, if shared, the fuse box; each with rule, level, place, numbers and the Workbench's sentence |
| `list_rules` | read | what is checked and how, with the standards behind it, to read before suggesting electrical work |
| `describe_fuse_box` | read, only if shared | boards, breakers and RCDs as on the sticker, circuits with breaker, RCD, cable and what they feed, and the sockets, switches and lights no circuit feeds yet |
| `suggest_place` | suggest | put an element under a window or at a wall (left, middle, right, or metres from the left); `replaces` moves or resizes a piece |
| `suggest_remove` | suggest | take a piece out |
| `suggest_part` | suggest, only if shared | put a breaker, RCD, RCBO, AFDD or fuse into the fuse box, or change one (e.g. behind an RCD); DomusVox finds the free place |
| `suggest_circuit` | suggest, only if shared | a circuit or a change to one: breaker, cable and what it feeds (sockets, switches, lights or whole rooms) |
| `list_suggestions`, `discard_suggestion` | suggest | the open suggestions; drop one |

Doors, windows and walls stay with the plan editor and the laser for now.

While no house is saved yet, the reading tools answer with an empty result and a note ("No house saved yet; please create one in DomusVox."), not with an error, so the AI tells the person what to do.

`describe_room` counts sockets, switches and lights per kind along the walls ("socket 2" is the second socket, wall by wall from the left, seen from inside) and names their wall and distance, so the AI can ask "the socket left of the window, socket 2?" instead of guessing. With the fuse box shared, each also names the circuits that feed it.

### The AI knows the rules

The rules live in one place, the core, and the AI reads them through the same code the Workbench runs, never as a copy in a prompt: `list_rules` before it suggests, `check_house` to see what is open. Every suggestion answers with the findings it brings in compared with the house as it is, and the Workbench lists them again beside **Accept**, so neither the AI nor the person can miss one. The sentences are the Workbench's own (`bundled/check-texts.json`, written by the build from the translations). A finding is a question for a qualified electrician, never a verdict, and the person may accept it as meant, as in the Workbench.

## Keys and rights

Like a tablet (D61), every AI gets its own key (`dvxai_…`), created in the Workbench under **AI assistants**, shown once, only its hash kept. A key has a name, a right (**read** or **suggest**, never switch or set up), an optional expiry and can hide the devices or the live state. The fuse box is shared only when the person ticks it for that key, or when connecting an app such as Claude (only a person who sets up may share it; D75). Removing it stops it at once. Every tool call goes into a short log with time, key, tool and one line of what it did; never the conversation.

## Privacy

The MCP server runs in the home network. Where the house's data goes depends on the AI the person connects: a local model (Ollama, LM Studio, Home Assistant Assist with a local model) keeps everything at home; Claude or ChatGPT receive what the AI asks for. The Workbench says so when a key is created.

The tools never return the address or the site, the house memory, the network or camera addresses. The fuse box goes only to an AI it was shared with, and never with meter numbers, bus addresses, notes or photos. Room names are the person's own; someone who calls a room "Lio's room" can rename it before connecting a cloud AI.

Cloud apps such as claude.ai need an address reachable from the internet. We do not recommend opening DomusVox to the internet for this; local clients (Claude Desktop, Ollama clients, Home Assistant) need no opening.

## Others, checked on 7 December 2026

| Project | MCP server | What we take |
| --- | --- | --- |
| [Home Assistant](https://www.home-assistant.io/integrations/mcp_server/) | built in since 2025.2; device control only for exposed entities, a read-only switch | an allow-list and a read-only right |
| [ha-mcp](https://github.com/homeassistant-ai/ha-mcp) | 87 tools, approval per tool, backup before a change | separate reading from changing |
| [Homey](https://homey.app/en-us/news/introducing-the-homey-mcp-server/) | cloud only (`mcp.athom.com`) | switching stays there |
| [Bonsai MCP](https://github.com/JotaDeRodriguez/Bonsai_mcp) | IFC queries, placing by raw coordinates | we place by words, not coordinates |
| [Sweet Home 3D MCP](https://mcpservers.org/servers/grimashevich/sweethome3d-mcp-server), [Pascal Editor](https://github.com/pascalorg/editor) | floor plan editing by an AI | proof that it works; GPL code not taken |

None offers a home in everyday words with suggestions that a person confirms.

## Protocol

`POST /mcp`, JSON-RPC 2.0 over Streamable HTTP with plain JSON answers, protocol versions 2025-03-26 to 2025-11-25, no session, no server stream. Requests from browser pages of other sites are refused. Checked with the official TypeScript SDK client.
