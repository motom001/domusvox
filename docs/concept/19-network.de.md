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

## Getrennt gehalten: was sich minütlich ändert

Was das Haus behält, wird mit ihm versioniert: Geräte, Funkteile wie eingestellt, Verbindungen. Ob ein Gerät online ist, wie viele Geräte angemeldet sind und welchen Kanal ein Funkteil selbst gewählt hat, ist Zustand aus dem System, das das Netz betreibt, und wird nie gespeichert. Namen und MAC-Adressen angemeldeter Geräte werden weder gespeichert noch gezeigt, nur ihre Anzahl.

## Verbindung und Verlauf

Eine Verbindung ist die Stufe „Verbindung“ aus [Kapitel 18](18-connections-routes.md): A ist mit B verbunden, egal wo das Kabel läuft. Verbindungen erscheinen in der gemeinsamen Sicht aller Verbindungen mit der Art `network`. Wo das Kabel läuft, ist die Stufe „Verlauf“: eine Leitung der Art `network` im Grundriss, die ihre Verbindung nennt.

## Führende Systeme

FRITZ!Box (TR-064, nur im Heimnetz), TP-Link Omada (Open API des Controllers) und UniFi (API-Schlüssel) kennen Kanäle, Ports und welches Gerät wo hängt. DomusVox liest sie, schreibt nie: Was von dort kommt, ist in DomusVox gesperrt und mit seiner Herkunft beschriftet; geändert wird dort. Jedes ist ein eigenes Paket auf dem Server daheim (D9, D64), weil die Smart-Home-Zentralen (Homey, Home Assistant) Anwesenheit weitergeben, aber weder Topologie noch Funkkanäle.

Jedes Paket macht aus seiner Antwort eine Lesung (Geräte mit Rolle und Funk, Verbindungen zwischen ihnen, Anzahl der Clients je Gerät), und der Kern führt sie zusammen (`network-sync.ts`): Geräte und Verbindungen werden über `source` wiedererkannt, ein neues Gerät kommt ohne Platz an und wird im Grundriss hingestellt, Platz, Raum und Höhe bleiben, von Hand gezogene Verbindungen bleiben, und ein Gerät, das das System nicht mehr meldet, wird genannt, nicht gelöscht. Clients werden nur gezählt; Namen und Adressen verwirft schon das Paket, bevor etwas gespeichert wird.

Die FRITZ!Box (`domusvox-fritzbox`, #522) liefert ihre Mesh-Liste: Hosts:1 `X_AVM-DE_GetMeshListPath` über TR-064 mit Digest-Anmeldung, dann eine JSON-Datei. Der Mesh-Master ist der Router, ein per Kabel erreichtes Mesh-Gerät ein Accesspoint, eines über WLAN oder Powerline ein Repeater; seine Schnittstellen `AP:2G`/`AP:5G`/`AP:6G` sind die Funkteile mit ihrem aktuellen Kanal.

Omada (`domusvox-omada`, #525) wird über die Open API des Controllers mit Client-Zugangsdaten gelesen: Token, Standort, Geräte (gateway → Router, switch, ap → Accesspoint; MAC als externe Kennung; Uplink-Gerät und Port; Anzahl der Clients), dann je Accesspoint die Funkteile (aktueller Kanal, Breite, Leistung). UniFi (`domusvox-unifi`, #525) wird über die Network-Integrations-API mit API-Schlüssel (`X-API-KEY`) gelesen: Standorte, Geräte und je Gerät die Einzelheiten (Uplink-Gerät, Funkteile nach GHz mit Kanal und Breite; Konsolen und Gateways sind nach Modell der Router). UniFi nennt keinen Uplink-Port und keine Clients je Gerät, beides bleibt leer.

Auf dem Server daheim wird jedes System über seine Umgebung eingerichtet, die Geheimnisse bleiben dort, und die Werkbank-Ansicht Netzwerk bietet für jedes eingerichtete „Aus … lesen“ an (`POST /api/network/<id>/read`, braucht ein Gerät, das einrichten darf): FRITZ!Box mit `FRITZBOX_PASSWORD` (oder `_FILE`), `FRITZBOX_USER` und `FRITZBOX_ADDRESS` (Standard `http://fritz.box:49000`); Omada mit `OMADA_ADDRESS`, `OMADA_ID`, `OMADA_CLIENT_ID`, `OMADA_CLIENT_SECRET` (oder `_FILE`) und `OMADA_SITE`; UniFi mit `UNIFI_ADDRESS`, `UNIFI_API_KEY` (oder `_FILE`) und `UNIFI_SITE`. Einem Controller oder einer Konsole mit eigenem Zertifikat wird über `NODE_EXTRA_CA_CERTS` vertraut, nie durch Abschalten der Prüfung.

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

Stufen: gut ab −62 dBm (Videotelefonie), reicht ab −70, schwach ab −78, darunter kein Empfang. Ein Raum bekommt die Stufe, die mindestens 80 % von ihm erreichen, als Text je Raum wie im Grundriss. Ein Probe-Accesspoint lässt sich frei verschieben, um vorher und nachher zu vergleichen; gespeichert wird erst beim Übernehmen.

## Hinweise und Platz prüfen

Hinweise sind ruhig und sperren nie (`network-hints.ts`): zwei Geräte näher als 20 m auf demselben Kanal (auf 2,4 GHz überlappen Kanäle mit weniger als 5 Abstand), ein Raum, den kein Gerät auf keinem Band erreicht, ein Accesspoint, Repeater oder Switch ohne Verbindung, ein sendendes Gerät ohne Platz. Platz prüfen (#472) sagt für ein Tablet, eine Kamera oder einen Lautsprecher, wo es hin soll: den Raum, die beste WLAN-Stufe dort und den Abstand zur nächsten eingezeichneten Steckdose auf dem Geschoss; ist das nicht gut, den nächsten besseren Platz im Umkreis von 1,5 m (gutes WLAN, Steckdose innerhalb 1,5 m), gestrichelt gezeigt. Prüfen speichert nichts.

## IFCX-Folie

Die Folie `network` enthält die Geräte als Kinder ihres Raums und die Verbindungen als Kinder des Gebäudes, jeweils mit dem eigenen Wert von DomusVox in `domusvox::network`, damit sie unverändert zurückkommen.
