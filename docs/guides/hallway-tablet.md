# Set up the hallway tablet

The Hallway View is a web app. Any current tablet with a browser can show it; we test on a 10 to 11 inch Android tablet in landscape (for example a Samsung Galaxy Tab A11+). You need no account and no app store.

## 1. Open the Hallway View

- **Try it:** open the [online demo](https://app.domusvox.de/) in Chrome on the tablet. It shows the fictional demo house.
- **Your own home:** follows with the milestone "My home". Then you open the address of your DomusVox at home instead.

## 2. Install it as an app

1. In Chrome, tap the menu (three dots) and choose **Add to home screen**, then **Install**.
2. Open DomusVox from the home screen. It starts in full screen and in landscape, without the address bar, in wall mode: the home fills the screen and the views are folded to the edge (a tap on the grip brings them back).
3. While the app is open, the screen stays on. After a minute without a touch it calms down: time, date, the weather outside (if switched on in the 3D view) and the state of the home on a dark ground, dimmer at night. Something that needs attention stays on it. A tap brings the home back and does nothing else. Turn the tablet off with its button as usual.
4. When a smoke, carbon monoxide or water leak alarm goes off, the whole screen says what and where, in words and with a slow pulse (still if you turned motion off), and gives the first step to take. **Show on the plan** opens the room, which is marked "Alarm"; **I have seen it** closes the screen while the status line keeps naming the alarm until it is quiet. Alarms with a low battery are named before you leave.
5. An electric door lock sits on its door with a lock symbol. One tap locks it; unlocking asks once more. A door that is not locked, or a lock that got stuck, is named before you leave.

## 3. Make it a wall display

The menu names below are those of Samsung tablets; other makers name them slightly differently.

| What | Where on the tablet (Android) |
| --- | --- |
| Keep the app in front, so nobody leaves it by accident | Settings → Security and privacy → More security settings → **Pin windows** (screen pinning); then open the app overview and choose "Pin this app" |
| Brightness that follows the room | Settings → Display → **Adaptive brightness** |
| Charge gently while it hangs on the wall | Settings → Battery → **Battery protection** (stops at 80 to 85 %) |
| Bigger text, dark or high contrast | the "Display" menu at the top right, no system settings needed |
| Another look for the floor plan (comic, blueprint, pastel) | the "Display" menu at the top right; the 3D view uses the same look |

!!! tip "Dedicated kiosk apps"
    A kiosk browser such as *Fully Kiosk Browser* can also turn the screen on when someone walks past (motion detection with the camera) and restart the page after a power cut. DomusVox works in it without changes. Open it there once with `?wall` at the end of the address: it then shows wall mode as the installed app does (the home fills the screen, the small print sits in the Display menu) and remembers that; `?wall=0` turns it off again.

## Privacy

The tablet stores only its display settings (language, text size, contrast, look). The demo uses no real data. With your own home, DomusVox runs on your home network; nothing goes to the internet.
