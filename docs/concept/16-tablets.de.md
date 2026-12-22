# Tablets: koppeln, Rollen und Startraum

DomusVox läuft auf einem Server im Heimnetz (dem NAS) und wird auf Tablets gezeigt: an der Wand im Flur, in der Küche, in einer Gästewohnung. Diese Seite beschreibt, wie ein Tablet zum Server kommt, was es dort darf, wo es startet und wie es aus der Werkbank betreut wird. Leitfrage: Ben koppelt ein Tablet in einer Minute, ohne darauf ein Passwort zu tippen, und Mara findet sich vom Flur aus zurecht, ohne etwas zu wählen.

Personenkonten (Menschen mit Passkey, Passwort und zwei Faktoren, Rollen je Person) beschreibt [Personenkonten](24-accounts.de.md) (#683, D73). Tablets bleiben, wie sie sind: **Das Tablet ist die Einheit an der Wand**: Ein Tablet hat einen Namen, eine Rolle und einen Start.

## Koppeln (#413)

1. In der Werkbank **Tablets → Tablet hinzufügen**: Name („Flur“), Rolle und Start.
2. DomusVox zeigt einen QR-Code und einen kurzen Code. Beide gelten **einmal** und **10 Minuten**.
3. Das Tablet scannt den QR-Code (oder öffnet `/pair.html` und tippt den Code). Der Server gibt ihm einen eigenen **Geräteschlüssel**.
4. Das Tablet steht sofort in der Liste. **Entfernen** wirkt sofort.

Der Geräteschlüssel besteht aus 32 Zufallsbytes mit dem Präfix `dvx_`. Der Server speichert nur seinen SHA-256-Hash, wie Ablago bei API-Schlüsseln; der Schlüssel selbst wird nie wieder gezeigt. Im Browser liegt er in einem `HttpOnly`-, `SameSite=Strict`-Cookie, Skripte der Seite können ihn nicht lesen; Skripte nutzen `Authorization: Bearer dvx_…`.

**Bis das erste Tablet gekoppelt ist, bleibt der Server offen** wie heute: Jeder im Heimnetz darf alles. Die Werkbank sagt das ruhig und bietet an, dieses Gerät zuerst zu koppeln, als das, das einrichtet. Ab dem ersten Tablet **verweigert der Server alles Unbekannte**: Ein fremder Browser sieht nur die Kopplungsseite.

**Ein verlorenes letztes Einrichtungsgerät** wird mit einem **Einrichtungscode** ersetzt, den nur das Protokoll des Servers zeigt. Der Server gibt ihn beim Start aus, solange kein Tablet einrichten darf, oder wenn er mit `--recover` (`DOMUSVOX_RECOVER=1`) startet. Wer das Protokoll des NAS liest, hat den Server ohnehin in der Hand. Das letzte Tablet, das einrichten darf, lässt sich nicht herabstufen oder entfernen, solange es andere gibt.

## Rollen (#414)

| Rolle | Darf | Beispiel |
| --- | --- | --- |
| **Ansehen** | Haus, Räume, Zustände sehen | Tablet in der Gästewohnung |
| **Schalten** | ansehen und Licht, Rollos, Heizung schalten | Flur-Tablet, Küche |
| **Einrichten** | schalten und alles in der Werkbank: Häuser, Versionen, Smart-Home-Systeme, Tablets | Bens Laptop |

Der **Server** prüft die Rolle bei jeder Anfrage; die Seiten blenden nur aus, was nicht erlaubt ist, damit niemand einen Schalter sieht, der nichts tut. Ein Tablet, das nur ansehen darf, zeigt Zustände ohne Schalter. Ein Tablet ohne „Einrichten“ zeigt keine Werkbank, außer sie wird per PIN freigeschaltet (#129).

| Anfrage | Braucht |
| --- | --- |
| Seiten und die App selbst, `/pair.html`, `/api/pair` | nichts |
| `GET /api/devices`, Ereignisse, `GET /api/homes…`, Kartenspeicher, `/plan/` (3D-Ansicht) | Ansehen |
| `POST /api/devices/command` | Schalten |
| `/api/sources`, Änderungen unter `/api/homes`, `/api/tablets`, jedes andere `/api/` | Einrichten |

## Jedes Tablet gehört zu einem Haus

Ein Tablet hängt in einem Haus, also gehört es zu diesem Haus. Beim Koppeln gehört es zu dem Haus, das in der Werkbank offen ist; in der Liste lässt es sich einem anderen Haus geben. Der Server lässt es nur in sein Haus: Andere Häuser, ihre Geräte, Smart-Home-Systeme, Ausgaben und Netzwerk-Leser antworten mit „nicht gefunden“, eine Anfrage ohne `?home=` gilt seinem Haus. Das gilt für jede Rolle und auch, solange die Werkbank per PIN freigeschaltet ist. Ein Einrichtungs-Tablet eines Hauses sieht und koppelt nur die Tablets dieses Hauses. Ein Tablet mit Rechten je Wohnung gehört zum Haus seiner Wohnungen; ein Wechsel in ein anderes Haus nimmt ihm die Wohnungen und lässt es nur ansehen.

Nur ein Gerät, das einrichtet, darf zu **allen Häusern** gehören, für die Verwaltung (beim Koppeln ausdrücklich gewählt, das erste Gerät immer). Tablets, die vorher gekoppelt wurden, gehören bis zu einer Wahl zu allen Häusern. KI-Zugänge und Pakete bleiben für den ganzen Server; KI-Zugänge verwaltet darum nur ein Gerät für alle Häuser.

## Die Werkbank an der Wand (#129)

Das Flur-Tablet hat meist die Rolle „Schalten“. Um direkt dort etwas einzurichten, fragt **Werkbank** nach einer PIN; die richtige PIN schaltet „Einrichten“ auf diesem Tablet für 15 Minuten frei. Nach fünf falschen Versuchen ist die PIN fünf Minuten gesperrt. Jedes Einrichtungsgerät setzt, ändert oder schaltet die PIN ab, eine vergessene PIN wird also dort neu gesetzt. Der Server speichert nur einen Hash (scrypt).

## Startraum (#415)

Jedes Tablet hat seinen eigenen Start: **Haus, Geschoss, Raum und Ansicht** (Auf einen Blick, Grundriss, 3D, Liste). Das Flur-Tablet öffnet sein Geschoss auf einen Blick; im Grundriss ist der Flur mit „Sie sind hier“ markiert. Nach einer Weile ohne Berührung kehrt es dorthin zurück, wie der ruhige Bildschirm. Der Start liegt auf dem Server, ein neu installiertes Tablet behält ihn.

## Tablets betreuen (#416, #417)

Was eine Webseite selbst kann, kann jedes Tablet:

| In der Werkbank | Wie |
| --- | --- |
| Online, zuletzt gesehen, Version | offener Ereignisstrom des Tablets und seine Meldungen |
| Akku und Laden | Battery Status API, nur wo der Browser sie anbietet (Chrome auf Android) |
| **Neu laden** | Nachricht über den Ereignisstrom, die Seite lädt sich selbst neu |
| **Zum Start**, **Start ändern** | Nachricht über den Ereignisstrom |
| Ruhigen Bildschirm **wecken** | Nachricht über den Ereignisstrom |

Was nur die Software des Tablets kann, bietet DomusVox **wahlweise über Fully Kiosk Browser** an (#417): Dessen REST-API (Remote Admin, PLUS-Lizenz) startet die App neu (`restartApp`), schaltet den Bildschirm an und aus (`screenOn`, `screenOff`), setzt die Helligkeit und startet auf gerooteten oder provisionierten Tablets das Tablet neu (`rebootDevice`). Adresse und Passwort werden in der Werkbank eingetragen und auf dem Server im Datenordner gespeichert, nie im Browser, wie Homeys Schlüssel. Es erscheinen nur die Knöpfe, die das Tablet wirklich kann.

## Wohnungen und Rechte je Wohnung (#499, #500)

Ein Haus mit mehreren Wohnungen (Viktors Mietshaus, ein Zweigenerationenhaus) fasst seine Räume zu **Zonen** zusammen (IfcZone), auch über mehrere Geschosse:

| Art | Was | Beispiel |
| --- | --- | --- |
| **Wohnung** | ein Zuhause im Haus | „Wohnung EG“ |
| **Gemeinschaft** | was die Wohnungen gemeinsam nutzen | Treppenhaus, Keller, Waschküche, Garten |
| **Sonstige** | eine kleine Extra-Gruppe, als Ausnahme | das Gästezimmer für sich |

Ein Raum gehört zu höchstens einer Wohnung oder Gemeinschaft; eine „Sonstige“ Zone darf sich damit überschneiden. In der Werkbank listet **Wohnungen** jede Zone mit ihren Räumen nach Geschoss und die Räume, die noch in keiner Wohnung sind. **Ein Einfamilienhaus braucht nichts davon**: Ohne Zonen ist das ganze Haus eine Zone, und niemand sieht das Wort.

Ein Tablet bekommt seine Rechte **je Zone** statt für das ganze Haus: Maras Flur-Tablet darf in „Wohnung EG“ und in „Gemeinschaft“ schalten und sieht nichts von der Wohnung darüber. Die Regel ist eine **Positivliste** (Whitelist): Ein Tablet sieht nur, was in einer seiner Zonen liegt. Ein neuer Raum oder ein Gerät, das in keinem Raum seiner Zonen steht, bleibt unsichtbar, bis jemand es einer Zone zuordnet; nichts Neues wird aus Versehen sichtbar. Eine Sperrliste („alles außer der Wohnung oben“) würde jeden neuen Raum allen zeigen und wird deshalb nicht angeboten. Einzelne Räume werden nicht einzeln vergeben; wo es einen braucht, bekommt er eine kleine eigene Zone.

Der **Server** prüft die Zonen bei jeder Anfrage, wie die Rollen:

| Anfrage | Mit Rechten je Zone |
| --- | --- |
| `GET /api/homes` | nur das Haus des Tablets |
| `GET /api/homes/<home>/versions/<id>` | das Haus, beschränkt auf die Räume der Zonen: ihre Wände, Türen, Fenster, Möbel, Geräte und Notizen. Sicherungskasten, Netzwerk, Notizen zum ganzen Haus und die Namen anderer Wohnungen bleiben draußen |
| andere Häuser, `export.ifcx` | abgelehnt |
| `GET /api/devices`, Ereignisse | nur Geräte in Räumen der Zonen |
| Befehle, Kamerabilder | nur Geräte in einer Zone, in der das Tablet schalten darf |

„Ganzes Haus“ bleibt die Voreinstellung: Jedes bisher gekoppelte Tablet arbeitet wie zuvor. Ein Tablet mit Rechten je Zone darf ansehen oder schalten und in einer Wohnung auch **einrichten** (nächster Abschnitt). Später gehen dieselben Rechte an Personen (#14).

## Eine Wohnung vom eigenen Tablet aus einrichten (#506)

In einer Wohnung kann ein Tablet auch **Wohnung einrichten** bekommen: Mara stellt ihr eigenes Sofa und ihre eigenen Lampen vom Flurtablet aus ein, ohne Viktor wegen jeder Lampe zu fragen, und Viktors Plan des Hauses bleibt, wie er ihn gemacht hat.

| Wer | Darf ändern |
| --- | --- |
| Das Tablet der Wohnung | Möbel, Geräte und Notizen in den Räumen seiner Wohnung |
| Ein Tablet für das ganze Haus | alles andere: Wände, Türen, Fenster, Räume, Wohnungen, Tablets, Smart-Home-Systeme, Sicherungskasten, Netzwerk |

Ein solches Tablet öffnet die Werkbank beim Grundriss und beim Smart Home und sieht keine andere Ansicht davon. Es zählt weiter als Tablet, das schaltet: Es kann keine Tablets koppeln, keine Einstellungen ändern und nicht das letzte Tablet sein, das einrichtet. In der Gemeinschaft gibt es von einer Wohnung aus nichts einzurichten; dort wird „einrichten“ nicht angeboten.

Das Tablet hat immer nur seine eigene Wohnung, also speichert es das Haus, gekürzt auf seine Zonen. Der **Server mischt** das ins ganze Haus: Er übernimmt daraus Möbel, Geräte und Notizen in den Räumen der Wohnung und lässt alles andere, wie das ganze Haus es hat. Eine Speicherung, die etwas anderes ändert, eine Wand, einen Raum, eine Zone, eine Lampe im gemeinsamen Flur, oder die Kennung von etwas außerhalb der Wohnung wiederverwendet, wird **als Ganzes abgelehnt**, mit einer ruhigen Meldung („Nicht gespeichert: Von diesem Tablet aus lassen sich nur Möbel, Geräte und Notizen in den Räumen deiner Wohnung ändern“). Jede Version **trägt den Namen des Tablets**, vom Server gesetzt, nie aus der Seite übernommen, so sieht Viktor in den Versionen, welche Wohnung was geändert hat.

## Bedrohungen in Kürze

| Wer oder was | Schutz |
| --- | --- |
| Ein Gast im Heimnetz, eine andere App im Netz | ab dem ersten Tablet wird Unbekanntes verweigert; Rollen prüft der Server |
| Eine Webseite im selben Browser (CSRF) | `SameSite=Strict`-Cookie, Änderungen nur von DomusVox' eigenen Seiten |
| Ein Besucher am Wand-Tablet | Rolle „Schalten“ ohne Werkbank; PIN mit Sperre |
| Das Tablet eines anderen Hauses | gehört zu einem Haus; der Server verweigert jedes andere Haus, auch mit PIN |
| Ein gestohlenes Tablet | **Entfernen** in der Liste; der Schlüssel wirkt sofort nicht mehr |
| Eine geleakte Datenbank oder Sicherung | nur Hashes von Schlüsseln und PIN |
| Raten eines Kopplungscodes | 8 Zeichen, einmal, 10 Minuten; nach 10 falschen Codes verfallen alle offenen |
| Der Einrichtungscode im Protokoll | nur ausgegeben, solange kein Tablet einrichten darf, oder bei `--recover` |
| Das Tablet einer anderen Wohnung | Rechte je Zone als Positivliste, vom Server geprüft; das Haus, das es bekommt, enthält nur seine Zonen |
| Das Tablet einer Wohnung, das sie einrichtet | der Server übernimmt nur Möbel, Geräte und Notizen in den Räumen dieser Wohnung und lehnt jede andere Änderung als Ganzes ab; Versionen tragen den Namen des Tablets |

Noch nicht abgedeckt: Verschlüsselung auf dem Weg. Im Heimnetz spricht DomusVox wie die meisten Heimserver einfaches HTTP; wer es ins Internet öffnet, stellt einen Reverse Proxy mit TLS davor.
