# Connect Homey Pro

DomusVox shows what your Homey Pro knows: lights, window and door contacts, garage doors, shutters, temperatures, humidity, fans, soil moisture and watering valves. You can switch lights and move shutters from the hallway tablet. DomusVox talks to Homey only inside your home network, through Homey's local Web API. No Athom cloud account is involved in the connection.

The API key stays on the device that runs DomusVox (your NAS, say). The hallway tablet never sees it; it only talks to DomusVox.

## 1. Make an API key in Homey

1. Open the Homey web app or the Homey app and go to **Settings → API Keys**.
2. Create a new key, name it `DomusVox`.
3. Allow only what DomusVox needs:
    - **View devices** and **Control devices**
    - **View zones**
    - optionally **View location**: DomusVox then suggests your address from Homey's location when you set up your home
4. Copy the key. Homey shows it only once.

## 2. Find Homey's address

DomusVox may find Homey by itself: when you open **Workbench → Find your home**, the DomusVox server asks the home network (mDNS) once and offers a Homey it finds, with its address filled in. In Docker this works only with `network_mode: host`. If nothing is offered, find the address as follows.

In the Homey app under **Settings → General** (or in your router's device list) you see Homey's IP address, for example `192.168.1.20`. Give Homey a fixed address in your router, so it does not change.

**Homey Self-Hosted Server** (Homey in a Docker container) listens on port **4859**. Add the port: `192.168.1.20:4859`. If it runs on the same NAS as DomusVox:

- Usually the NAS's own address with port 4859 works.
- If not (for example with a macvlan network), run DomusVox with `network_mode: host` as well and use `127.0.0.1:4859`, or add `extra_hosts: ["host.docker.internal:host-gateway"]` and use `host.docker.internal:4859`.

Do not use a public internet address: Homey and DomusVox sit side by side, and the key would travel over the internet. `https://` works only when Homey's certificate matches the address, which a plain IP address never does.

## 3. Tell DomusVox

Open **Workbench → Smart home**, choose **Add Homey**, enter the address and the key, and press **Connect**. DomusVox tries the connection at once and says whether Homey accepted the key.

The address and the key are kept on the server in the data folder (`/data/integrations/homes/<home>/homey.json`, readable only by DomusVox) and the key is never shown again. To change the address later, choose **Change** and leave the key empty to keep it. Without a data folder (no volume at `/data`) the connection lasts only until the container restarts.

Anyone who can open DomusVox in your home network can change this, until DomusVox has user accounts.

### Or with environment variables

With Docker Compose ([Install on a NAS](install-nas.md)), you can set Homey up in a file instead. Create a file `homey.env` next to `docker-compose.yml`:

```sh
HOMEY_ADDRESS=192.168.1.20
HOMEY_API_KEY=paste-the-key-here
```

Then uncomment the two `env_file` lines in `docker-compose.yml` and start again with `docker compose up -d`. The log says `Homey: connecting to http://192.168.1.20`. It never prints the key.

Without Docker: `HOMEY_ADDRESS=192.168.1.20 HOMEY_API_KEY=... npx domusvox --host 0.0.0.0`.

Environment variables win over the Workbench: Homey then shows as set up there, and can only be changed in the file.

| Setting | What it does |
| --- | --- |
| `HOMEY_ADDRESS` | Homey's address in the home network (`http://` is added if missing) |
| `HOMEY_API_KEY` | The key from step 1 |
| `HOMEY_API_KEY_FILE` | Instead of the key itself: a file holding it (Docker secrets) |
| `HOMEY_POLL_MS` | How often DomusVox reads the states while Homey's realtime channel is down, in milliseconds (default 1000) |
| `HOMEY_REALTIME` | `off` to only read the states, never listen to Homey's realtime channel |

DomusVox listens to Homey's realtime channel, the one the Homey app uses too: a lamp switched with the app or a wall switch shows on the hall tablet within a moment. If that channel is down, DomusVox reads every state once a second until it is back.

## 4. Put the devices into rooms

Open **Workbench → Smart home**:

1. Open the home the smart home belongs to. Every home has its own smart home: Homey connected in one home does not show in another. If Homey is connected to another home, **Bring it to this home** moves it here.
2. **Put … devices into the suggested rooms** takes the suggestions:
    - A lamp in the Homey zone "Kitchen" goes into the room "Kitchen" or "Küche" (capitals, accents and the language do not matter; zones above it count too).
    - If no room has that name, the kind of room decides: the zone "Büro" goes to the room "Office", "Badezimmer" to "Bathroom". With two rooms of that kind, a floor in the zone or device name ("Obergeschoss", "OG") picks one; otherwise DomusVox does not guess.
    - The zones "Garten", "Terrasse" and "Balkon" (or "Garden", "Terrace", "Balcony") go outside, to the garden, terrace or balcony of your plot, never into a room. Is there none yet, put the first device there by hand under **Outside**; DomusVox then adds it. The hallway tablet shows these devices under **Outside**; the status line only reports a gate, door or lock that is open out there.
3. Under **Without a room**, tick the other devices (or **Choose all from …** for a whole Homey zone), choose the floor on the right (or **Outside**) and tap their room. You can also drag devices onto a room. **Undo** takes the last step back.
4. On a floor tab, tap a device in its room card. On the right you change its floor and room, and under **Sits on** you choose what it belongs to in the plan:
    - window, door and gate sensors: the window or door; the floor plan then draws it open, tilted or closed;
    - lamps: the light fitting you drew in openPlan3D (ceiling lamp, pendant, chandelier …); the glow of the light then starts there;
    - shutters: their window.

Devices that have a room leave **Without a room**, so it shows what is still to do; you find them on their floor. **Take it out of the room** puts a device back, and it is not shown on the plan.

When Homey has a device later that has no room yet, the Home page asks under the status: **New device: where is it?** One tap on **Put it in …** takes the suggested room; **Choose the rooms** leads here; **Later** keeps quiet about these devices, and they stay in this list.

Which device sits where is saved with the home, so going back to an earlier version of the home brings the old assignment back too.

Contact sensors count as windows, unless the name says door or gate ("Front door", "Haustür", "Garagentor"). Homey devices of the class garage door are gates.

## What DomusVox reads

| Homey | DomusVox |
| --- | --- |
| Class light, or a socket shown as light, with `onoff` | Light, can be switched |
| `alarm_contact` | Window, door or gate: open or closed |
| Class garage door, `garagedoor_closed` | Gate: open or closed |
| Class window coverings with `windowcoverings_set` | Shutter, can be moved |
| Class thermostat or heater with `target_temperature` | Thermostat: measured and set temperature, set ½ °C warmer or colder in the list (demand from `valve_position`) |
| Class `valve` with `onoff` | Valve actuator (e.g. on the underfloor heating manifold): open or closed, switchable |
| `locked` (without `alarm_contact`) | Electric door lock: locked, unlocked; locks with one tap, unlocking only on a tablet that may set up, after a question |
| Class socket (not shown as light) or heater without `target_temperature`, with `onoff` | Smart plug: on or off, switchable; with `measure_power` also what it draws ("On, 1,830 W"), and the appliance it feeds is outlined in the plan while it draws more than 5 W. Attached to a fan heater or oil radiator on the plan, it shows before leaving, with the window if one is open in its room |
| `speaker_playing` (class speaker, with `speaker_track`, `speaker_artist`, `volume_set`) | Speaker: what it plays and how loud; plays and pauses with one tap |
| `alarm_smoke`, `alarm_co`, `alarm_gas`, `alarm_heat` or `alarm_water` (battery from `alarm_battery`) | Alarm: quiet or sounding; a sounding alarm fills the hallway tablet's screen with the room in words, a weak battery shows before leaving |
| Sensor or thermostat with `measure_temperature` (without a set temperature) | Temperature |
| Sensor or thermostat with `measure_humidity` | Humidity (a climate sensor shows twice: temperature and humidity) |
| `alarm_motion` | Motion sensor: movement or none, shown only. A sensor that measures temperature too shows twice: temperature and motion |
| Class `fan` with `onoff` (speed from `fan_speed` or `dim`) | Fan, switchable |
| Sensor with `measure_moisture` | Soil moisture in % |
| Class `sprinkler` or `watervalve` with `onoff` | Watering valve: open or closed (shown only, not switched); with `meter_water` also the litres that went through |
| Class camera | Camera (the live picture comes later) |
| Any other device | Other device with a neutral icon: on or off if it has `onoff`, shown only |

When Homey does not answer, every device shows as "not answering", never as a guessed state, and DomusVox keeps trying by itself.

## Batteries

DomusVox reads `measure_battery` (percent) and `alarm_battery` (low) of every device, not only of smoke alarms; a home battery's charge is no battery to change. When a battery gets weak, the status line names it calmly with its room: "2 batteries weak: Kitchen window, Hallway thermostat". Homey's "low" wins; without it the battery counts as weak at 20 %, which you can change under **Smart home** in the Workbench (**Battery weak at**). A device whose battery is empty shows as not responding, never as closed.

## Camera pictures

A tap on a camera in the Hallway View shows the picture its Homey app keeps,
with the time DomusVox fetched it. Homey has no live picture. The key stays on
the DomusVox server, nothing is kept. Only tablets that may switch see camera
pictures.

## Doorbells

A Homey device of class *doorbell* rings on the wall tablet while Homey raises
its alarm (`alarm_generic`). If the doorbell keeps a picture in Homey, **Who
is there?** shows it. Not yet tried with a real doorbell in Homey.

## Privacy and safety

- DomusVox only talks to Homey and to the browsers in your home network. Do not forward its port on your internet router.
- Anyone in your home network who can open DomusVox can switch the lights it shows, as with the Homey app on a shared tablet. User accounts come later.
- Device and zone names go to the hallway tablet so it can show them. They are not stored by DomusVox and never leave your home network.
- Homey's location stays on the DomusVox server and is shown only in the Workbench. Only when you tap **Suggest the address** does the position go to OpenStreetMap (Nominatim) to look up the address; nothing is taken over until you confirm it.
