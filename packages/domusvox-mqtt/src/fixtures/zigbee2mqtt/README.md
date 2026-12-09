# zigbee2mqtt fixtures

Messages as zigbee2mqtt 2 sends them to the MQTT broker (`bridge/devices`,
`bridge/state`, device states and availability), anonymised and shortened to
the fields DomusVox reads: made-up IEEE addresses, names from the demo house,
made-up values. No real device, network or home appears here.

- `bridge-devices.json`: the retained device list, one of each kind DomusVox
  shows (light, two-channel switch, plug with power meter, shutter, window
  contact, temperature and humidity sensor, water leak sensor, thermostat),
  plus the coordinator and a device without a definition, which are left out.
- `messages.json`: what follows on the broker, in order, as topic and payload.
