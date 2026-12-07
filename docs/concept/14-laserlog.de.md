# Messen mit laserlog: die Rundreise

DomusVox kennt das Haus aus der Adresse, einem Scan oder einer schnellen Zeichnung. [laserlog](https://github.com/motom001/laserlog) misst es richtig aus: Raum für Raum mit einem Bluetooth-Laser, von Tür zu Tür, mit Raumhöhe und Fenstern. Diese Seite beschreibt, wie ein Geschoss von DomusVox zu laserlog und zurück reist. Leitfrage: Mara drückt einen Knopf zum Messen und einen zum Zurückkommen, und unterwegs geht nichts aus ihrem Haus verloren.

## Zwei Systeme, eines führt

laserlog läuft vollständig für sich: Projekte, Messen, Skizzen und Exporte brauchen kein DomusVox. Die Anbindung an DomusVox ist freiwillig und fügt nur die Rundreise hinzu. DomusVox führt für das ganze Zuhause: Es bringt alles zusammen, deshalb leben Haus, Räume, Möbel und Geräte dort, und laserlog leiht sich ein Geschoss nur zum Messen.

## Der Weg

1. **Start in DomusVox.** Das Haus ist angelegt (Adresse, Umriss, Geschosse). An einem Geschoss öffnet **Mit laserlog nachmessen** laserlog im Browser.
2. **laserlog übernimmt das Geschoss.** Es legt ein Projekt für das Geschoss an („Zuhause · Erdgeschoss“), mit einem Raum je DomusVox-Raum. Türen, die DomusVox zwischen zwei Räumen kennt, sind schon Tür an Tür verbunden. Jeder Wert beginnt als ≈ geschätzt. Ein Geschoss ohne Räume startet als leeres Projekt.
3. **Messen in laserlog.** Die Tour von laserlog führt von Raum zu Raum; in DomusVox ändert sich solange nichts.
4. **Zurück zu DomusVox.** **Zurück an DomusVox** in laserlog öffnet die Adresse, die DomusVox auf dem Hinweg mitgegeben hat, mit dem gemessenen Geschoss.
5. **DomusVox übernimmt.** Es sagt in Worten, was sich ändert („Küche 12 cm breiter, Fenster 2 neu, Höhe 2,48 m“), legt eine Version mit der Quelle „laserlog“ an und bietet Rückgängig. Das Geschoss bleibt an seiner Stelle im Hausumriss.
6. **Weiter** in openPlan3D: möblieren, Leuchten und Geräte setzen.

Eine Datei bleibt in beide Richtungen der Ersatzweg: Den openPlan3D-Export von laserlog kann DomusVox schon heute laden („Datei laden“ im openPlan3D-Bereich).

## Nichts wird hochgeladen

Beide Richtungen nutzen einen Link, der das Geschoss hinter dem `#` trägt, wie DomusVox es für openPlan3D schon macht: Nutzlast ist das nach Schlüsseln sortierte, kompakte JSON, roh DEFLATE-komprimiert, base64url ohne Auffüllung. Der Teil hinter `#` erreicht nie einen Server; laserlog bleibt eine statische Seite, DomusVox bleibt im Heimnetz.

| Richtung | Link |
| --- | --- |
| DomusVox → laserlog | `https://app.laserlog.de/#/domusvox/v1/<nutzlast>` |
| laserlog → DomusVox | `<returnTo>#/laserlog/v1/<nutzlast>` |

## Die Nutzlast

Beide Richtungen tragen denselben Umschlag. Der Plan darin ist das Übergabeformat von openPlan3D, Version 1, das laserlog schon schreibt und DomusVox schon liest.

```json
{
  "domusvoxRoundTrip": 1,
  "home": { "id": "h-3f2a", "name": "Zuhause" },
  "floor": { "level": 0, "name": "Erdgeschoss" },
  "returnTo": "http://nas.local:8080/plan-editor.html",
  "rooms": [{ "id": "kitchen", "section": 0, "outline": [[0, 0], [4.12, 0], [4.12, 3.12], [0, 3.12]] }],
  "turn": { "angle": -0.31, "pivot": { "x": 6.2, "y": 4.8 } },
  "plan": { "openplanHandoffVersion": 1, "walls": [], "doors": [], "windows": [], "sections": [] }
}
```

- **rooms** verbindet jede DomusVox-Raum-ID mit ihrem Abschnitt im Plan. laserlog behält die ID am Raum (einem Aufmaß) und schickt sie zurück, auch wenn der Raum umbenannt oder neu gezeichnet wurde. Ein Raum, den laserlog neu anlegt, hat keine ID; DomusVox legt ihn an.
- **outline** (nur DomusVox → laserlog) ist der Umriss jedes Raums auf den Wand-Mittellinien; laserlog rückt ihn um die halbe Dicke jeder Wand nach innen auf die Flächen, die es misst.
- **turn** legt ein Haus, das schräg zur Straße steht, entlang der Achsen, wie für openPlan3D; laserlog behält es und schickt es zurück, DomusVox dreht das Geschoss zurück.
- **returnTo** wird nur von DomusVox an laserlog geschickt. laserlog zeigt den Rechnernamen am Knopf („Zurück an DomusVox auf nas.local“) und folgt nur `http` und `https`.
- **Längen** in Metern. Der Plan führt Wände auf ihrer Mittellinie wie openPlan3D; laserlog rechnet sie mit der Wanddicke in lichte Innenmaße um und zurück.
- **Maß-Zustände** (✓ gemessen, ≈ geschätzt, [x] berechnet) gehen je Wand und Öffnung in einem Zusatzblock `laserlog` zurück, damit DomusVox zeigen kann, was gemessen ist. Zum Übernehmen braucht DomusVox sie nicht.
- **Keine personenbezogenen Daten** außer dem, was die Person eingetippt hat: keine Adresse, keine Koordinaten. Der Name des Hauses steht nur im Link, der nie hochgeladen wird.

## Abgleich

DomusVox ordnet Räume zuerst über die ID zu, dann über die Lage (wie heute bei openPlan3D: Ein Raum, der an seiner Stelle bleibt, behält ID, Namen, Nutzung und Geräte). Wände, Türen und Fenster des Geschosses werden durch die gemessenen ersetzt. Möbel und Geräte reisen nicht mit: DomusVox behält sie in ihrem Raum (heute ersetzt die Übernahme aus openPlan3D auch die Möbel; die Rundreise darf das nicht). Räume, die laserlog nicht zurückgibt (dort gelöscht), stehen in der Änderungsliste und verschwinden erst, wenn die Person die Änderung übernimmt.

## Lage

Ein Geschoss, das aus DomusVox kam, geht mit seinem ersten Raum dort zurück, wo DomusVox ihn hatte; laserlog setzt die anderen Räume von dort Tür an Tür. Ein Geschoss, das in laserlog neu gemessen wurde, wird in den Hausumriss eingepasst und lässt sich in openPlan3D verschieben und drehen.

## Später

- Mehrere Geschosse auf einmal, mit den Treppen dazwischen.
- Das Laser-Modul (`src/laser` in laserlog) als Paket. Der eigene Rundgang von DomusVox (#270), der es nutzen sollte, entfällt (#591).
- Die 3D-Ansicht von openPlan3D am Flur-Tablet.
