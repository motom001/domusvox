# Heizung

Das Haus weiß, was jeden Raum warm macht und wie es zusammenhängt: Wärmeerzeuger, Heizkreis, Verteiler und Heizschleife bis zum Heizkörper oder zum beheizten Boden. Leitfrage: Das Bad bleibt kalt, und Ben will die richtige Schleife am Verteiler finden, ohne jedes Ventil aufzudrehen; Mara will nur einen Satz je Raum (#477, #478).

## Was das Haus weiß

| Teil | Enthält | IFC |
| --- | --- | --- |
| **Wärmeerzeuger** | Art, Raum, das im Plan platzierte Element, Leistung (kW); Öfen und Kessel: Verbrennungsluft aus dem Raum oder von außen; Öfen: Wassertasche und was sie speist | `IfcBoiler` WATER, `IfcHeatExchanger` PLATE (Fernwärme), `IfcUnitaryEquipment` (Wärmepumpe), `IfcSpaceHeater` (Ofen, Kamin) |
| **Heizkreis** | Wärmeerzeuger, direkt oder gemischt, Auslegungs-Vor- und -Rücklauftemperatur, Heizkörper, die er ohne Verteiler speist | `IfcDistributionCircuit` HEATING |
| **Verteiler** | Heizkreis, Raum, Element im Plan, nummerierte Abgänge: was jede Schleife heizt, ihre Länge, der Stellantrieb darauf, später der Soll-Durchfluss | `IfcPipeFitting` JUNCTION |
| **Heizfläche** | Raum, Boden, Wand oder Decke, der beheizte Teil des Raums (ganzer Raum, wenn nicht gezeichnet), Verlegeabstand | `IfcSpaceHeater` |

| Wärmeerzeuger | Englisch |
| --- | --- |
| Gastherme | gas boiler |
| Ölkessel, Pelletkessel | oil boiler, pellet boiler |
| Wärmepumpe (Luft, Erde) | heat pump (air, ground) |
| Fernwärme | district heating |
| Kaminofen, Kamin | wood stove, fireplace |
| elektrisch | electric |

Heizkörper, Badheizkörper und Infrarotheizungen sind im Plan platzierte Elemente (Registry `building_services`); die Heizung verweist nur auf sie. Profil- und Planheizkörper sind dasselbe Element mit der Option *glatte Front*; auch der smarte Thermostat am Heizkörper ist eine Option und kein eigenes Element. Fußboden-, Wand- und Deckenheizung sind keine Elemente, sondern eine Fläche im Raum.

## Verbindung und Verlauf

Die Verknüpfungen der Heizung sind die Stufe Verbindung aus [Kapitel 18](18-connections-routes.md), alle von der Art `feeds` (Brick): Wärmeerzeuger → Heizkreis → Verteiler → Ziel der Schleife, ein Heizkreis direkt zu seinen Heizkörpern, die Wassertasche eines Ofens zum Wärmeerzeuger, den sie speist. Die Abgangsnummer ist der Anschluss am Verteiler, eine Schleife heißt also „Verteiler Erdgeschoss · 3 → Küche“. Wo die Rohre laufen, ist die Stufe Verlauf: Leitungen der Art `heating` im Plan.

## Getrennt: was sich minütlich ändert

Raum- und Vorlauftemperaturen, Sollwerte und Ventilstellungen sind Zustand aus dem Smart Home und werden nie gespeichert. Thermostate und Stellantriebe sind Geräte des Smart Home in den Worten von Matter (Thermostat, Water Valve, Heat Pump, #479); ein Abgang nennt nur seinen Stellantrieb. Raumtemperatur und Feuchte teilt sich die Heizung mit dem Thema Lüftung.

## Lüftung

Ein Ofen, der seine Verbrennungsluft aus dem Raum nimmt, ist in der Heizungsansicht ein ruhiger Hinweis; zusammen mit Dunstabzug oder Abluftlüfter im selben Luftverbund ist er eine Warnung des Themas Lüftung, das `combustionAir` liest. Kanal und Außenluftgitter sind Elemente des Themas Lüftung; die Option *Verbrennungsluft von außen* am Kaminofen zeigt es in 3D.

## Später

Vor- und Rücklauftemperatur je Heizkreis aus dem Smart Home (#479) und ein grober hydraulischer Abgleich mit Soll-Durchfluss je Abgang und Voreinstellung je Heizkörperventil (#480), immer als Schätzung gekennzeichnet.

## IFCX-Folie

Die Folie `heating` enthält Wärmeerzeuger und Verteiler als Kinder ihres Raums, Heizkreise als Kinder ihres Wärmeerzeugers und Heizflächen in ihrem Raum, jeweils mit dem DomusVox-eigenen Wert in `domusvox::heating` und den Verknüpfungen in `domusvox::feeds`, damit sie unverändert zurückkommen.
