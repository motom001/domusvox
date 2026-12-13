# Describe your home to an AI

Tell an AI of your choice about your home in your own words, for example "In the bathroom there is a radiator under the window, about 60 cm wide and 50 cm high". The AI reads your home in DomusVox, asks back when something is unclear, and makes a suggestion. **Nothing in your home changes until you accept the suggestion** in the Workbench. Why it works this way is in [AI assistants](../concept/23-ai-assistants.md).

DomusVox talks to the AI through an MCP server (Model Context Protocol, the open standard many AI apps use). You need your own DomusVox at home, for example on your NAS; the online demo has no server.

## 1. Give the AI access

1. Open the **Workbench** and choose **AI assistants**.
2. Under **Give an AI access**, enter a name you will recognise later, for example `Claude on the laptop`.
3. Choose what it may do: **Read** (sees rooms, walls, windows, furniture and what is open) or **Suggest** (can also suggest placing or removing furniture).
4. If you like, hide the devices or what is open right now, and choose how long the access works.
5. Tick **Fuse box and circuits** only if the AI should help with the electrics: it then sees breakers, RCDs and which socket hangs on which, checks them with the same rules as the Workbench and, with **Suggest**, writes down what you tell it ("the bathroom sockets hang on F7") as a suggestion. Beside **Accept** you see what the checks find new in it, for example a missing RCD.
6. Choose **Create access** and copy the settings shown. The key in them is shown only once.

Each AI gets its own access. Remove one at any time; it stops working at once.

## 2. Connect the AI app

The settings DomusVox shows look like this (with your address and key):

```json
{
  "mcpServers": {
    "domusvox": {
      "type": "http",
      "url": "http://nas.local:4173/mcp",
      "headers": { "Authorization": "Bearer dvxai_…" }
    }
  }
}
```

**Claude Code:** save them as `.mcp.json` in a folder and start Claude Code there, or run

```sh
claude mcp add --transport http domusvox http://nas.local:4173/mcp --header "Authorization: Bearer dvxai_…"
```

**Claude Desktop** starts local servers only. The small helper `mcp-remote` connects it to DomusVox; put this into Claude Desktop's settings file (`claude_desktop_config.json`, opened from Settings → Developer → Edit config):

```json
{
  "mcpServers": {
    "domusvox": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "http://nas.local:4173/mcp",
        "--allow-http",
        "--header",
        "Authorization: Bearer dvxai_…"
      ]
    }
  }
}
```

**Other apps** (VS Code, local models through an MCP client for Ollama and others) work the same way when they can send a header with the request.

## Or: connect with your DomusVox account

Apps that add MCP servers as **connectors** (claude.ai, Claude Desktop, the Claude mobile apps, Home Assistant Assist) sign in with OAuth instead of a key. DomusVox offers this for every person with an account (Workbench → People):

1. In the app, add a custom connector with the address of the MCP server, for example `https://domusvox.example.org/mcp`. In Claude: **Settings → Connectors → Add custom connector**; leave the advanced OAuth fields empty.
2. Choose **Connect**. A DomusVox page opens in the browser: sign in with your passkey, or with your password and the code from your authenticator app.
3. DomusVox shows which app asks and where it takes the answer (for Claude `claude.ai`). Choose **Read** or **Suggest** and **Allow**.

The app then acts as you: it sees only your home and gets **Suggest** only if your role is *Set up*. A person limited to some rooms cannot connect apps. Every connected app is listed in the Workbench under **AI assistants → Apps connected with an account**; **Sign out** ends it at once. Removing the person or lowering their role ends it too.

Claude connects from Anthropic's servers, so DomusVox must be reachable from the internet over **HTTPS** (for example behind a reverse proxy that sends `X-Forwarded-Proto: https`). Open only what is needed and keep DomusVox up to date; with accounts set up, nothing works without signing in.

## 3. Talk

Say what you know, in your words: "Upstairs bathroom, under the window there is a radiator, 60 by 50". A good AI first looks at the room, finds the radiator in the catalogue, asks which window if there are two, and then suggests it. It tells you where it put it: "centred under the window in the north wall".

## 4. Accept or discard

Open **Workbench → AI assistants**. Under **Suggestions** each suggestion shows what it adds, moves or takes out, and a sketch of the room: new in the accent colour, removed dashed.

- **Accept** brings the change into your home as a new version. The previous version stays in the versions.
- **Discard** drops it; your home stays as it was.

Things you changed yourself in the meantime stay; only the suggested pieces are added, moved or taken out.

## Privacy

Where your home's data goes depends on the AI: a local model keeps everything at home; Claude or ChatGPT receive the rooms, sizes and furniture the AI asks for. DomusVox never passes on your address, the house memory, the network or camera addresses, and the fuse box only to an AI you shared it with. If a room name says more than you want (for example a child's name), rename the room first.

The Workbench lists what each AI did lately: when, which tool, one line of what happened. The conversation itself is not stored.
