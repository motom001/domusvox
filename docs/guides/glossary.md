# Glossary

DomusVox uses plain words. This list says which word we use for what, in English and German, so the app, the docs and the translations all speak the same way. If you translate DomusVox, start here.

| English | German | What it means |
| --- | --- | --- |
| Hallway View | Flurblick | The screen on the tablet in the hallway that shows the state of the home. |
| At a glance | Auf einen Blick | The view the hallway tablet opens with: one large plan of a floor in glowing lines, with light, air or warmth on it. |
| status line | Statuszeile | The sentence at the top that says whether everything is fine, e.g. "Before you leave: 1 window open: Kitchen". |
| last round | Letzte Runde | The short way past windows and outside doors DomusVox cannot see, shown under "I'm leaving". |
| out of sight | nicht im Blick | A window or outside door nothing reports on. DomusVox never calls it closed. |
| floor plan | Grundriss | The drawing of one floor, seen from above, with the rooms and devices. |
| list | Liste | The same as the floor plan, as a list of floors and rooms. Best for screen readers and small screens. |
| floor | Geschoss | A level of the building: ground floor (Erdgeschoss), upper floor (Obergeschoss), basement (Keller). |
| device | Gerät | Anything DomusVox shows or switches: a light, a window or door contact, a shutter, a thermometer. |
| light | Licht | A lamp DomusVox can switch on and off. |
| window, door | Fenster, Tür | Shown as open or closed (from a contact on the window or door). |
| shutter | Rollladen | A roller shutter or blind. It is up (oben), down (unten) or partly open. |
| not responding | antwortet nicht | DomusVox gets no answer from a device. It never guesses a state. |
| demo house | Musterhaus | A made-up house with simulated devices, to try DomusVox without your own home. |
| smart home system | Smart-Home-System | The system that already controls your devices, e.g. Home Assistant or Homey. |
| connection | Anbindung | How DomusVox talks to a smart home system. Developers call it "integration". |
| house model | Hausmodell | What DomusVox knows about your home: floors, rooms, windows, doors and where devices are. |
| room scan | Raumscan | Measuring a room with a phone (LiDAR) to draw the floor plan. |
| text size, appearance | Schriftgröße, Aussehen | Display settings: Small, Normal, Large; Automatic, Light, Dark, High contrast. Large text and high contrast are one tap away at the top of the Hallway View. |

## Words we avoid

| Avoid | Say instead | Why |
| --- | --- | --- |
| entity, sensor, actuator | device, window, light … | Jargon. Name the thing people see. |
| offline, unavailable | not responding | Says what happens, without technical terms. |
| digital twin (in the app) | your home, Hallway View | Fine for the project, too abstract on the wall. |
| German: Etage, Stockwerk | Geschoss | One word for one thing. The app checks this in CI. |
| German: Projekt (for a home) | Haus | People own a house, not a project. |
| German: Objekte (in a room) | Einrichtung | Says what it is: furniture and fittings. |
| "in openPlan3D", "simple editor" | floor plan | There is one editor; its name is not the user's concern. |
| OK, error codes | a full sentence | "Everything is closed and all lights are off." |
| Rolladen (German) | Rollladen | Correct spelling since the 1996 reform. |
