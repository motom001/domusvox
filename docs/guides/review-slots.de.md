# Feste Prüftermine

Änderungen werden gemergt, sobald ihre Prüfungen grün sind; der Maintainer probiert nicht jede aus. Stattdessen gibt es zwei feste Termine pro Woche zu je etwa 20 Minuten, mit allem gesammelt in einer Liste. Fehler, die durchrutschen, sind eingeplant und werden nach dem Termin behoben. Die Persona-Klickpfade fangen die meisten vorher ab (siehe [Änderungen sehen, ohne sie auszuprobieren](journeys.md)).

## Wann

**Montag und Donnerstag, 19:30 Uhr (Berlin), etwa 20 Minuten.** Eine Stunde vorher öffnet der Workflow **Review list** ein Issue `Review <Datum>` mit dem Label `review`, dem Maintainer zugewiesen. Die vorige Liste wird geschlossen. Eine Liste lässt sich auch jederzeit öffnen: Actions → Review list → Run workflow.

## Was die Liste enthält

1. **Seit dem letzten Termin gemergt**, jeweils mit dem, was sich auf dem Bildschirm geändert hat (aus dem Kommentar der Persona-Klickpfade).
2. **Offene Pull Requests**, ebenso.
3. **Wartende Entscheidungen**: jedes Issue mit `status:needs-decision`.
4. **Persona-Klickpfade auf main**: der letzte Lauf mit seinen Bildern und das Image zum Ausprobieren (`ghcr.io/motom001/domusvox:next`).

## Die 20 Minuten

| Minuten | Was |
| --- | --- |
| 0–10 | Gemergte und offene Pull Requests durchgehen. Nur die Bilder unter **Changed** im Klickpfad-Kommentar ansehen. Abhaken, was passt. |
| 10–15 | Wartende Entscheidungen beantworten. Ein Satz im Issue reicht. |
| 15–20 | Optional: DomusVox auf dem NAS (`:next`, nach jedem Merge aktualisiert) und am Flur-Tablet öffnen und eine Sache ausprobieren, die Bilder nicht zeigen können (Berührung, Tempo, Ton). |

Was falsch aussieht, kommt als Kommentar in den Pull Request oder als neues Issue. Behoben wird nach dem Termin, nicht währenddessen.

## Für Mitwirkende (und Claude)

- Kleinigkeiten selbst entscheiden und im Pull Request sagen; eine Frage, die das Ziel ändert, mit `status:needs-decision` markieren, statt zu warten.
- Pull Requests klein halten, damit jeder Klickpfad-Kommentar eine Sache zeigt.
- Bricht ein Klickpfad, weil sich eine Seite absichtlich geändert hat, den Klickpfad im selben Pull Request anpassen.
