# Dein Zuhause einer KI beschreiben

Erzähl einer KI deiner Wahl in deinen Worten von deinem Zuhause, zum Beispiel „Im Bad hängt unter dem Fenster ein Heizkörper, etwa 60 cm breit und 50 hoch“. Die KI liest dein Zuhause in DomusVox, fragt nach, wenn etwas unklar ist, und macht einen Vorschlag. **In deinem Zuhause ändert sich nichts, bis du den Vorschlag** in der Werkbank übernimmst. Warum das so ist, steht unter [KI-Assistenten](../concept/23-ai-assistants.md).

DomusVox spricht mit der KI über einen MCP-Server (Model Context Protocol, der offene Standard vieler KI-Apps). Du brauchst dein eigenes DomusVox zu Hause, zum Beispiel auf dem NAS; die Online-Demo hat keinen Server.

## 1. Der KI Zugang geben

1. Öffne die **Werkbank** und wähle **KI-Assistenten**.
2. Gib unter **Einer KI Zugang geben** einen Namen ein, den du später wiedererkennst, zum Beispiel `Claude auf dem Laptop`.
3. Wähle, was sie darf: **Lesen** (sieht Räume, Wände, Fenster, Möbel und was offen ist) oder **Vorschlagen** (kann auch vorschlagen, Möbel zu setzen oder herauszunehmen).
4. Wenn du magst, verbirg die Geräte oder was gerade offen ist, und wähle, wie lange der Zugang gilt.
5. Kreuz **Sicherungskasten und Stromkreise** nur an, wenn die KI bei der Elektrik helfen soll: Sie sieht dann Sicherungen, FI und welche Steckdose woran hängt, prüft sie mit denselben Regeln wie die Werkbank und schreibt mit **Vorschlagen** auf, was du ihr sagst („die Steckdosen im Bad hängen an F7“), als Vorschlag. Neben **Übernehmen** siehst du, was die Prüfung darin neu findet, zum Beispiel einen fehlenden FI.
6. Wähle **Zugang anlegen** und kopiere die angezeigten Einstellungen. Der Schlüssel darin wird nur einmal gezeigt.

Jede KI bekommt ihren eigenen Zugang. Du kannst ihn jederzeit entfernen; er wirkt dann sofort nicht mehr.

## 2. Die KI-App verbinden

Die Einstellungen, die DomusVox zeigt, sehen so aus (mit deiner Adresse und deinem Schlüssel):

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

**Claude Code:** als `.mcp.json` in einem Ordner speichern und Claude Code dort starten, oder

```sh
claude mcp add --transport http domusvox http://nas.local:4173/mcp --header "Authorization: Bearer dvxai_…"
```

**Claude Desktop** startet nur lokale Server. Das kleine Hilfsprogramm `mcp-remote` verbindet es mit DomusVox; trag das in die Einstellungsdatei von Claude Desktop ein (`claude_desktop_config.json`, über Einstellungen → Entwickler → Konfiguration bearbeiten):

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

**Andere Apps** (VS Code, lokale Modelle über einen MCP-Client für Ollama und andere) gehen genauso, wenn sie einen Header mitschicken können.

## Oder: mit deinem DomusVox-Konto verbinden

Apps, die MCP-Server als **Konnektoren** hinzufügen (claude.ai, Claude Desktop, die Claude-Apps auf dem Handy, Assist in Home Assistant), melden sich mit OAuth statt mit einem Schlüssel an. DomusVox bietet das für jede Person mit Konto (Werkbank → Personen):

1. Füge in der App einen eigenen Konnektor mit der Adresse des MCP-Servers hinzu, zum Beispiel `https://domusvox.example.org/mcp`. In Claude: **Einstellungen → Konnektoren → Benutzerdefinierten Konnektor hinzufügen**; die erweiterten OAuth-Felder bleiben leer.
2. Wähle **Verbinden**. Im Browser öffnet sich eine Seite von DomusVox: Melde dich mit deinem Passkey an, oder mit Passwort und dem Code aus deiner Authenticator-App.
3. DomusVox zeigt, welche App fragt und wohin die Antwort geht (bei Claude `claude.ai`). Wähle **Lesen** oder **Vorschlagen** und **Erlauben**.

Die App handelt dann als du: Sie sieht nur dein Zuhause und bekommt **Vorschlagen** nur, wenn deine Rolle *Einrichten* ist. Eine Person, die auf einige Räume beschränkt ist, kann keine Apps verbinden. Jede verbundene App steht in der Werkbank unter **KI-Assistenten → Mit einem Konto verbundene Apps**; **Abmelden** beendet sie sofort. Wird die Person entfernt oder ihre Rolle verringert, endet die Verbindung ebenfalls.

Claude verbindet sich von den Servern von Anthropic aus. DomusVox muss dafür über **HTTPS** aus dem Internet erreichbar sein (zum Beispiel hinter einem Reverse Proxy, der `X-Forwarded-Proto: https` mitschickt). Gib nur frei, was nötig ist, und halte DomusVox aktuell; mit eingerichteten Konten geht ohne Anmeldung nichts.

## 3. Erzählen

Sag, was du weißt, in deinen Worten: „Bad oben, unter dem Fenster ist ein Heizkörper, 60 mal 50“. Eine gute KI schaut sich zuerst den Raum an, findet den Heizkörper im Katalog, fragt bei zwei Fenstern, welches, und schlägt ihn dann vor. Sie sagt dir, wo sie ihn hingesetzt hat: „mittig unter das Fenster in der Nordwand“.

## 4. Übernehmen oder verwerfen

Öffne **Werkbank → KI-Assistenten**. Unter **Vorschläge** zeigt jeder Vorschlag, was er hinzufügt, verschiebt oder herausnimmt, und eine Skizze des Raums: Neues in der Akzentfarbe, Entferntes gestrichelt.

- **Übernehmen** bringt die Änderung als neue Version in dein Zuhause. Die vorige Version bleibt in den Versionen.
- **Verwerfen** lässt ihn fallen; dein Zuhause bleibt, wie es war.

Was du inzwischen selbst geändert hast, bleibt; nur die vorgeschlagenen Stücke kommen hinzu, werden verschoben oder herausgenommen.

## Datenschutz

Wohin die Daten deines Zuhauses gehen, hängt von der KI ab: Ein lokales Modell behält alles zu Hause; Claude oder ChatGPT bekommen die Räume, Maße und Möbel, die die KI abfragt. DomusVox gibt nie deine Adresse, das Hausgedächtnis, das Netzwerk oder Kamera-Adressen weiter, den Sicherungskasten nur an eine KI, mit der du ihn teilst. Sagt ein Raumname mehr, als du möchtest (zum Beispiel der Name eines Kindes), benenn den Raum vorher um.

Die Werkbank zeigt, was jede KI zuletzt getan hat: wann, welches Werkzeug, eine Zeile, was geschah. Das Gespräch selbst wird nicht gespeichert.
