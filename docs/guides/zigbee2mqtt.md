# Connect zigbee2mqtt

DomusVox reads your Zigbee devices straight from zigbee2mqtt, through the MQTT broker zigbee2mqtt talks to: lights, switches and plugs (with their power, if they measure it), shutters, window contacts, smoke, gas and water leak alarms, motion sensors, temperature and humidity sensors and radiator thermostats. You can switch lights and plugs, move shutters and set a thermostat from the hallway tablet. No Homey or Home Assistant is needed in between, and no cloud account.

The broker's password stays on the device that runs DomusVox (your NAS, say). The hallway tablet never sees it; it only talks to DomusVox.

## 1. A user at the broker

Give DomusVox a user of its own at the broker, for example `domusvox` in Mosquitto's password file. It needs to read and write below zigbee2mqtt's base topic (`zigbee2mqtt/#` unless you changed it); it writes only `…/set` and `…/get`.

## 2. Tell DomusVox

Open **Workbench → Smart home**, choose **Add zigbee2mqtt** and enter:

- **MQTT broker**: its address in the home network, for example `192.168.1.40` (port 1883 is used) or `mqtts://broker.local:8883` for an encrypted connection. If zigbee2mqtt's `base_topic` is not `zigbee2mqtt`, add it as a path: `mqtt://broker.local/my-topic`.
- **User** and **password** at the broker.

DomusVox connects at once and lists the devices zigbee2mqtt knows. If the broker does not accept the user or password, DomusVox does not try again by itself, so that the broker does not block it; correct them under **Change**.

The password is kept in the data folder on the server and never shown again; leave it empty under **Change** to keep it.

### Or with environment variables

```sh
ZIGBEE2MQTT_URL=mqtt://192.168.1.40:1883
ZIGBEE2MQTT_USERNAME=domusvox
ZIGBEE2MQTT_PASSWORD=put-the-password-here
```

`ZIGBEE2MQTT_PASSWORD_FILE` reads it from a file (Docker secrets), and `ZIGBEE2MQTT_BASE_TOPIC` sets the base topic. A broker without users works only this way: leave out user and password. The log says `zigbee2mqtt: reading zigbee2mqtt/ on 192.168.1.40:1883`; it never contains the password.

## Names and rooms

zigbee2mqtt has no rooms. If you name devices like `Ground floor/Kitchen/Ceiling light`, DomusVox shows `Ceiling light` and offers `Kitchen` and `Ground floor` as places. Renaming a device in zigbee2mqtt does not break anything in DomusVox: devices are known by their Zigbee address.

## Together with Home Assistant or Homey

All of them can be connected at once. A Zigbee device that Home Assistant also knows (through ZHA or through zigbee2mqtt's MQTT discovery) is shown only once, from zigbee2mqtt, which is closest to the device. A room that already holds the Home Assistant version of it keeps working.

## Good to know

- zigbee2mqtt does not keep device states on the broker by default. DomusVox asks lamps, plugs and shutters for theirs when it connects; sensors on batteries sleep and show up with their next report.
- `battery` (percent) and `battery_low` of a device go with it: a weak battery shows calmly in the status line with its room, an empty one as not responding. Without `battery_low` a battery counts as weak at 20 % (**Battery weak at** under **Smart home** in the Workbench).
- If zigbee2mqtt stops, DomusVox greys its devices out and says so.
- Groups and scenes of zigbee2mqtt are not shown yet.
