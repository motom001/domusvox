# Connect Home Assistant

DomusVox shows what your Home Assistant knows: lights, window and door sensors, garage doors and gates, shutters and blinds, temperatures, humidity, fans, cameras, soil moisture and watering valves. You can switch lights and move shutters from the hallway tablet. DomusVox talks to Home Assistant only inside your home network, through its WebSocket API, and gets every change the moment Home Assistant knows it. No cloud account is involved.

The access token stays on the device that runs DomusVox (your NAS, say). The hallway tablet never sees it; it only talks to DomusVox.

Homey and Home Assistant can be connected at the same time. Each device belongs to the system it comes from. If a lamp shows up in both (because Home Assistant mirrors Homey, say), put only one of the two into a room. A Zigbee device that comes from zigbee2mqtt as well is shown only once, from zigbee2mqtt ([Connect zigbee2mqtt](zigbee2mqtt.md)).

## 1. Make a long-lived access token

1. Open Home Assistant and click your name at the bottom left (your **profile**).
2. Open the tab **Security** and scroll to **Long-lived access tokens**.
3. Choose **Create token**, name it `DomusVox`.
4. Copy the token. Home Assistant shows it only once.

A token can do what its user can do. If you want to limit that, make a separate Home Assistant user `DomusVox` without admin rights and create the token as that user.

## 2. Find Home Assistant's address

It is the address you open Home Assistant with, for example `http://homeassistant.local:8123` or `http://192.168.1.30:8123`. Without `http://` and a port, DomusVox adds Home Assistant's usual port 8123. Give Home Assistant a fixed address in your router, so it does not change.

If Home Assistant runs on the same NAS as DomusVox, the NAS's own address with port 8123 usually works. Otherwise run DomusVox with `network_mode: host` as well and use `127.0.0.1:8123`.

Prefer the address in your home network over a public internet address. A public `https://` address works too, if its certificate is valid.

## 3. Tell DomusVox

Open **Workbench → Smart home**, choose **Add Home Assistant**, enter the address and the token, and press **Connect**. DomusVox tries the connection at once and says whether Home Assistant accepted the token.

If Home Assistant does not accept the token, DomusVox does not try again by itself: Home Assistant would block DomusVox's address after a few failed logins. Make a new token and enter it under **Change**.

The address and the token are kept on the server in the data folder (`/data/integrations/homes/<home>/homeassistant.json`, readable only by DomusVox; every home has its own) and the token is never shown again. To change the address later, choose **Change** and leave the token empty to keep it. Without a data folder (no volume at `/data`) the connection lasts only until the container restarts.

Anyone who can open DomusVox in your home network can change this, until DomusVox has user accounts.

### Or with environment variables

With Docker Compose ([Install on a NAS](install-nas.md)), put the settings into a file `homeassistant.env` next to `docker-compose.yml`:

```sh
HOMEASSISTANT_ADDRESS=http://192.168.1.30:8123
HOMEASSISTANT_TOKEN=paste-the-token-here
```

Add the file under `env_file` in `docker-compose.yml` and start again with `docker compose up -d`. The log says `Home Assistant: connecting to http://192.168.1.30:8123`. It never prints the token.

Without Docker: `HOMEASSISTANT_ADDRESS=192.168.1.30 HOMEASSISTANT_TOKEN=... npx domusvox --host 0.0.0.0`.

Environment variables win over the Workbench: Home Assistant then shows as set up there, and can only be changed in the file.

| Setting | What it does |
| --- | --- |
| `HOMEASSISTANT_ADDRESS` | Home Assistant's address (`http://` and port 8123 are added if missing) |
| `HOMEASSISTANT_TOKEN` | The token from step 1 |
| `HOMEASSISTANT_TOKEN_FILE` | Instead of the token itself: a file holding it (Docker secrets) |

When DomusVox runs as a Home Assistant add-on with access to Home Assistant's API, it connects to that Home Assistant by itself; no token is needed.

## 4. Floors, rooms and devices

Home Assistant's **floors** and **areas** become DomusVox's floors and rooms: an empty home offers to take them over, so you do not type them again (Workbench → Smart home → **Rooms from Home Assistant**). Areas without a floor go to the ground floor; areas outside the house, such as the garden, are left out.

