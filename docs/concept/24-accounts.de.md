# Personenkonten: Passkey, zwei Faktoren, Rollen je Haus

Bisher ist das **Tablet** die Einheit (D61, [Tablets](16-tablets.de.md)): Ein Gerät wird gekoppelt und bekommt einen Schlüssel, eine Rolle und einen Start. Das passt für ein Tablet an der Wand. Es passt nicht für Ben, der das Haus vom Laptop, vom Handy und vom Küchentablet aus einrichtet und wissen will, wer was geändert hat. Diese Seite ergänzt **Personen**: Menschen, die sich auf ihrem eigenen Gerät anmelden. Vorbild ist Ablago (motom001/dms), das Passwörter, TOTP, Wiederherstellungscodes und Passkeys schon kennt (#683, D73).

Leitfrage: Ben legt in zwei Minuten ein Konto für sich und für Pia an, meldet sich per Fingerabdruck an, und Mara am Flurtablet merkt nichts davon.

## Tablets und Personen nebeneinander

| | Tablet (D61) | Person (diese Seite) |
| --- | --- | --- |
| Wer | ein Gerät an der Wand, für alle | eine Person, auf eigenem Laptop oder Handy |
| Kommt dazu per | QR-Code, Geräteschlüssel | Name und Passkey, oder Name, Passwort und Authenticator-App |
| Bleibt | bis es entfernt wird | eine Sitzung von 30 Tagen, beendet durch Abmelden oder in der Werkbank |
| Rollen | Ansehen, Schalten, Einrichten; je Haus und je Zone | dieselben |

Der Server behandelt beide gleich: Jede Anfrage hat höchstens einen **Prinzipal**, ein Tablet oder eine Person, und der hat eine Rolle. `accessGate()`, `homeFence()` und die Prüfung je Zone (#500) bleiben, wie sie sind, und lesen nur Rolle, Haus und Zonen. Ist in einem gekoppelten Tablet eine Person angemeldet, handelt der Browser als diese Person.

Die PIN an der Wand (#129) bleibt: Mara schaltet, Ben schaltet die Werkbank für eine schnelle Änderung mit der PIN frei. Anmelden als Person auf einem geteilten Tablet geht auch und endet nach 15 Minuten ohne Berührung.

## Anmelden

1. **Passkey** (Fingerabdruck, Gesicht, Geräte-PIN; WebAuthn). Nutzer-Verifizierung ist immer verlangt, ein Passkey zählt darum allein als zwei Faktoren. Browser bieten Passkeys nur über **HTTPS mit einem Namen** oder auf `localhost` an; läuft DomusVox unter `http://<Adresse>`, sagt die Seite das ruhig.
2. **Name und Passwort**, dann der **Code aus einer Authenticator-App** (TOTP, RFC 6238, 6 Ziffern, 30 Sekunden, ein Schritt Uhrabweichung in jede Richtung). Jeder Code gilt einmal.
3. **Ein Wiederherstellungscode** statt des TOTP-Codes: 10 Codes, jeder einmal, einmal angezeigt, nur als Hash gespeichert.

Zwei Faktoren sind **Pflicht für die Rolle „Einrichten“**. Wer einrichten darf und sich nur mit Passwort anmeldet, bekommt „Schalten“, bis eine Authenticator-App oder ein Passkey eingerichtet ist; die Kontoseite führt dorthin. Für Ansehen und Schalten ist der zweite Faktor freiwillig und empfohlen.

## Personen anlegen

DomusVox hat keinen Mailserver und kennt keine Adressen, also tippt niemand ein Passwort für jemand anderen:

1. In der Werkbank **Personen → Person hinzufügen**: Name, Rolle, Haus (oder alle Häuser, nur für „Einrichten“) und wahlweise Zonen, wie bei einem Tablet.
2. DomusVox zeigt einen **Einrichtungslink** mit QR-Code, einmal und 24 Stunden gültig.
3. Die Person öffnet ihn auf dem eigenen Gerät und wählt Passkey oder Passwort (mit TOTP, wenn sie einrichten darf).

**Zugang zurücksetzen** in der Werkbank entfernt Passwort, TOTP, Wiederherstellungscodes und Passkeys und zeigt einen neuen Einrichtungslink. Die letzte Person, die einrichten darf, lässt sich nicht entfernen oder herabstufen, solange es andere gibt.

**Das erste Konto:** Solange kein Tablet gekoppelt ist und keine Person existiert, ist der Server offen wie bisher (D61), und die Werkbank bietet „Erstes Konto anlegen“ an. Danach verweigert er unbekannte Browser. Ein verlorenes letztes Einrichtungskonto geht wie ein verlorenes Einrichtungstablet: Der **Einrichtungscode** im Serverprotokoll koppelt ein Gerät, das einrichten darf, und dieses setzt das Konto zurück.

## Was der Server speichert

Alles im Datenordner unter `persons/`, versiegelt mit dem Schlüssel des Servers (#582):

| Was | Wie |
| --- | --- |
| Name, Rolle, Haus, Zonen, angelegt, letzte Anmeldung | einfache Felder |
| Passwort | scrypt-Hash mit seinen Parametern (N = 2^15, r = 8, p = 1), nie das Passwort |
| TOTP-Geheimnis | mit dem Rest versiegelt; wird zum Prüfen gebraucht |
| Wiederherstellungscodes | nur SHA-256-Hashes |
| Passkeys | öffentlicher Schlüssel, Credential-ID, Zähler, RP-ID, Name; nie ein privater Schlüssel |
| Sitzungen | SHA-256-Hash des Sitzungstokens, angelegt, zuletzt gesehen, Gerätezeile |
| Einrichtungslinks | SHA-256-Hash, Ablauf |

Das Sitzungstoken reist als `HttpOnly`-, `SameSite=Strict`-Cookie (`Secure` über HTTPS), wie der Tablet-Schlüssel. Abmelden und Entfernen einer Person beenden ihre Sitzungen sofort.

## Schnittstelle

Die Endpunkte stehen im Abschnitt „Interface“ der englischen Fassung dieser Seite; `/api/auth/*` braucht keine Rolle (darüber bekommt man eine), die Routen prüfen die Sitzung selbst. `/api/persons` braucht „Einrichten“.

## Bedrohungsmodell

| Bedrohung | Antwort |
| --- | --- |
| Passwörter raten | mindestens 10 Zeichen; 5 Fehlversuche je Name und Adresse sperren 15 Minuten, 20 je Adresse über alle Namen; scrypt macht jeden Versuch langsam; die Antwort verrät nicht, ob es den Namen gibt |
| Gestohlenes Passwort | wer einrichten darf, braucht einen zweiten Faktor; ohne ihn höchstens Schalten |
| Phishing | Passkeys sind an die Adresse von DomusVox gebunden (RP-ID) und anderswo nutzlos |
| Kopie des Datenordners | nur Hashes und öffentliche Schlüssel, der Rest versiegelt mit einem Schlüssel außerhalb des Ordners (#582) |
| Gestohlenes Sitzungscookie | `HttpOnly`, `SameSite=Strict`; höchstens 30 Tage, 15 Minuten ohne Berührung auf einem geteilten Tablet; endet beim Abmelden und Entfernen |
| Wiederverwendeter TOTP-Code | jeder Code gilt einmal je Person |
| Kopierter Passkey | ein Zähler, der nicht steigt, wird abgelehnt |
| Gefälschte Anfragen von anderen Seiten | `sameOrigin()` bei jeder Änderung, wie bei Tablets |
| Eine Person sieht ein anderes Haus | dieselben Prüfungen `homeFence()` und je Zone wie bei Tablets |
| Verlorenes letztes Einrichtungskonto | Einrichtungscode im Serverprotokoll; wer das Protokoll des NAS liest, besitzt den Server ohnehin |

## Nicht jetzt

Anmeldung über einen Anbieter (OpenID Connect, wie in Ablago), Mails für Einladungen und Zurücksetzen, Gastzugang mit Ablauf (G1), Kinderrechte (L1). Sie bauen auf Personen auf und kommen später.
