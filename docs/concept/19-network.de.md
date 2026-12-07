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

## WLAN-Ausleuchtung

Die Ausleuchtung ist eine grobe Schätzung aus Abstand und Wänden (COST-231-Mehrwandmodell, Wanddämpfung nach Material) und sagt das immer dazu. Sie zeigt vier Stufen, gut, reicht, schwach und kein Empfang, als Text je Raum wie im Grundriss. Ein Probe-Accesspoint lässt sich frei verschieben, um vorher und nachher zu vergleichen; gespeichert wird erst beim Übernehmen (#469 und folgende).

## IFCX-Folie

Die Folie `network` enthält die Geräte als Kinder ihres Raums und die Verbindungen als Kinder des Gebäudes, jeweils mit dem eigenen Wert von DomusVox in `domusvox::network`, damit sie unverändert zurückkommen.