Devices go into rooms the same way as with Homey: a lamp in the area "Kitchen" goes into the room "Kitchen", the area of its device counts if the entity has none of its own. How to choose rooms and what a device sits on is described in [Connect Homey Pro, step 4](homey.md#4-put-the-devices-into-rooms).

## Coming from 3D Floorplan

If you drew your house in 3D Floorplan, the floor planner for Home Assistant, you can bring it along instead of drawing it again:

1. In 3D Floorplan, export the house (the same JSON format its import reads, `schemaVersion` 1).
2. In DomusVox, open **Workbench → Floor plan**. Under **How do you want to start?** choose **Bring your plan**, or open `plan-import.html` directly.
3. Choose the file. DomusVox reads it in the browser and shows what comes over (floors, rooms, doors, windows, devices), a drawing of each floor, and what stays behind and why.
4. **Take over the plan**. It becomes a new version of the open home: its name and address stay, and the plan before stays in the versions.

Walls come from the rooms, as in 3D Floorplan. Doors and windows sit in the nearest wall with their preset size. Lamps, window sensors, shutters, temperature sensors and cameras that name a Home Assistant entity become devices with the same ids as through the connection above, so their live states show at once. The plot, the roof, stairs and furniture stay behind for now; the check lists them. DomusVox only reads the file format: 3D Floorplan's code is not part of DomusVox.

## What DomusVox reads

| Home Assistant | DomusVox |
| --- | --- |
| `light.*` | Light, can be switched |
| `binary_sensor.*` of class window or opening | Window: open or closed |
| `binary_sensor.*` of class door | Door: open or closed |
| `binary_sensor.*` of class garage door, `cover.*` of class garage or gate | Gate: open or closed |
| `cover.*` of class shutter, blind, shade, curtain, awning or window, or without class | Shutter, can be moved (to a position, or open and close) |
| `sensor.*` of class temperature (°C, °F or K) | Temperature in °C |
| `sensor.*` of class humidity | Humidity in % |
| `fan.*` (speed from `percentage`) | Fan, switchable |
| `climate.*` (`current_temperature`, `temperature`, `hvac_action`) | Thermostat: measured and set temperature, set ½ °C warmer or colder in the list |
| `sensor.*` of class moisture | Soil moisture in % |
| `valve.*` | Valve: a watering valve or the valve actuator of an underfloor heating loop, open or closed, switchable (`open_valve`, `close_valve`) |
| `lock.*` | Electric door lock: locked, unlocked or jammed; locks with one tap, unlocking only on a tablet that may set up, after a question (`lock`, `unlock`) |
| `switch.*` of class outlet | Smart plug: on or off, switchable. Attached to a fan heater or oil radiator on the plan, it shows before leaving, with the window if one is open in its room |
| `media_player.*` (device class speaker or none) | Speaker: what it plays and how loud; plays and pauses with one tap (`media_play`, `media_pause`) |
| `binary_sensor.*` of class smoke, carbon_monoxide, gas, heat or moisture | Alarm: quiet or sounding; a sounding alarm fills the hallway tablet's screen with the room in words |
| `binary_sensor.*` of class motion, occupancy or presence | Motion sensor: movement or none, shown only |
| `camera.*` | Camera (the live picture comes later) |
| `vacuum.*`, `lawn_mower.*`, `humidifier.*`, `water_heater.*`, `siren.*`, other covers, televisions and receivers | Other device with a neutral icon: on or off where Home Assistant says so, shown only |

Hidden and disabled entities and the settings and diagnostics of a device (battery, signal) are left out. A state Home Assistant does not know (`unavailable`, `unknown`) shows as "not answering", never as a guess. When the connection breaks, every device shows as "not answering" and DomusVox connects again by itself.

## Batteries

A battery sensor of the same device (`sensor.*` of class battery in percent, `binary_sensor.*` of class battery as low) belongs to the contact, thermostat or motion sensor it powers. When a battery gets weak, the status line names it calmly with its room: "2 batteries weak: Kitchen window, Hallway thermostat". Home Assistant's "low" wins; without it the battery counts as weak at 20 %, which you can change under **Smart home** in the Workbench (**Battery weak at**). A device whose battery is empty shows as not responding, never as closed.

## Camera pictures

A tap on a camera in the Hallway View shows its picture, with the time it was
taken. **Watch live** shows the moving picture; it ends by itself after two
minutes. DomusVox asks Home Assistant's camera proxy for the picture and passes
it on to the tablet: the token stays on the DomusVox server, nothing is kept.
Only tablets that may switch see camera pictures.

## Doorbells

Doorbells and intercoms that Home Assistant shows as an event entity of class
*doorbell* ring on the wall tablet: for a minute the whole screen says
"Someone is ringing" with the door's name and the time, never by sound alone.
**Who is there?** shows the camera of the same device (a video doorbell), else
a camera on the same door, else the only camera in the room.

## Privacy and safety

- DomusVox only talks to Home Assistant and to the browsers in your home network. Do not forward its port on your internet router.
- Anyone in your home network who can open DomusVox can switch the lights it shows. User accounts come later.
- Names of floors, areas and devices go to the hallway tablet so it can show them. They never leave your home network.
- The home location of Home Assistant (Settings → System → General) stays on the DomusVox server and is shown only in the Workbench. Only when you tap **Suggest the address** does the position go to OpenStreetMap (Nominatim) to look up the address; nothing is taken over until you confirm it.
