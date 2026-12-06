# Tablets: koppeln, Rollen und Startraum

DomusVox läuft auf einem Server im Heimnetz (dem NAS) und wird auf Tablets gezeigt: an der Wand im Flur, in der Küche, in einer Gästewohnung. Diese Seite beschreibt, wie ein Tablet zum Server kommt, was es dort darf, wo es startet und wie es aus der Werkbank betreut wird. Leitfrage: Ben koppelt ein Tablet in einer Minute, ohne darauf ein Passwort zu tippen, und Mara findet sich vom Flur aus zurecht, ohne etwas zu wählen.

Benutzerkonten (Menschen mit Passwort, Passkeys, Rollen je Person, #14) kommen später und übernehmen viel von Ablago. Bis dahin ist **das Tablet die Einheit**: Ein Tablet hat einen Namen, eine Rolle und einen Start.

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

## Die Werkbank an der Wand (#129)

Das Flur-Tablet hat meist die Rolle „Schalten“. Um direkt dort etwas einzurichten, fragt **Werkbank** nach einer PIN; die richtige PIN schaltet „Einrichten“ auf diesem Tablet für 15 Minuten frei. Nach fünf falschen Versuchen ist die PIN fünf Minuten gesperrt. Jedes Einrichtungsgerät setzt, ändert oder schaltet die PIN ab, eine vergessene PIN wird also dort neu gesetzt. Der Server speichert nur einen Hash (scrypt).

## Startraum (#415)

Jedes Tablet hat seinen eigenen Start: **Haus, Geschoss, Raum und Ansicht** (Grundriss, 3D, Liste). Das Flur-Tablet öffnet sein Geschoss im Grundriss, der Flur ist mit „Sie sind hier“ markiert. Nach einer Weile ohne Berührung kehrt es dorthin zurück, wie der ruhige Bildschirm. Der Start liegt auf dem Server, ein neu installiertes Tablet behält ihn.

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

## Bedrohungen in Kürze

| Wer oder was | Schutz |
| --- | --- |
| Ein Gast im Heimnetz, eine andere App im Netz | ab dem ersten Tablet wird Unbekanntes verweigert; Rollen prüft der Server |
| Eine Webseite im selben Browser (CSRF) | `SameSite=Strict`-Cookie, Änderungen nur von DomusVox' eigenen Seiten |
| Ein Besucher am Wand-Tablet | Rolle „Schalten“ ohne Werkbank; PIN mit Sperre |
| Ein gestohlenes Tablet | **Entfernen** in der Liste; der Schlüssel wirkt sofort nicht mehr |
| Eine geleakte Datenbank oder Sicherung | nur Hashes von Schlüsseln und PIN |
| Raten eines Kopplungscodes | 8 Zeichen, einmal, 10 Minuten; nach 10 falschen Codes verfallen alle offenen |
| Der Einrichtungscode im Protokoll | nur ausgegeben, solange kein Tablet einrichten darf, oder bei `--recover` |

Noch nicht abgedeckt: Verschlüsselung auf dem Weg. Im Heimnetz spricht DomusVox wie die meisten Heimserver einfaches HTTP; wer es ins Internet öffnet, stellt einen Reverse Proxy mit TLS davor.
