# Betriebsmodell und Roadmap

Zielbild: wie DomusVox entwickelt, geprüft, veröffentlicht und beim Nutzer betrieben wird. Leitprinzipien: **Release early, release often**; alles, was GitHub automatisieren kann, wird automatisiert; keine personenbezogenen Daten im Repo; das Handbuch entsteht nebenbei und ist immer aktuell. Werte mit *(Annahme)* sind Startwerte; offene Punkte stehen am Ende. Die folgenden Details kamen nach dem ersten Export des Konzepts dazu *(D34–D37)*.

```text
Issue → Branch → Pull Request → Checks (automatisch) → Review → Merge (automatisch: Doku) → Release (automatisch) → Update beim Nutzer (vorher Sicherung)
```

## Rollen und Blickwinkel

| Rolle | Wer | Aufgabe | Rechte im Repo |
| --- | --- | --- | --- |
| Maintainer | Projektgründer, Konto `motom001` | Richtung, Prioritäten, Releases, letzte Merge-Freigabe | Admin |
| Mitwirkender | zum Start ein Kollege | Umsetzung, Reviews, eigene Pakete | Schreiben; Merge nach Review |
| KI-Assistent | Claude | Konzept, Code, Erst-Reviews je Blickwinkel | nur über Branches und Pull Requests; Autor eines Commits ist immer ein Mensch, Claude steht als Co-Autor darin; darf als Blickwinkel Entwicklung eigene Pull Requests nach grüner CI mergen (D37) |
| Community | alle | Issues, Diskussionen, Übersetzungen, Pakete | Fork und Pull Request |

**Die fünf Blickwinkel als Review-Rollen.** Zum Start tragen Maintainer und Mitwirkender sie gemeinsam. Claude kann jeden Blickwinkel als Erst-Review übernehmen; die Freigabe bleibt beim Menschen.

| Blickwinkel | Prüft | Wann | Label |
| --- | --- | --- | --- |
| Qualität | Usability, Benutzerführung, Handbuch; Abgleich mit Mara und Renate | Akzeptanzkriterien vor dem Feature, Review im Pull Request | `review:quality` |
| Sicherheit | Datenschutz, Zugänge, Angriffsflächen, Abhängigkeiten | primär rückblickend vor jedem Release; bei Zugängen, Schlüsseln und Netzwerk vorher als Sparringspartner | `review:security` |
| Barrierefreiheit | Screenreader, Zwei-Kanal-Signale, Motorik, Einfache Sprache; Abgleich mit Jonas und Selin | Anforderung vor dem Feature, Test vor dem Release | `review:accessibility` |
| Entwicklung | Architektur, Code, Tests, Performance-Budget | in jedem Pull Request | `review:dev` |
| Architekt | Baustandards (IFC/IFCX, bSDD, IDS, BCF, DIN 277), Import und Export, Datenmodell und Abweichungen vom Standard, amtliche Quellen statt Handeingabe, „gibt es schon“; Fachsprache in Menschensprache übersetzt; Abgleich mit Arne | wenn sich Hausmodell, Import oder Export ändern; beim Datenmodell vorher als Sparringspartner | `review:architect` |

## Dokumentation

Konzept und Handbuch leben als Markdown-Dateien im Repo unter `docs/` und werden über GitHub Actions als Website auf GitHub Pages veröffentlicht *(Vorschlag, D30)*.

| Option | Dafür | Dagegen |
| --- | --- | --- |
| **Markdown im Repo + GitHub Pages** (empfohlen) | Änderungen laufen über Pull Requests mit Review und CI; Doku und Code haben dieselbe Version; Screenshots, Links, Rechtschreibung, Barrierefreiheit und Datenschutz werden automatisch geprüft; Website mit Suche und Sprachumschaltung | einmalige Einrichtung des Website-Builds |
| GitHub Wiki | schnell bearbeitet, keine Einrichtung | eigenes Repo ohne Pull Requests und ohne CI-Prüfung; kein Secret- oder PII-Scan; nicht an Releases gebunden; keine saubere Zweisprachigkeit |
| Nur Markdown im Repo, ohne Website | am einfachsten | für Mara und Renate schwer zu finden und zu lesen; keine Suche |

