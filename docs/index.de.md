# DomusVox

**Häuser sprechen Menschensprache.** Jeder Mensch, überall, kann den Ort lesen, verstehen und gestalten, an dem er lebt.

DomusVox ist ein quelloffener digitaler Zwilling des Zuhauses, angezeigt auf einem Tablet im Flur: Wer vorbeigeht, weiß in drei Sekunden, ob alles in Ordnung ist. Er läuft lokal, verbindet sich mit der Smart-Home-Plattform, die schon da ist, und richtet sich aus der Adresse, öffentlichen Gebäudedaten und einem Handy-Scan fast von selbst ein.

!!! note "Frühe Phase"
    DomusVox ist in der Konzeptphase. Es gibt noch keine Software zum Installieren. Diese Website sammelt das Konzept; das Handbuch folgt mit dem ersten Release.

## Konzept

| Teil | Inhalt |
| --- | --- |
| [1 Überblick](concept/01-overview.md) | Zielbild, Vision, Mission, Alleinstellung, Abgrenzung |
| [2 Personas und Anwendungsfälle](concept/02-personas-use-cases.md) | neun fiktive Personas, priorisierte Anwendungsfälle, Szenen |
| [3 Funktionen](concept/03-features.md) | Funktionen je Anwendungsfall, Kern oder Paket, Release |
| [4 Onboarding und Benutzerführung](concept/04-onboarding.md) | geführter Einstieg von der Adresse zum laufenden Tablet |
| [5 Architektur](concept/05-architecture.md) | drei Schichten, Kern und Pakete, Ebenen, Rollen, Datenquellen |
| [6 Marktanalyse](concept/06-market-analysis.md) | Alternativen und Alleinstellungsmerkmale |
| [7 Leitlinien](concept/07-guidelines.md) | Usability, Barrierefreiheit, Datenschutz und Sicherheit, Sprache |
| [8 Betriebsmodell und Roadmap](concept/08-operations-roadmap.md) | Rollen, GitHub-Abläufe, Dokumentation, Roadmap |
| [9 Entscheidungslog](concept/09-decision-log.md) | alle Festlegungen mit Begründung |
| [10 Bedienelemente](concept/10-interaction.md) | die Bedienelemente aller Oberflächen und wie sie sich verhalten |

## Datenschutz zuerst

DomusVox veröffentlicht niemals personenbezogene Daten. Adresse, Grundriss, Scans und Tokens bleiben im Heimnetz. Dieses Repo enthält nur das fiktive Demo-Haus, und jeder Pull Request wird auf Secrets und personenbezogene Daten geprüft.
