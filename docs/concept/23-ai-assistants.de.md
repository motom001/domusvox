# KI-Assistenten

Man beschreibt sein Zuhause in eigenen Worten einer KI nach Wahl, und die KI macht daraus Plan-Elemente: „Im Bad hängt unter dem Fenster ein Heizkörper, etwa 60 cm breit und 50 hoch.“ DomusVox bietet dafür einen **MCP-Server** (Model Context Protocol, der offene Standard, über den Claude, ChatGPT, lokale Modelle und Assist von Home Assistant mit anderen Anwendungen arbeiten). Eine eigene KI oder einen eigenen Chat bauen wir dafür nicht (#497; ein Chat in DomusVox ist #498, später).

## Die Regel: Die KI schlägt vor, ein Mensch übernimmt

```mermaid
flowchart LR
  AI["KI nach Wahl"] -->|Schlüssel: lesen oder vorschlagen| MCP["MCP-Server in DomusVox"]
  MCP -->|lesen| Main["Haus, Zweig main"]
  MCP -->|vorschlagen| S["Zweig suggestion-1"]
  S --> W["Werkbank → KI-Assistenten: ein Mensch übernimmt"]
  W --> Main
  AI -.->|schalten| Hub["Homey / Home Assistant MCP"]
```

- Jede Änderung einer KI landet in einem **eigenen Zweig** (`suggestion-1`, D57). Main bleibt unberührt. Das erzwingt der Server, nicht das Wohlwollen der KI.
- Übernehmen kann nur ein Mensch, in DomusVox, mit Vorher und Nachher nebeneinander. Beim Übernehmen kommen die Änderungen des Vorschlags in das Haus, wie es jetzt ist; was inzwischen geändert wurde, bleibt.
- **Die Lage rechnet der Kern.** Die KI sagt „unter Fenster w-3, 0,6 m breit“; DomusVox setzt es mit denselben Regeln wie der Editor: an die Wand, mittig unter das Fenster, im Größenbereich des Elements, mit Hinweisen, wenn es vor einer Tür steht, höher als die Fensterbank ist oder ein anderes Stück überlappt. Forschung zu Agenten für Gebäudemodelle zeigt Werkzeuge, die immer funktionieren, aber Modelle, die nur in 40 bis 100 % der Fälle richtig liegen ([Heimig-Elschner u. a. 2026](https://arxiv.org/html/2601.00809v1)); die Geometrie bleibt deshalb bei uns.
- **Nachfragen statt raten.** Ist Raum, Wand oder Fenster unklar, antwortet das Werkzeug mit den Möglichkeiten, und die KI fragt nach.
- **Prüfen, was es gibt.** Die KI sucht in den installierten Paketen; die Element-Liste entsteht beim Build aus den mitgelieferten offiziellen Paketen (`bundled/elements.json`) mit Namen, Sprechtext, Maßen und Platzierungsregel, ohne Modelle.
- Beschriebene Maße sind geschätzt. Ein späterer Laser- oder Scanwert ersetzt sie (D59).

## Werkzeuge

| Werkzeug | Recht | Was es tut |
| --- | --- | --- |
| `list_homes` | lesen | die Häuser auf dem Server |
| `house_overview` | lesen | Etagen, Räume, Fläche, Zahl der Fenster, Möbel und Geräte |
| `describe_room` | lesen | Wände von innen gesehen (Nummer, Himmelsrichtung, Länge), Türen und Fenster mit Abstand vom linken Wandende, Möbel, Geräte |
| `search_catalogue` | lesen | passende Elemente mit Größenbereich und Platzierungsregel |
| `house_state` | lesen | was offen ist, welches Licht brennt, Temperaturen; schaltet nie |
| `check_house` | lesen | die Befunde der Prüfungen aus der Werkbank: Grundriss, Leitungen und, wenn geteilt, Sicherungskasten; jeweils mit Regel, Stufe, Ort, Zahlen und dem Satz der Werkbank |
| `list_rules` | lesen | was wie geprüft wird und nach welcher Norm; vor elektrischen Vorschlägen zu lesen |
| `describe_fuse_box` | lesen, nur wenn geteilt | Verteiler, Sicherungen und FI wie auf dem Aufkleber, Stromkreise mit Sicherung, FI, Kabel und was sie versorgen, und die Steckdosen, Schalter und Lichter, die noch kein Stromkreis versorgt |
| `suggest_place` | vorschlagen | Element unter ein Fenster oder an eine Wand (links, Mitte, rechts oder Meter von links); `replaces` verschiebt oder ändert ein Stück |
| `suggest_remove` | vorschlagen | ein Stück herausnehmen |
| `suggest_part` | vorschlagen, nur wenn geteilt | LS-Schalter, FI, FI/LS, Brandschutzschalter oder Sicherung in den Sicherungskasten setzen oder ändern (z. B. hinter einen FI); DomusVox sucht den freien Platz |
| `suggest_circuit` | vorschlagen, nur wenn geteilt | einen Stromkreis anlegen oder ändern: Sicherung, Kabel und was er versorgt (Steckdosen, Schalter, Lichter oder ganze Räume) |
| `list_suggestions`, `discard_suggestion` | vorschlagen | offene Vorschläge; einen verwerfen |

Türen, Fenster und Wände bleiben vorerst beim Grundriss-Editor und beim Laser.

Solange noch kein Haus gespeichert ist, antworten die lesenden Werkzeuge mit einem leeren Ergebnis und einem Hinweis („Noch kein Haus gespeichert, bitte in DomusVox anlegen.“), nicht mit einem Fehler, damit die KI der Person sagt, was zu tun ist.

`describe_room` zählt Steckdosen, Schalter und Lichter je Art entlang der Wände („Steckdose 2“ ist die zweite Steckdose, Wand für Wand von links, von innen gesehen) und nennt Wand und Abstand, damit die KI „die Steckdose links vom Fenster, Steckdose 2?“ fragen kann statt zu raten. Ist der Sicherungskasten geteilt, nennt jede auch die Stromkreise, die sie versorgen.

### Die KI kennt die Regeln

Die Regeln leben an einer Stelle, im Kern, und die KI liest sie über denselben Code, den die Werkbank rechnet, nie als Kopie in einem Prompt: `list_rules` vor einem Vorschlag, `check_house` für das, was offen ist. Jeder Vorschlag antwortet mit den Befunden, die er gegenüber dem Haus neu mitbringt, und die Werkbank zeigt sie neben **Übernehmen** noch einmal, damit weder die KI noch die Person einen übersieht. Die Sätze sind die der Werkbank (`bundled/check-texts.json`, vom Build aus den Übersetzungen geschrieben). Ein Befund ist eine Frage an eine Elektrofachkraft, nie ein Urteil, und die Person kann ihn wie in der Werkbank als gewollt annehmen.

## Schlüssel und Rechte

Wie ein Tablet (D61) bekommt jede KI einen eigenen Schlüssel (`dvxai_…`), angelegt in der Werkbank unter **KI-Assistenten**, einmal angezeigt, nur sein Hash bleibt gespeichert. Ein Schlüssel hat einen Namen, ein Recht (**lesen** oder **vorschlagen**, nie schalten oder einrichten), optional ein Ablaufdatum und kann die Geräte oder den Live-Zustand ausblenden. Den Sicherungskasten bekommt eine KI nur, wenn die Person ihn für diesen Schlüssel ankreuzt oder beim Verbinden einer App wie Claude teilt (teilen darf nur, wer einrichtet; D75). Entfernen wirkt sofort. Jeder Werkzeugaufruf steht in einem kurzen Protokoll mit Zeit, Schlüssel, Werkzeug und einer Zeile, was geschah; nie das Gespräch.

## Datenschutz

Der MCP-Server läuft im Heimnetz. Wohin die Daten des Hauses gehen, hängt von der angeschlossenen KI ab: Ein lokales Modell (Ollama, LM Studio, Assist in Home Assistant mit lokalem Modell) behält alles zu Hause; Claude oder ChatGPT bekommen, was die KI abfragt. Die Werkbank sagt das beim Anlegen des Schlüssels.

Die Werkzeuge geben nie Adresse oder Grundstück, Hausgedächtnis, Netzwerk oder Kamera-Adressen heraus. Den Sicherungskasten bekommt nur eine KI, mit der er geteilt ist, und nie mit Zählernummern, Bus-Adressen, Notizen oder Fotos. Raumnamen sind die eigenen; wer einen Raum „Zimmer Lio“ nennt, kann ihn vor dem Anschluss einer Cloud-KI umbenennen.

Cloud-Apps wie claude.ai brauchen eine aus dem Internet erreichbare Adresse. DomusVox dafür ins Internet zu öffnen, empfehlen wir nicht; lokale Clients (Claude Desktop, Ollama-Clients, Home Assistant) brauchen keine Öffnung.

## Andere, geprüft am 7. Dezember 2026

| Projekt | MCP-Server | Was wir übernehmen |
| --- | --- | --- |
| [Home Assistant](https://www.home-assistant.io/integrations/mcp_server/) | eingebaut seit 2025.2; Gerätesteuerung nur für freigegebene Entitäten, Schalter „nur lesen“ | Freigabeliste und ein Leserecht |
| [ha-mcp](https://github.com/homeassistant-ai/ha-mcp) | 87 Werkzeuge, Freigabe je Werkzeug, Sicherung vor Änderung | Lesen und Ändern trennen |
| [Homey](https://homey.app/en-us/news/introducing-the-homey-mcp-server/) | nur Cloud (`mcp.athom.com`) | Schalten bleibt dort |
| [Bonsai MCP](https://github.com/JotaDeRodriguez/Bonsai_mcp) | IFC-Abfragen, Setzen über rohe Koordinaten | wir setzen über Worte, nicht Koordinaten |
| [Sweet Home 3D MCP](https://mcpservers.org/servers/grimashevich/sweethome3d-mcp-server), [Pascal Editor](https://github.com/pascalorg/editor) | Grundriss-Bearbeitung durch eine KI | Beleg, dass es geht; GPL-Code nicht übernommen |

Keines bietet ein Zuhause in Alltagsworten mit Vorschlägen, die ein Mensch bestätigt.

## Protokoll

`POST /mcp`, JSON-RPC 2.0 über Streamable HTTP mit einfachen JSON-Antworten, Protokollversionen 2025-03-26 bis 2025-11-25, keine Sitzung, kein Server-Stream. Anfragen von Browserseiten anderer Sites werden abgelehnt. Geprüft mit dem offiziellen TypeScript-SDK-Client.