**Umsetzung:** MkDocs mit dem Theme Material und einem Sprach-Plugin (Englisch führend, Deutsch als Datei `*.de.md` daneben). Ein Workflow baut die Seite bei jedem Merge auf `main`, prüft Links und fehlende Übersetzungen und erzeugt die Screenshots aus dem Demo-Haus. Mit jedem Release wird eine Fassung der Doku eingefroren *(Annahme)*. Die Website ist von Anfang an selbst barrierefrei (WCAG 2.2 AA).

## Arbeitsweise

- **Issues im Persona-Format** (D33): „Als Mara wünsche ich mir, auf einen Blick zu sehen, ob alle Fenster zu sind, damit ich beruhigt gehen kann.“ Der Titel nennt den Kern in wenigen Worten, z. B. „Connect to Home Assistant“ (D41); der Persona-Satz steht im Text. Die Vorlage fragt Persona, Anwendungsfall (z. B. A1), Funktion (z. B. F17), Abnahmekriterien und die betroffenen Blickwinkel ab. Die Fehler-Vorlage warnt vor echten Hausdaten und Screenshots aus dem eigenen Zuhause.
- **Labels und Meilensteine:** jedes Issue wird nach der [Tagging-Regel](#tagging-regel) getaggt (Persona, Art, Umfang, bei Bugs Schwere, Meilenstein; Schicht, Blickwinkel und Funktion empfohlen) und gehört zu einem zielbasierten [Meilenstein](#meilensteine).
- **Projekt-Board** mit den Spalten Idee, Bereit, In Arbeit, Review, Erledigt; Karten bewegen sich automatisch mit Issue- und PR-Status.
- **Bereit** ist ein Issue, wenn Persona, Anwendungsfall, Abnahmekriterien und Blickwinkel feststehen.
- **Erledigt** ist es, wenn Tests grün sind, Deutsch vollständig ist, Handbuch und Screenshots aktualisiert sind und der Accessibility-Check grün ist.
- **Discussions** für Ideen, Fragen und Ankündigungen.

## Branches, Commits und Pull Requests

- `main` ist immer releasefähig und geschützt: kein direkter Push, keine Force-Pushes, nur über Pull Requests mit grüner CI.
- Kurze Branches je Issue: `feat/F17-status-line`, `fix/...`, `docs/...`; Merge per Squash.
- Commit-Nachrichten auf Englisch nach Conventional Commits (`feat:`, `fix:`, `docs:`); daraus entstehen Versionsnummer und Changelog.
- Autor jedes Commits ist ein Mensch. Arbeit von Claude trägt eine `Co-Authored-By`-Zeile. DCO-Sign-off für jeden Commit *(Annahme, offen)*.
- Pull-Request-Vorlage: Issue-Link, Persona, Screenshots aus dem Demo-Haus, Checkliste der fünf Blickwinkel.
- Mindestens ein Review durch einen Menschen; CODEOWNERS je Schicht. **Ausnahme (D37):** Pull Requests des Blickwinkels Entwicklung (Claude) darf Claude nach grüner CI selbst mergen, wenn Commits, PR-Text und Code keine Session-Links und keine Verweise auf Claude-Sitzungen oder -Artefakte enthalten; die Co-Autor-Zeile bleibt. Ein CI-Check für solche Links ist geplant.

## Releases und Versionierung

- **Semantic Versioning.** Bis 1.0 sind Brüche erlaubt, werden aber im Changelog markiert. 1.0 kommt, wenn Mara und Renate laut den Missionen ohne Hilfe zurechtkommen.
- **Release-Automatik (D40):** release-please sammelt Commits in einem Release-PR. Sein Merge erzeugt Tag, GitHub Release und Changelog. Die Abschnittsüberschriften der Notizen sind englisch und deutsch („New · Neu“); die Einträge stammen aus den englischen Commit-Nachrichten, und jedes Release bekommt einen zweisprachigen Block zu Installation und Prüfung.
- **Keine Versions-Roadmap (D39):** Versionen zählen mit jedem Release als Minor-Versionen hoch; geplant wird in zielbasierten [Meilensteinen](#meilensteine).
- **Kanäle (D42):** drei Kanäle, alles automatisch in GitHub Actions; niemand muss ein Release von Hand freigeben.
  - `next`: Jede Nacht werden die Änderungen des Tages gebündelt als Vorabversion wie `0.4.0-next.17` veröffentlicht (npm-Dist-Tag `next`, Container-Tag `next`), nur wenn sich `main` geändert hat; von Hand startbar. Anfangs kam `next` bei jedem Merge; bei mehreren Merges pro Stunde füllte das npm zu schnell (seit 30.11.2026 täglich gebündelt). Das Container-Image `next` kommt dagegen seit 09.12.2026 wieder nach jedem Merge (`main-image.yml`), damit alles Gemergte zusammen ausprobiert werden kann; schnelle Merges brechen den laufenden Bau ab. Für Entwickler und Early Adopters: `npx domusvox@next`.
  - `beta`: Jeden Montag merged ein geplanter Lauf den Release-PR von release-please, sobald alle Pflicht-Checks darauf grün sind. Die Checks laufen, weil release-please mit einem Repo-Token (`RELEASE_PLEASE_TOKEN`) arbeitet; vom Workflow selbst gestartete Checks zählen für das Ruleset nicht. Das erzeugt eine richtige Version wie `0.4.0` mit Tag, GitHub Release (als Vorabversion markiert), Changelog, SBOMs und Build-Nachweisen (npm-Dist-Tag `beta`, Container-Tags `0.4.0` und `beta`, PyPI). Den Release-PR früher von Hand zu mergen geht auch.
  - `latest`: Ein täglicher Lauf befördert die neueste Beta zu `latest`, sobald sie 7 Tage online ist und kein offenes Issue `severity:critical` trägt (npm-Dist-Tag, Container-Tags `latest` und `0.4`, GitHub Release als neuestes markiert). Nur `latest` installieren `npm i domusvox`, `docker pull ghcr.io/motom001/domusvox` und später das Home-Assistant-Add-on; Mara und Renate bekommen also nur Versionen, die sich eine Woche bewährt haben. Bei einer dringenden Korrektur macht ein Maintainer eine bestimmte Beta sofort zu `latest` (Lauf von Hand, Ziel `promote` mit ihrer Version).
  - PyPI kennt keine Kanäle und bekommt nur die Wochenversionen.
- **Je Release (D40):** npm-Pakete `domusvox` (`npx domusvox` startet die Flur-Ansicht mit dem Demo-Haus) und `@domusvox/core`, Container-Image `ghcr.io/motom001/domusvox` für amd64 und arm64, die Browser-Demo auf GitHub Pages, eine Software-Stückliste (SBOM, CycloneDX und SPDX) für die npm-Pakete und das Image sowie signierte Build-Nachweise (GitHub Artifact Attestations, npm Provenance) für jede Datei. Mit `gh attestation verify` kann jeder prüfen, dass eine Datei aus diesem Repository gebaut wurde. Das Home-Assistant-Add-on folgt mit dem Meilenstein „My home“; eine eingefrorene Doku-Fassung je Release kommt später.
- **Erstes Release:** 0.1.0 als Vorschau mit dem Meilenstein „First look“.

## GitHub Actions

| Workflow | Auslöser | Was er tut |
| --- | --- | --- |
| `ci` | Pull Request, Push | ESLint (strenge, typbasierte TypeScript-Regeln, Sicherheits- und Barrierefreiheitsregeln), Prettier, Typprüfung, Übersetzungen, Unit-Tests, Build, Barrierefreiheitsprüfung; statische Analyse von Doku (markdownlint), Workflows (actionlint mit shellcheck), Dockerfile (Hadolint) und Python (Ruff) |
| `e2e` | Pull Request | Playwright gegen das Demo-Haus in Tablet-Größen, Performance-Budget |
| `accessibility` | Pull Request | axe-core, Kontrast, Bedienung per Tastatur |
| `i18n` | Pull Request | fehlende oder ungenutzte Übersetzungen; Deutsch muss vollständig sein |
| `privacy` | Pull Request, Push | Secret-Scan (gitleaks), Scan auf personenbezogene Daten, Bild-Metadaten (EXIF, GPS), Session- und Claude-Links |
| `security` | Pull Request, Push, wöchentlich | CodeQL (TypeScript, Workflows, Python), Dependency Review mit Lizenzprüfung, Container-Scan mit Trivy |
| `scorecard` | Push, wöchentlich | OpenSSF Scorecard: bewertet die Sicherheitspraxis des Projekts |
| `docs` | Merge auf `main` | Website bauen, Links prüfen, Screenshots aus dem Demo-Haus erzeugen, auf GitHub Pages veröffentlichen |
| `release` (`publish.yml`) | Merge auf `main`, nächtlich, montags, täglich | release-please; Kanal `next` nächtlich, wöchentlich `beta` (prüft und merged den Release-PR: npm, Container-Image, PyPI, SBOM, signierte Build-Nachweise), täglich Beförderung zu `latest` |
| `triage` | neues Issue oder PR | Labels, Board, Begrüßung für Erstbeiträge |
| `issue-labels` | neues oder geändertes Issue | Persona-, Schicht-, Blickwinkel- und Funktions-Labels aus den Formular-Antworten |
| `main-image` | Merge auf `main` | Container-Image `next` mit dem neuesten Stand von `main`, etwa 3 Minuten |
| `labels` | Änderung an `.github/labels.yml` | Labels mit GitHub abgleichen (Probelauf bei Pull Requests) |

**Runner schonen.** Alle Workflows teilen sich 20 Runner für das ganze Konto, openPlan3D eingeschlossen, und oft werden viele Pull Requests gleichzeitig gepusht. Deshalb:

- Ein neuer Push bricht die noch laufenden Prüfungen des vorigen Pushs ab (`concurrency` mit `cancel-in-progress`).
- `scripts/ci-changes.sh` sagt `ci` und `security`, welche Bereiche ein Pull Request berührt. Ein Pull Request, der nur Doku ändert, überspringt Lint, Tests und die Browser-Prüfung; die Abhängigkeitsprüfung und der Container-Scan laufen nur, wenn sich Workflows, Manifeste oder der Inhalt des Images ändern. CodeQL läuft bei jedem Pull Request für jede Sprache, weil die Merge-Regel auf jedes Ergebnis wartet. Übersprungene Prüfungen zählen für die Pflichtprüfungen als bestanden. Pushes auf `main`, der wöchentliche Lauf und Läufe von Hand prüfen immer alles, eine fehlgeschlagene Erkennung ebenso.
- Die Browser-Prüfung (`Build and accessibility check`) läuft, sobald ein Pull Request bereit zur Prüfung ist, nicht bei jedem Push auf einen Entwurf. Pull Requests als Entwurf öffnen, solange sie sich noch ändern, und als bereit markieren, wenn sie fertig sind: Das startet die Browser-Prüfung, und ein Entwurf lässt sich ohne sie nicht mergen.
- Persona-Rundgänge und das Vorschau-Image laufen nur mit dem Label `preview`.

Dependabot aktualisiert wöchentlich und gruppiert npm-Abhängigkeiten, Actions, das Container-Basis-Image und Python-Werkzeuge; Sicherheitsupdates kommen sofort. Laufzeit-Updates erscheinen in den Release-Notizen („deps“), der Rest als Wartung. Wie alle Pull Requests des Blickwinkels Entwicklung dürfen Updates mit grüner CI ohne Warten gemergt werden. Actions laufen mit minimalen Rechten und sind auf Commit-Hashes gepinnt.

## Sicherheitsprozess

- **`SECURITY.md`:** Lücken werden vertraulich über GitHub Private Vulnerability Reporting gemeldet. Antwort binnen 7 Tagen, Fix kritischer Lücken binnen 30 Tagen *(Annahme)*. Unterstützt wird jeweils das neueste Release.
- **Automatisch:** Secret Scanning mit Push Protection, Dependabot Alerts und Security Updates, CodeQL, Dependency Review, Container-Scan mit Trivy, OpenSSF Scorecard; die Befunde sammeln sich im Repository unter *Security*.
- **Menschlich:** rückblickendes Sicherheits-Review vor jedem Minor-Release; ein Bedrohungsmodell liegt unter `docs/` und wird bei neuen Zugängen oder Schnittstellen aktualisiert.
- **Veröffentlichung:** GitHub Security Advisory, bei Bedarf mit CVE.
- **Konten:** Zwei-Faktor-Anmeldung Pflicht für alle mit Schreibrechten.

## Lizenz und Beiträge

- **Apache-2.0** (D18), wie beim Schwesterprojekt Ablago: freie Nutzung mit Patentklausel. Dateien `LICENSE` und `NOTICE`.
- Beiträge stehen unter derselben Lizenz, ohne zusätzliche Vereinbarung (kein CLA).
- `CONTRIBUTING.md` (auch auf Deutsch) und `CODE_OF_CONDUCT.md` (Contributor Covenant).
- Fremddaten wie OpenStreetMap (ODbL) und amtliche Geodaten werden erst beim Nutzer geladen, nicht im Repo verteilt; die Quellen werden in der Oberfläche genannt.

## Kommunikation

- **GitHub Issues** für Fehler und konkrete Wünsche, **GitHub Discussions** für Ideen, Fragen und Ankündigungen. Englisch ist Standard; eine deutschsprachige Kategorie ist willkommen.
- **Release-Notizen** auf Englisch und Deutsch, so geschrieben, dass Mara versteht, was sich für sie ändert.
- **Interne Abstimmung** zwischen Maintainer und Mitwirkendem auf Deutsch; jede Festlegung landet im Entscheidungslog.

## Betrieb beim Nutzer

- **Installation**, drei Wege für Bewohner: als Home-Assistant-Add-on mit einem Klick; als Docker-Container für Homey und andere Systeme auf eigenem Rechner, NAS oder Raspberry Pi; als Demo im Browser ohne Installation (nur Demo-Haus). Für Entwickler zusätzlich als npm-Paket (`npx domusvox`). Mara und Renate brauchen nie eine Kommandozeile. Technik und Datenhaltung: siehe [Architektur](05-architecture.md#technik-auslieferung-und-datenhaltung) (D35, D36). Das Tablet öffnet DomusVox Wall im Kiosk-Browser und wird per QR-Code gekoppelt.
- **Updates:** Das Setup zeigt an, wenn ein neues Release da ist; dabei wird nur die öffentliche Release-Liste abgefragt, und das lässt sich abschalten. Vor jedem Update entsteht automatisch eine Sicherung; Konfigurationen werden migriert, ein Rücksprung ist möglich. Keine Updates ohne Zustimmung *(Annahme)*.
- **Backups:** tägliche lokale Sicherung der Hausdaten (Modell, Zuordnungen, Rollen) mit sieben Fassungen; Export als eine verschlüsselte Datei, die auch für die Übergabe beim Auszug dient. API-Schlüssel und Tokens gehören nicht in den normalen Export.
- **Hilfe:** Ein Diagnose-Export entfernt persönliche Daten automatisch und kann an ein Issue gehängt werden.
- **Mindestausstattung:** Raspberry Pi 4 oder vergleichbar, Tablet mit aktuellem Browser *(Annahme)*.

## Tagging-Regel

Jedes Issue trägt die folgenden Labels und einen Meilenstein (D38). Die Labels sind als Code in `.github/labels.yml` festgelegt und werden per Workflow abgeglichen; geändert werden sie dort, nicht in der GitHub-Oberfläche.

| Gruppe | Labels | Regel |
| --- | --- | --- |
| Persona | `persona:mara`, `persona:renate`, `persona:ben`, `persona:lio`, `persona:greta`, `persona:pia`, `persona:viktor`, `persona:arne`, `persona:jonas`, `persona:selin`, `persona:klaus` | mindestens eins: für wen |
| Art | `type:feature`, `type:bug`, `type:docs`, `type:security`, `type:chore` | genau eins: welche Art von Arbeit |
| Umfang | `size:S` (bis etwa ein Tag), `size:M` (einige Tage), `size:L` (eine Woche oder mehr, besser aufteilen) | genau eins, bei der Sichtung |
| Schwere | `severity:critical`, `severity:high`, `severity:medium`, `severity:low` | nur bei Bugs und Sicherheitsthemen |
| Meilenstein | siehe [Meilensteine](#meilensteine) | genau einer, bei der Sichtung |
| Schicht | `layer:data`, `layer:integrations`, `layer:presentation`, `layer:operations` | empfohlen |
| Blickwinkel | `perspective:quality`, `perspective:security`, `perspective:development`, `perspective:accessibility`, `perspective:architect` | empfohlen: wer draufschauen soll |
| Funktion | `feature:F1` bis `feature:F28` | empfohlen: Verweis auf [Funktionen](03-features.md) |

Neue Issues kommen mit `status:triage` an. Ein Workflow liest die Antworten des Issue-Formulars und setzt Persona-, Schicht-, Blickwinkel- und Funktions-Labels automatisch. Bei der Sichtung ergänzt der Maintainer Art, Umfang, Schwere und Meilenstein und entfernt `status:triage`.

## Meilensteine

Wir planen nach Zielen, nicht nach Versionsnummern (D39). Die Ziele folgen dem Weg, wie ein Zuhause erfasst wird: erst das Gebäude über die Adresse, dann die Räume, dann die Geräte (D44). Ein Meilenstein beschreibt, was eine Persona kann, sobald er erreicht ist. Versionen zählen mit jedem Release automatisch hoch, ein Meilenstein kann also mehrere Releases umfassen.

| Meilenstein | Ziel | Personas im Fokus |
| --- | --- | --- |
| First look (Erster Blick) | Das Demo-Haus läuft im Browser und lässt sich am Flur-Tablet anfassen: Flur-Ansicht, barrierefreie Listenansicht, Englisch und Deutsch, Start mit einem Befehl, Prüfungen in der CI | Mara, Jonas, Pia |
| Start from the address (Einstieg über die Adresse) | Nächstes Ziel. Das Onboarding beginnt mit der Adresse: Gebäudeumriss, Ausrichtung, Höhe und Flurstück aus öffentlichen Daten, eigene Wohnung im Gebäude markieren | Renate, Jonas, Ben |
| My rooms (Meine Räume) | Die Wohnung bekommt ihre Räume: Raumscans vom Handy zu einem Grundriss zusammensetzen, auf einem Grundrissbild zeichnen, einzelnen Raum neu scannen | Renate, Ben |
| My home (Mein Haus) | Der Zwilling zeigt den Live-Zustand des echten Hauses: Smart-Home-Anbindungen (zuerst Homey, D43) ordnen ihre Geräte den vorhandenen Räumen zu, Kopplung und Rollen, Betrieb auf einem NAS | Ben, Mara |
| später | Hinweise und Signale, Energie, Ablago, Sprachassistenten, 3D-Ansicht, weitere Systeme und Sprachen | alle |

Neue Meilensteine kommen dazu, wenn das vorige Ziel in Sicht ist.

## Offen

- [x] Lizenz: Apache-2.0 (D18).
- [x] Merge-Regel: Der Blickwinkel Entwicklung darf eigene Pull Requests ohne Session- oder Claude-Links mergen (D37).
- [x] Release-Rhythmus: Kanäle next (nächtlich), beta (wöchentlich), latest (nach 7 Tagen), D42.
- [x] Datenhaltung als Dateien plus SQLite hinter einer Storage-Schnittstelle (D36).
- [x] Keine Versions-Roadmap, Versionen zählen automatisch hoch (D39).
- [ ] DCO-Sign-off für jeden Commit, oder zum Start weglassen?
- [ ] Chat-Kanal neben GitHub Discussions (z. B. Matrix), jetzt oder später?
- [ ] Domain für DomusVox registrieren; Markenanmeldung erst bei Bedarf.
- [ ] Hosting der Demo und Ort für lange Testläufe.
- [ ] Ziel-Tablet und Bildschirmgröße.
