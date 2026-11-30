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

- **Issues** mit Vorlagen, die Persona und Anwendungsfall abfragen; jedes Issue wird nach der [Tagging-Regel](#tagging-regel) getaggt.
- **Projekt-Board** mit den Spalten Idee, Bereit, In Arbeit, Review, Erledigt.
- **Pull Requests** gegen einen geschützten `main`, mindestens ein Review, CODEOWNERS je Schicht.
- **Pflicht-Checks in der CI:** Tests, Lint, Accessibility-Check, Vollständigkeit der deutschen Übersetzung, Secret- und PII-Scan.
- **Releases** automatisch mit Versionsnummer und Changelog aus den Commit-Nachrichten (release-please). Versionen zählen mit jedem Release als Minor-Versionen hoch; es gibt keine feste Versions-Roadmap (D39).
- **GitHub Pages** für Demo-Haus und Handbuch, Screenshots automatisch per Playwright.
- **Discussions** für Ideen und Fragen der Community.

## Tagging-Regel

Jedes Issue trägt die folgenden Labels und einen Meilenstein (D38). Die Labels sind als Code in `.github/labels.yml` festgelegt und werden per Workflow abgeglichen; geändert werden sie dort, nicht in der GitHub-Oberfläche.

| Gruppe | Labels | Regel |
| --- | --- | --- |
| Persona | `persona:mara`, `persona:renate`, `persona:ben`, `persona:lio`, `persona:greta`, `persona:pia`, `persona:viktor`, `persona:jonas`, `persona:selin` | mindestens eins: für wen |
| Art | `type:feature`, `type:bug`, `type:docs`, `type:security`, `type:chore` | genau eins: welche Art von Arbeit |
| Umfang | `size:S` (bis etwa ein Tag), `size:M` (einige Tage), `size:L` (eine Woche oder mehr, besser aufteilen) | genau eins, bei der Sichtung |
| Schwere | `severity:critical`, `severity:high`, `severity:medium`, `severity:low` | nur bei Bugs und Sicherheitsthemen |
| Meilenstein | siehe [Meilensteine](#meilensteine) | genau einer, bei der Sichtung |
| Schicht | `layer:data`, `layer:integrations`, `layer:presentation`, `layer:operations` | empfohlen |
| Blickwinkel | `perspective:quality`, `perspective:security`, `perspective:development`, `perspective:accessibility` | empfohlen: wer draufschauen soll |
| Funktion | `feature:F1` bis `feature:F28` | empfohlen: Verweis auf [Funktionen](03-features.md) |

Neue Issues kommen mit `status:triage` an. Ein Workflow liest die Antworten des Issue-Formulars und setzt Persona-, Schicht-, Blickwinkel- und Funktions-Labels automatisch. Bei der Sichtung ergänzt der Maintainer Art, Umfang, Schwere und Meilenstein und entfernt `status:triage`.

## Meilensteine

Wir planen nach Zielen, nicht nach Versionsnummern (D39). Ein Meilenstein beschreibt, was eine Persona kann, sobald er erreicht ist. Versionen zählen mit jedem Release automatisch hoch, ein Meilenstein kann also mehrere Releases umfassen.

| Meilenstein | Ziel | Personas im Fokus |
| --- | --- | --- |
| First look (Erster Blick) | Das Demo-Haus läuft im Browser und lässt sich am Flur-Tablet anfassen: Flur-Ansicht, barrierefreie Listenansicht, Englisch und Deutsch, Start mit einem Befehl, Prüfungen in der CI | Mara, Jonas, Pia |
| My home (Mein Haus) | Der Zwilling zeigt das echte Haus: Einrichtungsassistent, einfacher Grundriss, Home-Assistant-Paket, Geräte in ihren Räumen, Kopplung und Rollen | Ben, Renate, Mara |
| Start from the address (Einstieg über die Adresse) | Das Onboarding beginnt mit der Adresse: Gebäude aus öffentlichen Daten, eigene Wohnung markieren, Import aus Scan-Apps | Renate, Jonas, Ben |
| später | Hinweise und Signale, Energie, Ablago, Sprachassistenten, 3D-Ansicht, weitere Systeme und Sprachen | alle |

Neue Meilensteine kommen dazu, wenn das vorige Ziel in Sicht ist.

## Offen

- [x] Lizenz: Apache-2.0 (D18).
- [ ] Domain für DomusVox registrieren, sobald das Repo öffentlich wird; Markenanmeldung erst bei Bedarf.
- [ ] Hosting des Demo-Hauses und Ort für lange Testläufe.
- [ ] Ziel-Tablet und Bildschirmgröße.
