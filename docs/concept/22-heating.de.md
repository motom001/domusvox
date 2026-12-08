# Heizung

Das Haus weiß, was jeden Raum warm macht und wie es zusammenhängt: Wärmeerzeuger, Heizkreis, Verteiler und Heizschleife bis zum Heizkörper oder zum beheizten Boden. Leitfrage: Das Bad bleibt kalt, und Ben will die richtige Schleife am Verteiler finden, ohne jedes Ventil aufzudrehen; Mara will nur einen Satz je Raum (#477, #478).

## Was das Haus weiß

| Teil | Enthält | IFC |
| --- | --- | --- |
| **Wärmeerzeuger** | Art, Raum, das im Plan platzierte Element, Leistung (kW); Öfen und Kessel: Verbrennungsluft aus dem Raum oder von außen; Öfen: Wassertasche und was sie speist | `IfcBoiler` WATER, `IfcHeatExchanger` PLATE (Fernwärme), `IfcUnitaryEquipment` (Wärmepumpe), `IfcSpaceHeater` (Ofen, Kamin) |
| **Heizkreis** | Wärmeerzeuger, direkt oder gemischt, Auslegungs-Vor- und -Rücklauftemperatur, Heizkörper, die er ohne Verteiler speist | `IfcDistributionCircuit` HEATING |
| **Verteiler** | Heizkreis, Raum, Element im Plan, nummerierte Abgänge: was jede Schleife heizt, ihre Länge, der Stellantrieb darauf, später der Soll-Durchfluss | `IfcPipeFitting` JUNCTION |
| **Heizfläche** | Raum, Boden, Wand oder Decke, der beheizte Teil des Raums (ganzer Raum, wenn nicht gezeichnet), Verlegeabstand | `IfcSpaceHeater` |
| **Schornstein** | Name, Raum, wirksame Höhe (m), Innendurchmesser des Zugs (cm), Anzahl der Züge; brennende Wärmeerzeuger nennen ihren Schornstein (`chimneyId`) | `IfcChimney` |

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

## Grober hydraulischer Abgleich

Die Ansicht Heizung schätzt, was jeder Raum braucht und wie viel Wasser jede Schleife und jeder Heizkörper bekommen sollte (#480), immer überschrieben mit „grobe Schätzung“. Es ist das vereinfachte Verfahren A: Fläche × Heizlast je m² nach Baujahr oder letzter Dämmung (vor 1977 120, 1977–1994 90, 1995–2001 65, 2002–2015 50, ab 2016 35, Passivhaus 15 W/m² bei 20 °C innen und −12 °C außen), umgerechnet auf die Raumtemperatur (Bad 24 °C, Flur und Abstellraum 15 °C, Hauswirtschaftsraum 18 °C, sonst 20 °C) und die Auslegungs-Außentemperatur des Orts. Das Haus speichert nur diese beiden Annahmen in `heating.design`; fehlen sie, folgt der Stand dem Baujahr (`building.built`, die damals geltende Wärmeschutzverordnung), sonst gelten Standardwerte, und die Ansicht sagt das.

- Flächenheizungen übernehmen die Last des Raums zuerst, bis etwa 100 W/m² (Boden), 120 (Wand) und 70 (Decke); Heizkörper teilen sich den Rest, ein Infrarot-Paneel nimmt seinen Anteil ohne Wasser. Reicht eine Fläche allein nicht, kommt ein ruhiger Hinweis.
- Schleifen einer Fläche teilen nach Länge; Durchfluss in l/min = W ÷ (69,8 × Spreizung), Spreizung = Vorlauf − Rücklauf des Heizkreises (ohne Angabe 7 K bei Flächen, 10 K bei Heizkörpern).
- Heizkörper bekommen l/h und den kv-Wert bei 10 kPa am Ventil; die Voreinstellung steht in der Tabelle des Ventilherstellers.
- Der Wärmeerzeuger wird gegen die Summe seiner Heizkreise geprüft; ein Ofen im Raum zählt nicht mit.
- Druckverlust jeder Schleife (#567): Darcy–Weisbach mit Wasser bei etwa 35 °C, laminar 64/Re oder Blasius, 10 % für Bögen, Ventile und Durchflussmesser nicht mitgerechnet; der Durchfluss ist der am Messer eingestellte, sonst der berechnete. Die Schleife mit dem höchsten Verlust bestimmt die Pumpeneinstellung; über 25 kPa oder bei einer Schleife, die länger ist als für ihr Rohr üblich (14×2 80 m, 16×2 100 m, 17×2 120 m, 20×2 150 m), kommt ein ruhiger Hinweis. Das Rohr steht am Verteiler (`pipe`, ohne Angabe 16×2). Die Prüfung gezeichneter Schleifenwege und Verlegevorschläge folgen später.
- „Durchflüsse an den Verteiler übernehmen“ speichert die Werte in `outlets[].flow`, wie an den Durchflussmessern eingestellt.

Eine vollständige Heizlastberechnung (DIN EN 12831, Verfahren B) bleibt Sache des Heizungsbauers.

## Schornsteine

Ein Schornstein wird mit dem gespeichert, was an ihm hängt (#569), damit Ben es vor dem Besuch des Schornsteinfegers weiß und Viktor sieht, welche Wohnungen sich einen teilen. DomusVox rechnet den Schornstein nicht nach (EN 13384: Zug, Abgastemperatur, Kondensation); das bleibt Sache des Schornsteinfegers. Es weist ruhig darauf hin, wenn mehr Öfen und Kessel angeschlossen sind, als der Schornstein Züge hat (Mehrfachbelegung, die nur der Schornsteinfeger freigeben kann), und, sobald das Haus einen Schornstein kennt, wenn ein Ofen oder Kamin noch keinen Schornstein nennt. Kehrtermine und Freigaben gehören ins Haus-Gedächtnis.

## Bereit für eine Wärmepumpe?

Unter dem Abgleich prüft die Ansicht Heizung für jeden Raum, ob Heizkörper und Flächenheizung bei niedrigerer Vorlauftemperatur noch genug Wärme geben (#566), wieder überschrieben mit „grobe Schätzung“. Mara liest einen Satz je Raum („Arbeitszimmer: warm genug bis hinunter zu 45 °C Vorlauf“) und einen für das Haus; Ben liest die Tabelle mit der Wärme bei 55, 45 und 35 °C. Der Raum mit der höchsten nötigen Vorlauftemperatur bestimmt sie für das ganze Haus, und in einem Raum, der mehr als 45 °C braucht, wird der Heizkörper mit der kleinsten Leistung als der zuerst zu tauschende genannt.

- Eine Wärmepumpe läuft mit kleiner Spreizung; angenommen sind 5 K zwischen Vor- und Rücklauf.
- Die Normleistung eines Heizkörpers bei 75/65/20 °C ist der Herstellerwert, wo eingetragen, sonst aus Typ und Größe geschätzt: übliche Katalogwerte je Meter bei 600 mm Höhe (Typ 10 etwa 650, 11 etwa 1040, 21 etwa 1350, 22 etwa 1680, 33 etwa 2400 W), umgerechnet mit (Höhe / 0,6)^0,8. Fehlt der Typ, gilt Typ 22, beim Handtuchheizkörper Typ 10.
- Leistung bei anderer Vorlauftemperatur nach dem Exponentenverfahren der EN 442: Normleistung × (ΔT / 49,8 K)^1,3, ΔT die logarithmische Übertemperatur zwischen Wasser und Raum.
- Eine Flächenheizung gibt etwa K × (mittlere Wassertemperatur − Raumtemperatur) je m², K etwa 6,2 W/(m²·K) bei 10 cm Verlegeabstand, 5,6 bei 15 cm und 4,9 bei 20 cm (EN 1264, Fliesen oder dünner Belag), bis zur Grenze oben.
- Typ und Normleistung je Heizkörper stehen in `heating.design.radiators`, nach der Id des Heizkörpers im Plan.

Anlagenvolumen und kleinste Leistung der Wärmepumpe (Modulation) folgen später.

## Thermostate und Stellantriebe

Thermostatköpfe und Raumthermostate sind Geräte der Art `thermostat` (Matter Thermostat: LocalTemperature, die eingestellte Temperatur, PIHeatingDemand als Wärmebedarf); Stellantriebe am Verteiler sind Geräte der Art `valve` (Matter Water Valve: offen oder zu). Homey (`target_temperature`, Klasse `valve`) und Home Assistant (`climate.*`, `valve.*`) bilden darauf ab. Ein Thermostat sitzt an seinem Heizkörper, ein Stellantrieb am Verteiler, und der Abgang nennt seinen Stellantrieb (`actuatorId`). In der Flurliste lässt sich ein Thermostat um ein halbes Grad wärmer oder kälter stellen; Temperaturen und Stellungen bleiben Zustand und werden nie gespeichert (#479).

## Später

Vor- und Rücklauftemperatur je Heizkreis aus Temperaturfühlern an den Rohren.

## IFCX-Folie

Die Folie `heating` enthält Wärmeerzeuger und Verteiler als Kinder ihres Raums, Heizkreise als Kinder ihres Wärmeerzeugers und Heizflächen in ihrem Raum, jeweils mit dem DomusVox-eigenen Wert in `domusvox::heating` und den Verknüpfungen in `domusvox::feeds`, damit sie unverändert zurückkommen. Schornsteine sind Kinder ihres Raums als `IfcChimney`.
