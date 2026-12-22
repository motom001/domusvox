# Set up the hallway tablet

The Hallway View is a web app. Any current tablet with a browser can show it; we test on a 10 to 11 inch Android tablet in landscape (for example a Samsung Galaxy Tab A11+). You need no account and no app store.

## 1. Open the Hallway View

- **Try it:** open the [online demo](https://app.domusvox.de/) in Chrome on the tablet. It shows the fictional demo house.
- **Your own home:** follows with the milestone "My home". Then you open the address of your DomusVox at home instead.

## 2. Install it as an app

1. In Chrome, tap the menu (three dots) and choose **Add to home screen**, then **Install**.
2. Open DomusVox from the home screen. It starts in full screen and in landscape, without the address bar, in wall mode, with the home **At a glance** (see below). Under **More** the floor plan with every device and the list are one tap away; there the views are folded to the edge (a tap on the grip brings them back).
3. While the app is open, the screen stays on. After a minute without a touch it calms down: time, date, the weather outside (if switched on in the 3D view) and the state of the home on a dark ground, dimmer at night. Something that needs attention stays on it. A tap brings the home back and does nothing else. Turn the tablet off with its button as usual.
4. **My favourites:** the star (☆) beside a device, in a room or in the list, keeps it as a large button right under the status line. Another tap on the star takes it away. The favourites stay on this tablet, separately for each home.
5. **Laundry drying indoors:** tap the room on the plan and **Laundry is drying here**. For a day DomusVox watches that room: it asks you to air when the humidity reaches 65 % and to close the window when the room gets colder than 16 °C with the window open. Another tap ends it earlier.
6. **Doors in the status line:** the status line and **Before you leave** count only doors that lead outside: in an outer wall, or to a garage, conservatory or other unheated room. An open bedroom or bathroom door still shows in the plan but does not hold you back. To have a door inside the house counted anyway (the door to the cellar stairs, say), tick **Counts in “Before you leave”** for its contact under **Smart home** in the Workbench.

## At a glance

One large plan of the floor in glowing lines, and beside it what matters now in whole sentences.

- **Light, Air, Warmth** changes what the plan shows. Yellow is light and grey is off, blue is cold air, orange is warmth. An open window or outside door is red and says "open" in all three.
- **Light:** tap a room to switch its lights. A room with several lamps has a button that opens it large, with every lamp to tap.
- **Warmth:** tap the temperature of a room and type the new one, from 5 to 28 °C.
- **I'm leaving** and **Good night** list what is still open or on and switch the lights off. They ask whether the heating should go down to 17 °C; without an answer it stays. Afterwards **As before** brings the heating back.
- Hints come by themselves: a window open for a while, a damp room, a heating that runs with the window open.
- **2D / 3D** changes between the plan and the 3D picture of the home.

To open a tablet with another view, choose it under **Tablets** in the Workbench. For all of this DomusVox needs contacts on windows and doors, humidity sensors and thermostats; what it cannot see it never calls closed.

## 3. Make it a wall display

The menu names below are those of Samsung tablets; other makers name them slightly differently.

| What | Where on the tablet (Android) |
| --- | --- |
| Keep the app in front, so nobody leaves it by accident | Settings → Security and privacy → More security settings → **Pin windows** (screen pinning); then open the app overview and choose "Pin this app" |
| Brightness that follows the room | Settings → Display → **Adaptive brightness** |
| Charge gently while it hangs on the wall | Settings → Battery → **Battery protection** (stops at 80 to 85 %) |
| Bigger text, dark or high contrast | the "Display" menu at the top right, no system settings needed |
| Another look for the floor plan (comic, blueprint, pastel) | the "Display" menu at the top right; the 3D view uses the same look |
| Show the roof, the sun or the air in the 3D picture | the "Layers" menu at the top right; a tablet that starts in 3D shows the picture over the whole screen, the description in words folded below it |

!!! tip "Dedicated kiosk apps"
    A kiosk browser such as *Fully Kiosk Browser* can also turn the screen on when someone walks past (motion detection with the camera) and restart the page after a power cut. DomusVox works in it without changes. Open it there once with `?wall` at the end of the address: it then shows wall mode as the installed app does (the home fills the screen, the small print sits in the Display menu) and remembers that; `?wall=0` turns it off again.

## Privacy

The tablet stores only its display settings (language, text size, contrast, look). The demo uses no real data. With your own home, DomusVox runs on your home network; nothing goes to the internet.
