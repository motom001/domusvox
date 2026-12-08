# Der Sicherungskasten

Der Sicherungskasten wird so gezeigt, wie er an der Wand hängt, und dort bearbeitet: FI-Schutzschalter, LS-Schalter und die anderen Bauteile werden in seine Reihen gezogen, benannt und bekommen, was sie versorgen. Leitfrage: Mara steht vor dem offenen Kasten, weil die Küche keinen Strom hat, und findet den richtigen Schalter ohne Handbuch; Ben trägt seinen Kasten einmal in einer Viertelstunde ein (#440, baut auf #202 auf).

## Was der Kasten weiß

| Teil | Enthält | IFC |
| --- | --- | --- |
| **Verteiler** | Name, Raum, der im Grundriss platzierte Kasten, Reihen auf Hutschiene mit ihren Teilungseinheiten (TE), wie die Bezeichnungen gezählt werden, das Bauteil, das ihn speist (Zählerschrank → Unterverteilung) | `IfcElectricDistributionBoard` (`DISTRIBUTIONBOARD`) |
| **Bauteil** | Reihe, Platz, Breite, Art, Bezeichnung, wofür, Nennstrom, Auslösecharakteristik, Polzahl, Fehlerstrom und FI-Typ, das vorgeschaltete Bauteil | `IfcProtectiveDevice`, `IfcSwitchingDevice`, … siehe unten |
| **Stromkreis** | Name, der schützende Schalter, das Kabel (Adern × Querschnitt, Typ, Länge) und was er versorgt | `IfcDistributionCircuit` (`ELECTRICAL`) |
| **Schalter → Lampen** | welche Lampen ein Schalter schaltet | Brick `controls` |

Der Nennstrom steht in der Standard-Eigenschaft `NominalCurrent`. Der Rest bleibt im eigenen DomusVox-Attribut, bis die IFC-Property-Sets dafür (`Pset_ProtectiveDeviceTypeCircuitBreaker`, `…ResidualCurrentCircuitBreaker`) in IFCX feststehen.

| Art | Englisch | IFC-Klasse und Typ |
| --- | --- | --- |
| Hauptschalter | main switch | `IfcSwitchingDevice` `SWITCHDISCONNECTOR` |
| FI-Schutzschalter | RCD | `IfcProtectiveDevice` `RESIDUALCURRENTSWITCH` |
| LS-Schalter | circuit breaker | `IfcProtectiveDevice` `CIRCUITBREAKER` |
| FI/LS-Schalter | RCBO | `IfcProtectiveDevice` `RESIDUALCURRENTCIRCUITBREAKER` |
| Brandschutzschalter (AFDD) | arc fault device | `IfcProtectiveDevice` `ANTI_ARCING_DEVICE` |
| Überspannungsschutz | surge protection | `IfcProtectiveDevice` `VARISTOR` |
| Schmelzsicherung | fuse | `IfcProtectiveDevice` `FUSEDISCONNECTOR` |
| Stromstoßschalter, Treppenlichtautomat | impulse relay, staircase timer | `IfcSwitchingDevice` `USERDEFINED` |
| Schütz | contactor | `IfcSwitchingDevice` `CONTACTOR` |
| Klingeltrafo | bell transformer | `IfcTransformer` `VOLTAGE` |
| Zähler | meter | `IfcFlowMeter` `ENERGYMETER` |
| Aktor (KNX, Shelly …) | actuator | `IfcActuator` `ELECTRICACTUATOR` |
| Blindabdeckung | blank | `IfcDiscreteAccessory` |

## Bezeichnungen

Die meisten Kästen haben ein Klebeschild. DomusVox zählt die Bezeichnungen so wie das Schild, einmal je Verteiler gewählt:

- **durchgehend**: F1, F2, … über alle Reihen, von oben links (Vorsatz änderbar, z. B. Q);
- **je Reihe**: 1.1, 1.2, … 2.1;
- **frei**: nur, was eingetippt wird.

Die eigene Bezeichnung eines Bauteils gewinnt immer. Blindabdeckungen bekommen keine Nummer.

## Verbindungen

Die Verbindungen heißen wie in Brick und ASHRAE 223P: **feeds** (speist) läuft von der Zuleitung des Verteilers zum FI, vom FI zu seinen LS-Schaltern, vom LS-Schalter zu seinem Stromkreis und vom Stromkreis zu Räumen, Steckdosen, Lampen und Geräten; **controls** (schaltet) läuft vom Schalter zu seinen Lampen. Ein Stromkreis darf einen ganzen Raum versorgen („Küche Steckdosen“), wenn die Steckdosen nicht eingezeichnet sind; ein direkt genanntes Teil gewinnt vor seinem Raum.

Steckdosen, Schalter und Lampen sind das, was der Grundriss schon hat: das Elektro-Paket und die openPlan3D-Symbole (`electrical:socket`, `electrical:light_switch`, …), der Kasten selbst ist `building_services:fuse_box`. Für den Kasten wird nichts neu erfunden.

**Nichts wird geraten.** Eine unbekannte Zuordnung bleibt leer. Verbindungen zu Teilen, die es nicht mehr gibt (ein neu eingelesenes Gerät), werden übersprungen und aufgeräumt, nie als Fehler gezeigt.

## Speicherung

Der Kasten gehört zum Hausmodell (`House.electrical`) und hat als eigene IFCX-Folie `electrical` seine Versionen (D57): Der Verteiler hängt in seinem Raum, Bauteile und Stromkreise im Verteiler. Fotos vom Kasten und Prüfprotokolle (E-Check) sind Einträge des Hausgedächtnisses am Verteiler (D60), kein zweiter Speicher.

## Bearbeiten

Der Editor zeigt die Reihen als Hutschiene mit Teilungseinheiten. Ein Bauteil wird aus der Auswahl in eine Reihe gezogen oder im Kasten verschoben; mit dem Finger (Flur-Tablet, Handy), mit der Maus oder ganz ohne Ziehen: Bauteil antippen, freien Platz antippen, oder per Tastatur. Wo es nicht passt, bleibt der Platz ruhig und sagt, warum.

Auf einem breiten Bildschirm hat der Editor drei Spalten: links die Kästen des Zuhauses und die Teile, in der Mitte der Kasten, rechts direkt daneben das gewählte Teil mit seinen Werten; schmaler kommt das gewählte Teil direkt unter den Kasten. Ein Teil **hängt an** einem anderen, das näher an der Einspeisung sitzt (Hauptschalter, dann FI, dann LS); das lässt sich am Teil eintragen oder umgekehrt am FI oder LS unter „Was hängt daran?“, und der Kasten umrandet, was zusammengehört. N/PE-Klemmen hängen nur an einem FI, weil der Neutralleiter durch ihn läuft; eine Blindabdeckung hängt an nichts.

Rechtsklick, langes Drücken oder die Kontextmenü-Taste öffnen ein Menü direkt am Teil: Bearbeiten, Verschieben, Duplizieren, Wählen, was daran hängt, Was wird stromlos?, Herausnehmen. „Was wird stromlos?“ nennt die Stromkreise, die ohne Strom sind, wenn das Teil aus ist, und umrandet jedes Teil, das mit ausgeht. „Wählen, was daran hängt“ macht den Kasten zur Auswahl: Jedes Antippen hängt ein Teil an den FI oder LS oder nimmt es wieder ab, und die Antwort steht direkt neben dem Kasten. Ein Teil, das verdächtig aussieht, trägt im Kasten ein kleines „!“, und seine Seite sagt warum: LS ohne FI davor, FI hinter FI, ein Kabel, das für den LS zu dünn wirkt, oder ein hoher Spannungsfall. Das sind Hinweise zum Prüfen, kein Urteil.

Jeder Hinweis zur Installation sagt klar: Das ersetzt keine Elektrofachkraft; Arbeiten am Stromnetz nur durch Fachleute.

## Später

- im Editor gezeichnete Leitungen (Leitungen, openPlan3D-Fork #83) mit ihrem Stromkreis verbinden, siehe [Verbindungen und Verläufe](18-connections-routes.md);
- „Sicherung 7 ist vielleicht herausgesprungen“, wenn alle Geräte eines Stromkreises zugleich offline gehen (#202);
- Änderungen als Variante mit Hinweisen planen (#330).
