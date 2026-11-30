# Betriebsmodell und Roadmap

Gerüst, das wir mit dem Repo schrittweise ausarbeiten. Leitprinzip: Release early, release often, und alles, was GitHub automatisieren kann, wird automatisiert.

## Rollen und Blickwinkel

| Rolle | Aufgabe | Wann sie wirkt |
| --- | --- | --- |
| Maintainer | Richtung, Prioritäten, Merge-Freigabe | laufend |
| Collaborator (zum Start ein Kollege) | Umsetzung, Reviews | laufend |
| Blickwinkel Qualität | Usability, Benutzerführung, Handbuch, Abgleich mit den Personas | vor und nach jedem Feature |
| Blickwinkel Sicherheit | kritischer Review, Sparringspartner bei Lösungssuche | primär rückblickend, damit Entwicklung schnell bleibt |
| Blickwinkel Barrierefreiheit | Screenreader, Sprachausgabe, Zwei-Kanal-Signale, Motorik, Einfache Sprache; Abgleich mit Jonas und Selin | vor jedem Feature (Anforderung) und vor jedem Release (Test) |
| Blickwinkel Entwicklung | Umsetzung im Code, Performance, Betriebsmodell | laufend |
| Community | Issues, Pakete, Übersetzungen | ab dem ersten öffentlichen Release |

## Dokumentation

Konzept und Handbuch leben als Markdown-Dateien im Repo unter `docs/` und werden über GitHub Actions als Website auf GitHub Pages veröffentlicht *(Vorschlag, D30)*.

| Option | Dafür | Dagegen |
| --- | --- | --- |
| **Markdown im Repo + GitHub Pages** (empfohlen) | Änderungen laufen über Pull Requests mit Review und CI; Doku und Code haben dieselbe Version; Screenshots, Links, Rechtschreibung, Barrierefreiheit und Datenschutz werden automatisch geprüft; Website mit Suche und Sprachumschaltung | einmalige Einrichtung des Website-Builds |
| GitHub Wiki | schnell bearbeitet, keine Einrichtung | eigenes Repo ohne Pull Requests und ohne CI-Prüfung; kein Secret- oder PII-Scan; nicht an Releases gebunden; keine saubere Zweisprachigkeit |
| Nur Markdown im Repo, ohne Website | am einfachsten | für Mara und Renate schwer zu finden und zu lesen; keine Suche |

**Umsetzung:** MkDocs mit dem Theme Material und einem Sprach-Plugin (Englisch führend, Deutsch als Datei `*.de.md` daneben). Ein Workflow baut die Seite bei jedem Merge auf `main`, prüft Links und fehlende Übersetzungen und erzeugt die Screenshots aus dem Demo-Haus. Mit jedem Release wird eine Fassung der Doku eingefroren *(Annahme)*. Die Website ist von Anfang an selbst barrierefrei (WCAG 2.2 AA).

## GitHub-Abläufe

- **Issues** mit Vorlagen, die Persona und Anwendungsfall abfragen; Labels je Schicht (data, integrations, presentation) und je Blickwinkel.
- **Projekt-Board** mit den Spalten Idee, Bereit, In Arbeit, Review, Erledigt.
- **Pull Requests** gegen einen geschützten `main`, mindestens ein Review, CODEOWNERS je Schicht.
- **Pflicht-Checks in der CI:** Tests, Lint, Accessibility-Check, Vollständigkeit der deutschen Übersetzung, Secret- und PII-Scan.
- **Releases** automatisch mit Versionsnummer und Changelog aus den Commit-Nachrichten *(Annahme: z. B. release-please)*.
- **GitHub Pages** für Demo-Haus und Handbuch, Screenshots automatisch per Playwright.
- **Discussions** für Ideen und Fragen der Community.

## Roadmap

| Release | Inhalt | Personas im Fokus |
| --- | --- | --- |
| 0.0 | Repo, Lizenz, CI mit Schutzmaßnahmen, Demo-Haus, Vorlagen | Pia |
| 0.1 | Kern minimal in allen drei Schichten, Pakete Home Assistant und Demo-Haus | Mara, Ben |
| 0.2 | Onboarding mit Adresse und Gebäude aus OSM, Paket Homey | Renate, Ben |
| 0.3 | LoD2 und Flurstück für erste Bundesländer, Scan-Import | Renate |
| später | 3D-Ansicht, Ausstattung, weitere Systeme und Sprachen | alle |

## Offen

- [x] Lizenz: Apache-2.0 (D18).
- [ ] Domain für DomusVox registrieren, sobald das Repo öffentlich wird; Markenanmeldung erst bei Bedarf.
- [ ] Hosting des Demo-Hauses und Ort für lange Testläufe.
- [ ] Ziel-Tablet und Bildschirmgröße.
