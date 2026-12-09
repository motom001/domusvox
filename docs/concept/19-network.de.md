# Das Heimnetz

Router, Switches und Accesspoints werden im Grundriss platziert wie jedes andere Element; das Haus kennt ihre WLAN-Funkteile und weiß, welcher Port mit welchem verbunden ist. Leitfrage: Bei Mara bricht im Wohnzimmer das WLAN ab, und Ben will sehen, warum, und wo ein zweiter Accesspoint helfen würde, bevor er einen kauft (#467).

## Was das Haus weiß

| Teil | Enthält | IFC |
| --- | --- | --- |
| **Gerät** | Name, Rolle, Raum, das im Grundriss platzierte Element, Position und Höhe, seine Funkteile, das System, aus dem es gelesen wurde | `IfcCommunicationsAppliance` mit vordefiniertem Typ (unten) |
| **Funkteil** | Band (2,4, 5 oder 6 GHz), Kanal, Breite, Sendeleistung (dBm) | keins; eigenes Attribut von DomusVox |
| **Verbindung** | beide Enden (Gerät und Port), Medium (Kabel, Mesh, Powerline), Geschwindigkeit, PoE | `IfcCableSegment` für ein Kabel; Brick `connectsTo` nennt beide Enden |

| Rolle | Englisch | Vordefinierter Typ |
| --- | --- | --- |
| Router | router | `ROUTER` |
| Switch | switch | `NETWORKHUB` |
| Accesspoint | access point | `NETWORKAPPLIANCE` |
| Repeater | repeater | `REPEATER` |
| NAS | NAS | `COMPUTER` |
| anderes | other | `NOTDEFINED` |

Die Elemente selbst gibt es in der Registry schon: Accesspoint, Netzwerk-Switch und NAS in `building_services`, die Netzwerkdose in `electrical`. Im Grundriss gezeichnete Kabel sind die Leitungen des Forks mit der Art `network`.

## Im Plan gestellt

Ein Stück, das im Grundriss-Editor gestellt wird und ein bekanntes Netzwerk-Element ist (Router, Accesspoint, Switch, NAS, DECT-Basis und -Repeater, Telefone, Fax, Netzwerk- und Telefondosen aus den offiziellen Paketen), zählt sofort als Netzwerkgerät, mit Rolle und Funk aus dem Element (#609, `placedNetworkDevices`). Es wird nicht doppelt gespeichert: Erst wenn etwas daran geändert wird (ein Kanal, eine Verbindung), wird es in `network` behalten, angehängt an das Stück. Die IFCX-Folie und das Lesen aus FRITZ!Box, Omada und UniFi arbeiten mit dem Behaltenen.

## Getrennt gehalten: was sich minütlich ändert

Was das Haus behält, wird mit ihm versioniert: Geräte, Funkteile wie eingestellt, Verbindungen. Ob ein Gerät online ist, wie viele Geräte angemeldet sind und welchen Kanal ein Funkteil selbst gewählt hat, ist Zustand aus dem System, das das Netz betreibt, und wird nie gespeichert. Namen und MAC-Adressen angemeldeter Geräte werden weder gespeichert noch gezeigt, nur ihre Anzahl.

## Verbindung und Verlauf

Eine Verbindung ist die Stufe „Verbindung“ aus [Kapitel 18](18-connections-routes.md): A ist mit B verbunden, egal wo das Kabel läuft. Verbindungen erscheinen in der gemeinsamen Sicht aller Verbindungen mit der Art `network`. Wo das Kabel läuft, ist die Stufe „Verlauf“: eine Leitung der Art `network` im Grundriss, die ihre Verbindung nennt.

## Führende Systeme

FRITZ!Box (TR-064, nur im Heimnetz), TP-Link Omada (Open API des Controllers) und UniFi (API-Schlüssel) kennen Kanäle, Ports und welches Gerät wo hängt. DomusVox liest sie, schreibt nie: Was von dort kommt, ist in DomusVox gesperrt und mit seiner Herkunft beschriftet; geändert wird dort. Jedes ist ein eigenes Paket auf dem Server daheim (D9, D64), weil die Smart-Home-Zentralen (Homey, Home Assistant) Anwesenheit weitergeben, aber weder Topologie noch Funkkanäle.

Jedes Paket macht aus seiner Antwort eine Lesung (Geräte mit Rolle und Funk, Verbindungen zwischen ihnen, Anzahl der Clients je Gerät), und der Kern führt sie zusammen (`network-sync.ts`): Geräte und Verbindungen werden über `source` wiedererkannt, ein neues Gerät kommt ohne Platz an und wird im Grundriss hingestellt, Platz, Raum und Höhe bleiben, von Hand gezogene Verbindungen bleiben, und ein Gerät, das das System nicht mehr meldet, wird genannt, nicht gelöscht. Clients werden nur gezählt; Namen und Adressen verwirft schon das Paket, bevor etwas gespeichert wird.

Die FRITZ!Box (`domusvox-fritzbox`, #522) liefert ihre Mesh-Liste: Hosts:1 `X_AVM-DE_GetMeshListPath` über TR-064 mit Digest-Anmeldung, dann eine JSON-Datei. Der Mesh-Master ist der Router, ein per Kabel erreichtes Mesh-Gerät ein Accesspoint, eines über WLAN oder Powerline ein Repeater; seine Schnittstellen `AP:2G`/`AP:5G`/`AP:6G` sind die Funkteile mit ihrem aktuellen Kanal.

Die FRITZ!Box nennt auch ihre DECT-Liste (`X_AVM-DE_Dect:1`, #531): jedes angemeldete Mobilteil wird ein Telefon, das über DECT an der Basis hängt, ein DECT-Repeater ein Repeater mit DECT-Funk. Die Basis ist der Mesh-Master oder, mit `FRITZBOX_READ=dect`, die FRITZ!Box als eigene DECT-Basis. Behalten werden nur Name und Art, nicht ob ein Mobilteil gerade an ist.

Omada (`domusvox-omada`, #525) wird über die Open API des Controllers mit Client-Zugangsdaten gelesen: Token, Standort, Geräte (gateway → Router, switch, ap → Accesspoint; MAC als externe Kennung; Uplink-Gerät und Port; Anzahl der Clients), dann je Accesspoint die Funkteile (aktueller Kanal, Breite, Leistung). UniFi (`domusvox-unifi`, #525) wird über die Network-Integrations-API mit API-Schlüssel (`X-API-KEY`) gelesen: Standorte, Geräte und je Gerät die Einzelheiten (Uplink-Gerät, Funkteile nach GHz mit Kanal und Breite; Konsolen und Gateways sind nach Modell der Router). UniFi nennt keinen Uplink-Port und keine Clients je Gerät, beides bleibt leer.

Auf dem Server daheim wird jedes System über seine Umgebung eingerichtet, die Geheimnisse bleiben dort, und die Werkbank-Ansicht Netzwerk bietet für jedes eingerichtete „Aus … lesen“ an (`POST /api/network/<id>/read`, braucht ein Gerät, das einrichten darf): FRITZ!Box mit `FRITZBOX_PASSWORD` (oder `_FILE`), `FRITZBOX_USER`, `FRITZBOX_ADDRESS` (Standard `http://fritz.box:49000`) und `FRITZBOX_READ` (`all`, der Standard, oder `dect` für eine FRITZ!Box, die nur Modem und DECT-Basis ist, während Omada oder UniFi das Netz führt); Omada mit `OMADA_ADDRESS`, `OMADA_ID`, `OMADA_CLIENT_ID`, `OMADA_CLIENT_SECRET` (oder `_FILE`) und `OMADA_SITE`; UniFi mit `UNIFI_ADDRESS`, `UNIFI_API_KEY` (oder `_FILE`) und `UNIFI_SITE`. Einem Controller oder einer Konsole mit eigenem Zertifikat wird über `NODE_EXTRA_CA_CERTS` vertraut, nie durch Abschalten der Prüfung.

Ein Heimnetz liegt in einem Haus. Das erste Haus, das ein System ausliest, behält es (`PUT /api/network/<id>/home?home=<id>`, gespeichert in `integrations/network.json` im Datenordner): Ab dann listet und liest nur dieses Haus es, die anderen sehen es nicht mehr. „Lösen“ in der Ansicht Netzwerk gibt es wieder frei. Ein System, das noch kein Haus genommen hat, zeigt sich wie bisher in jedem Haus.

## WLAN-Ausleuchtung

Die Ausleuchtung ist eine grobe Schätzung aus Abstand und Wänden und sagt das immer dazu (`coverage.ts`, #469). Sie nutzt das COST-231-Mehrwandmodell: den Verlust im ersten Meter (40 dB bei 2,4 GHz, 46 dB bei 5 GHz), einen Abstandsanteil mit Exponent 2,5 und einen Verlust für jede Wand, Tür, jedes Fenster und jede Decke auf der geraden Linie vom Accesspoint. Es zählt der stärkste Accesspoint. Reflexionen, Möbel und die Antennenform bleiben außen vor.

| Wandmaterial | Verlust bei 5 GHz | Angenommen, wenn |
| --- | --- | --- |
| Trockenbau | 4 dB | Innenwand unter 12 cm |
| Holz | 5 dB | Außenwand unter 15 cm |
| Glas | 3 dB | nie |
| Porenbeton | 8 dB | nie |
| Ziegel | 10 dB | Außenwand, oder Innenwand ab 12 cm |
| Kalksandstein | 12 dB | Innenwand ab 15 cm |
| Beton | 15 dB | nie |
| Metall | 30 dB | nie |

Türen und Fenster dämpfen 3 dB, eine bloße Öffnung nichts. Eine Decke dämpft 18 dB (Beton, Standard) oder 7 dB (Holz). Bei 2,4 GHz dämpfen Wände 0,6-mal so stark, bei 6 GHz 1,3-mal. Wände und Decken können im Grundriss ihr Material bekommen; die Werte folgen ITU-R P.2040, wie die offenen Planer Beamwise und Plexus sie nutzen.

Stufen: gut ab −62 dBm (Videotelefonie), reicht ab −70, schwach ab −78, darunter kein Empfang. Ein Raum bekommt die Stufe, die mindestens 80 % von ihm erreichen, als Text je Raum wie im Grundriss. Zum Ausprobieren stellst du im Grundriss-Editor einen Accesspoint hin: Jeder Raum zeigt vorher → nachher, Rückgängig nimmt ihn wieder weg (siehe unten). Die Werkbank-Ansicht Netzwerk ist die Liste aller Geräte, mit Funk, Kanälen, Verbindungen, dem Lesen aus den Systemen und den Hinweisen (#609).

## Im Grundriss-Editor

Ist im Thema-Menü von openPlan3D das Thema Netzwerk gewählt, bietet seine Leiste **Funk: Aus | 2,4 GHz | 5 GHz | DECT** (Fork #271). openPlan3D sagt DomusVox die Wahl (`control`); DomusVox rechnet die Ausleuchtung jedes Geschosses aus dem Haus, wie es gezeichnet ist, und schickt sie als `overlay` zurück: eine durchscheinende Farbe je Stufe in den Räumen (grün gut, hellgrün reicht, orange schwach, zartes Rot keiner) und ein Wort je Raum (`plan-editor/coverage-overlay.ts`, #609). Sie folgt jedem Speichern, ein verschobener Accesspoint zeigt seine Reichweite also sofort. Die Leiste sagt dazu, dass es eine grobe Schätzung ist. Räume, deren Stufe sich seit der Wahl geändert hat, sagen das (`schwach → gut`): Ein zur Probe gestellter Accesspoint zeigt so, was er bringt, Rückgängig nimmt ihn wieder weg. Jedes gestellte Gerät, das WLAN, DECT oder eine Dose braucht (Wand-Tablet, smarter Lautsprecher, Kamera, Telefone, Fax, DECT-Basis), bekommt darüber ein kurzes Schild mit dem, was es dort findet: die Stufe und die Meter zur nächsten Steckdose oder Telefondose (#472).

## Hinweise und Platz prüfen

Hinweise sind ruhig und sperren nie (`network-hints.ts`): zwei Geräte näher als 20 m auf demselben Kanal (auf 2,4 GHz überlappen Kanäle mit weniger als 5 Abstand), ein Raum, den kein Gerät auf keinem Band erreicht, ein Accesspoint, Repeater oder Switch ohne Verbindung, ein sendendes Gerät ohne Platz. Platz prüfen (#472) sagt für ein Tablet, eine Kamera oder einen Lautsprecher, wo es hin soll: den Raum, die beste WLAN-Stufe dort und den Abstand zur nächsten eingezeichneten Steckdose auf dem Geschoss; ist das nicht gut, den nächsten besseren Platz im Umkreis von 1,5 m (gutes WLAN, Steckdose innerhalb 1,5 m), gestrichelt gezeigt. Prüfen speichert nichts.

## Telefone und DECT

Telefone gehören in dieselbe Ansicht (#531): DECT-Basis, Mobilteil, Tischtelefon, Faxgerät und die Dose, in der sie stecken, sind Geräte mit den Rollen `dect_base`, `phone`, `fax` und `socket`. Eine Dose kennt ihren Steckertyp (`tae_nfn`, `tae_f`, `tae_nff`, `rj11` oder `rj45` für eine Netzwerkdose); im Grundriss ist sie die Telefondose aus dem Katalog mit diesem Typ als Variante. Ein Mobilteil hängt mit einer Verbindung der Art `dect` an seiner Basis, Basis, Fax oder Tischtelefon mit `phone_line` an einer Dose, und eine IP-DECT-Basis im Netzwerk (oft mit PoE, auch bei Mehrzellen-Anlagen) mit einer gewöhnlichen `cable`-Verbindung. Das Telefonkabel selbst ist im Grundriss die Leitungsart `phone`.

DECT ist ein weiteres Funkband (`dect`, 1,9 GHz). Eine FRITZ!Box kann WLAN und DECT zugleich senden, ein Repeater auch. Die Reichweite nutzt dieselbe Schätzung wie WLAN: 38 dB im ersten Meter, Wände mit dem 0,55-Fachen ihrer Dämpfung bei 5 GHz, eine Basis sendet mit 24 dBm. Die Stufen sind andere, weil ein Mobilteil schwächere Signale hört: gut ab −75 dBm, reicht ab −82, schwach ab −88. Eine Basis nimmt sechs Mobilteile, wenn ihr Funk nichts anderes sagt (`maxHandsets`); mehr angemeldete Mobilteile ergeben einen Hinweis, ebenso ein Mobilteil an einer Stelle mit schwachem DECT. Platz prüfen kann auch nach DECT und der nächsten Telefondose schauen.

## IFCX-Folie

Die Folie `network` enthält die Geräte als Kinder ihres Raums und die Verbindungen als Kinder des Gebäudes, jeweils mit dem eigenen Wert von DomusVox in `domusvox::network`, damit sie unverändert zurückkommen.
