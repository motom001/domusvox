# Market analysis

The market analysis compares existing solutions, including Diorama and NextFloor for Home Assistant, and derives unique selling points, which are summarised in the [overview](01-overview.md#unique-selling-points).

What has flowed from the analysis into this concept:

- Focus on the hallway check instead of yet another 3D editor (see [Onboarding and user guidance](04-onboarding.md)).
- Scan and planning apps are connected, not rebuilt (see [Scope in the overview](01-overview.md#scope-what-we-deliberately-do-not-build)).

## Full analysis

Research as of 2026-11-30.

### Summary

A 3D house in Home Assistant now exists at least fourteen times, five of them with a built-in editor and all of them only since autumn 2026. Competing with that is not worth it. What is still open is a twin that tells you in the hallway within three seconds whether you can leave, stores knowledge about the house and works for everyone in the household without instruction. Nobody offers privacy and verifiable quality so far. Scanning and planning are handled by apps such as Polycam, RoomPlan apps or Sweet Home 3D; we import their results and rebuild neither. Project name: **DomusVox** (D32); the earlier name ideas are at the end of this page.

### Update of 2026-12-12

Twelve days after the analysis, the field keeps moving fast. Nothing changes the positioning; several details are worth taking over.

**Known projects**

| Project | Since the analysis | Worth noting for us |
| --- | --- | --- |
| [NeonPlan 3D](https://github.com/Mastershort/neonplan3d/releases) | 3.x to 4.2 | 3D view in a window of its own for a second screen; the leave check counts only doors and windows to the outside; set point sensors no longer count as room temperature; robot vacuums clean by room; own forum with voting on ideas; paid extensions can now be tried first |
| [NextFloor](https://github.com/therealMRBK/NextFloor/releases) | 0.16 to 0.39 | Moving air from fans and air conditioners in 3D, mould risk as a heat map, double tap and hold per piece, own glTF models, exact wall angles and guide lines in the editor |
| [Diorama](https://github.com/CarlesRojas/ha-diorama/releases) | 1.8 to 1.12 | Performance release with measured numbers on a slowed-down CPU (a tap beside a lamp from about 1 s to 39 ms); "requires two taps" per device; all floors stacked; tiles answer at once and roll back when the device does not |

**New on the radar**

| Project | Type | What stands out |
| --- | --- | --- |
| [Sweet Home](https://community.home-assistant.io/t/sweet-home-your-home-as-an-interactive-3d-dashboard-builds-itself-from-your-areas/1035402) | HACS card, since Nov. 2026 | Builds a house from the areas without configuration; "needs attention" list (unavailable devices, low batteries, updates); online/offline timeline per device; Zigbee mesh drawn over the house; view-only with a PIN to unlock |
| [Hauser](https://community.home-assistant.io/t/a-room-first-home-assistant-frontend-for-the-rest-of-the-household/1020977) | Self-hosted frontend, since Aug. 2026 | "Home Assistant for the person running it, Hauser for the people living in it": rooms first, layouts for wall panel and phone, setup wizard from areas. Closest to our persona approach, but without a floor plan |
| [Glow Floorplan Card](https://community.home-assistant.io/t/glow-floorplan-card-a-2d-3d-floor-plan-lit-by-your-real-lamps-turn-zoom-real-sunlight/1037232) | HACS card | 2D/3D plan lit by the real lamps and sunlight; not evaluated in detail |
| [Device Floorplan](https://community.home-assistant.io/t/device-floorplan-a-visual-floorplan-editor-and-live-dashboard-card-without-yaml-public-beta/1031497) | HACS card, public beta | Visual floor plan editor without YAML; not evaluated in detail |
| [RoomSketcher](https://www.roomsketcher.com/news-category/product-updates/) | Planning tool (web, apps), commercial | AI conversion of scanned or photographed plans into editable floor plans, 170+ electrical symbols, render styles by prompt, drawing in the browser. A planning tool, not a competitor; see the planning clients below |

What follows from it: devices that drop out or run low on battery belong in the status, an open inner door should not hold anyone back, critical devices can ask before switching, and recognising rooms on a plan photo would shorten onboarding. These ideas are now issues in the backlog.

### Update of 2026-12-18: Homescape 0.6

[Homescape](https://github.com/muratozturkdev/homescape) has grown from 0.1 to [0.6.0](https://github.com/muratozturkdev/homescape/releases/tag/v0.6.0) (2026-12-14) in six weeks: eight releases, around 280 stars instead of 24 ([simon42 article](https://www.simon42.com/homescape-grundriss-import-home-assistant/), 2026-12-17). It is still a Home Assistant app (add-on) or a folder under `/config/www`, GPL-3.0-or-later, free, and talks only to Home Assistant. The plan is stored in Home Assistant, is part of its backups and keeps a plan history.

**Floor plan import (beta)** turns a picture (PNG, JPEG, WebP, AVIF, HEIC where the browser can), a PDF page or an SVG into rooms, walls, doors and windows. According to the [import guide](https://github.com/muratozturkdev/homescape/blob/main/docs/floor-plan-import.md) everything happens in the browser; no server and no AI service is named. The steps:

1. Crop to one floor, straighten, mirror; a photo taken at a slant is corrected with four corner points.
2. Set the scale with a known length; a second length in the other direction checks it and corrects stretching.
3. Detect: "Compare plan types" tries several readings and lets you pick; options for walls, gaps, ignoring furniture and wall colour. Manual tools for missing walls, doors, windows, openings and virtual boundaries. Corrections and names survive a new detection.
4. Review: a "Things to check" list, name, type, merge or exclude rooms, place doors and windows automatically, adjust doors in a 3D preview.
5. Generate: everything becomes normal rooms and items; one undo takes back the whole import.

With a live connection a room is linked to its Home Assistant area when the match is clear; nothing is changed in Home Assistant. Limits: rooms only at right angles, one floor per run and only on an empty floor, stairs only suggested as a straight 1 × 3.2 m flight, room names and printed dimensions are not read, fixtures (toilets, sinks) not detected. Drafts stay in the browser, are not synced and not in the backup; the author of the article did not test the import himself.

**Also new in 0.6:** clicking an unbound light, plug, fan, TV or blind toggles it on screen only, so a new user can try the house before connecting anything; metres or feet; door widths 0.6 to 1.2 m; a recovery screen with reload, plan history and download of all homes; damaged plan files are refused before import.

What follows for us: the positioning does not change. Homescape stays a live dollhouse for Home Assistant only, without house knowledge, hallway check or other smart home systems. But it now does what our issue [#738](https://github.com/motom001/domusvox/issues/738) (recognise rooms on a floor plan photo) describes, and shows a workable flow: everything on the device, scale with two lengths, several readings to choose from, a check list before taking over, one undo for the whole import, corrections that survive a new detection. Its gaps are where #738 asks for more: room names and areas from the plan, non-right angles, several floors in one go, and drafts saved on the server instead of only in the browser. Trying devices before connecting is a good idea for onboarding with the demo house.

### The two starting examples

Both are free MIT projects for Home Assistant, public only since autumn 2026, and show that "draw a 3D house in your own editor" is becoming standard.

**[Diorama](https://github.com/CarlesRojas/ha-diorama)** is a HACS card by Carles Rojas ([simon42 article](https://www.simon42.com/diorama-home-assistant-3d-karte/), 2026-10-29). Rooms are drawn on a grid in the built-in full-screen editor, furniture and lamps are placed and linked to entities. Lamps light up in the model, the sun moves with the time of day, a sidebar shows widgets per device. The repo has existed since mid-September 2026 (version 1.8.29), has few stars and, according to the author, still has "rough edges".

**[NextFloor](https://github.com/therealMRBK/NextFloor)** is a HACS integration with a card, a fork of [NeonPlan 3D](https://github.com/Mastershort/neonplan3d) ([simon42 article](https://www.simon42.com/nextfloor-home-assistant-3d-plan/), 2026-11-02). Its feature set is very broad: floors, roof, garden, Sweet Home 3D import, heatmaps (temperature, humidity, CO2), time travel through the last hours, alarms, announcements, kiosk mode with night dimming and a low-power level for Fire tablets. Version 0.16.1 after just under four weeks, around 60 stars, according to the developer built entirely with AI assistance, a one-person project.

### Comparison of the alternatives

Fourteen projects, sorted by feature set and adoption. As of the end of November 2026, information from repos, forums and articles (see sources).

| Project | Type | Model created by | Technology | Licence / price | Maturity | Tablet / kiosk | Strength | Weakness |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [NeonPlan 3D](https://github.com/Mastershort/neonplan3d) | HA integration + card | Built-in editor, import from Sweet Home 3D, RoomPlan, DXF, glTF | Three.js, TypeScript | MIT, pro features and furniture paid | 1.3k stars, version 3.x | Yes, kiosk, Fire tablet level | Largest scope, many imports | Convenience behind a paywall, learning curve |
| [NextFloor](https://github.com/therealMRBK/NextFloor) | HA integration + card | Built-in editor, Sweet Home 3D import | n/a | MIT, free | Fork, 0.16, approx. 60 stars | Yes, kiosk with night dimming | Time travel, heatmaps, alarms | One-person fork, unclear maintenance |
| [Diorama](https://github.com/CarlesRojas/ha-diorama) | HACS card | Built-in grid editor | n/a | MIT, free | Since Sept. 2026, few stars | Recommended for wall tablets | Simple editor, device widgets | Young, setup takes evenings |
| [ha-floorplan](https://github.com/ExperienceLovelace/ha-floorplan) | HACS card (2D) | Draw SVG externally | SVG | Apache-2.0, free | 1.6k stars, active for years | Not described | Light, flexible, proven | No 3D, manual SVG work |
| [floor3d-card](https://github.com/adizanni/floor3d-card) | HACS card | External (Sweet Home 3D + export plugin) | Three.js, OBJ | MIT, free | 621 stars, dormant since 2024 | Limited touch | Flexible binding, model for many forks | YAML-heavy, unmaintained |
| [floor3d-card mod](https://community.home-assistant.io/t/floor3d-card-mod-updated-fork-of-the-3d-floor-plan-card-three-js-0-186-lit-3-sunlight-new-editor/1026920) | HACS card (fork) | External, editor only for bindings | Three.js 0.186, Lit 3 | MIT, free | Sept. 2026, v2.13 | Not described | Sunlight, person tracking | Model still external |
| [Floor3DX](https://community.home-assistant.io/t/floor3dx-card-the-3d-floor-plan-card-plus-two-optional-companions-a-2d-snapshot-card-and-a-learning-enabled-scheduler/1029922) | HACS card + 2D card + scheduler | External (GLB from Sweet Home 3D, Blender) | Three.js r186, Draco/KTX2 | MIT, free | Oct. 2026, v2.18 | 2D snapshot card for wall tablets | Video on surfaces, learning schedule | Compute load, YAML |
| [floor3dpro-card](https://community.home-assistant.io/t/floor3d-pro-card-game-engine-backbone-edition/975682) | HACS card | External (various CAD tools) | Three.js | MIT, free | 2026, v1.5 | Mobile profile | Many options | Stutters from approx. 6 lights, iPad editor |
| [Ready-Made 3D Floorplan](https://community.home-assistant.io/t/ready-made-3d-floorplan-for-home-assistant-physics-based-lighting-fully-offline-no-extra-tools/1012715) | HACS card (custom repo) | External (GLB from Sweet Home 3D, Blender), markers in HA edit mode | Three.js r165 | Licence not stated, free | June 2026, comments until Sept. | Runs smoothly on an old Surface wall tablet | Light simulation per luminaire, lux sensors, offline | Configuration stored only in the browser |
| [Blender house (skycryer)](https://community.home-assistant.io/t/my-house-as-a-live-3d-dashboard-blender-model-three-js-driven-by-home-assistant/1026746) | Standalone web page via HA WebSocket | Blender script from building plans, Draco glTF | Three.js 0.170, no build | Not stated, single project | Sept./Oct. 2026, no release | Tested on iPad Pro, performance documented | Clean tablet optimisation, energy, robot vacuum | Tailored to one house, Blender required |
| [Homescape](https://www.simon42.com/homescape-home-assistant-3d-puppenhaus/) | HA app (add-on) | Automatically from HA areas, procedural; since 0.6 also from a floor plan picture (beta) | Three.js, React | GPL-3.0, free | Since Nov. 2026, v0.6 (Dec.) | Wall tablet mentioned | Starts without drawing | Very young, HAOS only |
| [HA-Floorplanner](https://community.simon42.com/t/3d-floorplan-haus-zeichnen-in-3d-sehen-alles-per-klick-steuern/93733) | HA add-on / Docker | Built-in 2D editor | n/a | Open source, licence unclear | Since Oct. 2026, v4.47 | Yes, kiosk mode | Scenes and heating rules in the plan | Unfinished according to the developer |
| [Zircon3D](https://community.home-assistant.io/t/zircon3d-creating-interactive-3d-smart-home-visualizations/839679) | Add-on / Docker | Built-in designer | n/a | Commercial, free tier | Last active Aug. 2025 | Touch buggy | Heatmaps, runs on old hardware | Mouse-oriented, internet access |
| [Habitat](https://apps.apple.com/gb/app/id6790552615) | iOS/iPadOS app | LiDAR scan or floor plan import | Own ray tracer, HomeKit | Proprietary, £30/year or £80 one-off | v1.1, Aug. 2026 | iPad, Apple TV | Scanning instead of drawing, AR | Apple only, subscription, HA only optional |

Not in the table: [Digital Twin for Homey](https://homey.app/de-at/app/eu.paulkok.digitaltwin/) (display only, Homey Pro, subscription planned). The Blender house is interesting as a model for tablet performance and for the architecture as a standalone web app.

### Other products on the market

A second search based on the products above found 18 more. Most important finding: [Controller for HomeKit](https://9to5mac.com/2024/05/30/controller-for-homekit-3d-floor-plan/) is the only solution that goes from a LiDAR scan to an operable 3D house without additional tools, but only for Apple Home. SmartThings is the only major vendor with a 3D house view.

| Product | Category | System / platform | Core function | Licence | Cost |
| --- | --- | --- | --- | --- | --- |
| [Controller for HomeKit](https://apps.apple.com/de/app/controller-for-homekit/id1198176727?l=en) | Smart home visualisation | iOS, Apple Home | LiDAR scan to 3D model, operate devices directly on it, local | Proprietary | Subscription from €4.99, lifetime up to €179.99 |
| [Samsung SmartThings Map View](https://www.samsung.com/uk/support/apps-services/what-is-the-smartthings-map-view/) | Smart home visualisation | SmartThings | 3D view from a floor plan photo or sketch, energy, air quality | Proprietary | Probably in the free app (unverified) |
| [Homerise](https://apps.apple.com/de/app/homerise/id1439944386) | Smart home visualisation | iOS, Apple Home | Floor plan with widgets per zoom level, AR remote control | Proprietary | €5.99/year or €29.99 one-off |
| [Floor Plan for HomeKit](https://apps.apple.com/us/app/floor-plan-for-homekit/id1640956347) | Smart home visualisation | iOS, Apple Home | Draw a floor plan, assign devices | Proprietary | Free |
| [ioBroker VIS 3D Model Widget](https://excodibur.github.io/ioBroker.vis-3dmodel/latest/index.html) | Smart home visualisation | ioBroker | glTF model with three.js, lights and animations bound to states | Source open, licence not stated | Widget free, VIS needs a licence key |
| [openHAB Plan Page](https://www.openhab.org/docs/ui/components/oh-plan-page) | Smart home visualisation | openHAB | 2D floor plan with markers and SVG states | EPL, open source | Free |
| [openHAB 3D Smart Home (tutorial)](https://community.openhab.org/t/mainui-widgets-and-a-3d-smart-home/160477) | Smart home visualisation | openHAB | Blender model in model-viewer with hotspots | Not stated | Free |
| [FHEM FLOORPLAN](https://commandref.fhem.de/commandref_DE.html) | Smart home visualisation | FHEM | 2D floor plan with device icons (function unverified) | Open source | Free |
| [Loxone Miniserver](https://shop.loxone.com/dede/miniserver.html) | Professional smart home | Loxone | Hub with app; floor plan view not confirmed | Proprietary | €655.61 net, installation by a certified partner |
| [Gira X1](https://partner.gira.com/en/systeme/knx-system/knx-produkte/server/x1.html) | Professional smart home | KNX | Server with app, no floor plan mentioned | Proprietary | Not found |
| [Canvas](https://canvas.io/support/what-does-it-cost) | Scan app | iOS | LiDAR scan, conversion to CAD as a service | Proprietary | App free, CAD from $0.14/sq ft (2D) |
| [RoomScan Pro LiDAR](https://apps.apple.com/de/app/roomscan-lidar/id1504050801?l=en) | Scan app | iOS | RoomPlan scan, laser connection, also plots; export DXF, IFC, OBJ | Proprietary | €9.99 to €11.99/month |
| [CamToPlan](https://apps.apple.com/nz/app/id1547594886?l=en-au) | Scan app | iOS | AR and LiDAR measurement, export PDF, OBJ | Proprietary | Premium $79.99 (term unclear) |
| [IKEA Kreativ](https://www.ikea.com/gb/en/customer-service/knowledge/articles/0fc5ee6d-20g9-4c54-8b17-deb68gccc467.html) | Planning tool | iOS, web | Scan a room, place IKEA furniture | Proprietary | Free |
| [Floorplanner](https://floorplanner.com/pricing) | Planning tool | Web | 2D/3D floor plans in the browser | Proprietary | Free with 5 projects; exports via credits from $8.15 |
| [Bentley iTwin](https://developer.bentley.com/pricing/) | Professional digital twin | Web, API | Platform for building and infrastructure twins | Proprietary, parts open source | Community free; $199 to $499/month |
| [NavVis](https://www.navvis.com/pricing) | Professional digital twin | Hardware + web | Mobile laser scanners and web twin | Proprietary | On request |
| [Cupix](https://cupix.com/pricing) | Professional digital twin | Web | 360° twin for construction sites | Proprietary | On request |

Conclusion: outside Home Assistant, too, almost every solution requires a self-built model. The path without additional tools exists only in the closed Apple ecosystem. This strengthens guided onboarding with adapters for several systems as a unique selling point. openHAB, ioBroker and SmartThings are candidates for further adapters.

### Cost per solution

The software is free for all Home Assistant projects; the costs lie in hardware, add-ons and scan apps. Professional platforms cost hundreds of dollars per month and are out of the question for private households. Prices as shown on the vendors' pages on 2026-11-30, taxes as stated.

| Solution | Software | Subscription / add-on purchases | Required hardware or service |
| --- | --- | --- | --- |
| [NeonPlan 3D](https://github.com/Mastershort/neonplan3d) | Core free (MIT) | 9 pro add-ons and furniture packs as one-off purchases, prices not published | Home Assistant server |
| NextFloor, Diorama, Homescape, HA-Floorplanner, floor3d family, ha-floorplan, Ready-Made, Blender house | Free | None | Home Assistant server |
| [Zircon3D](https://community.home-assistant.io/t/zircon3d-creating-interactive-3d-smart-home-visualizations/839679) | Free tier | Paid tier, price not available | Home Assistant or Docker host |
| [Habitat](https://apps.apple.com/gb/app/id6790552615) | Freemium | £3.99/month, £29.99/year or £79.99 one-off | Apple device, with LiDAR for scanning |
| [Digital Twin for Homey](https://homey.app/de-at/app/eu.paulkok.digitaltwin/) | Currently free | Planned €9.95/year | [Homey Pro](https://homey.app/de-ch/store/product/homey) €399 |
| [Polycam](https://poly.cam/pricing) | Free (glTF only) | Basic $150/year, Business $300/year per user | LiDAR device for room scans |
| [magicplan](https://magicplan.app/pricing) | 2 projects free | Sketch $12.99/month or $129.99/year; professional plans on request | LiDAR iPhone/iPad Pro recommended |
| [Planner 5D](https://planner5d.com/de/pricing) | Free, limited | Premium $59.99/year, Professional $399.99/year | None |
| [Sweet Home 3D](https://www.sweethome3d.com/) | Free (GPL) | None | None |
| [Matterport](https://matterport.com/de/store/product/pro3-plus-package) | – | Professional plan $245/month over 24 months (bundle with Pro3 camera) | Pro3 camera in the bundle |
| HEXBEE, FINDIG, REALITIQ, Alfred Smart | – | On request only | Service or building technology |

**Base costs for a household**, independent of the visualisation:

| Item | Price | Source |
| --- | --- | --- |
| Home Assistant Green (hub) | €179 | [Nabu Casa](https://www.nabucasa.com/news/2026-01-08-green-pricing-change/) |
| Homey Pro (hub) | €399 | [Homey Store](https://homey.app/de-ch/store/product/homey) |
| Nabu Casa remote access (optional) | $65/year | [Nabu Casa](https://nabucasa.com/pricing) |
| LiDAR iPad (optional, for scanning) | from approx. $799 | [Canvas support](https://canvas.io/support/what-does-it-cost) |
| LiDAR iPhone Pro (optional, for scanning) | from €1,299 (iPhone 17 Pro at launch) | [Apple Newsroom](https://www.apple.com/de/newsroom/2025/09/apple-unveils-iphone-17-pro-and-iphone-17-pro-max-the-most-powerful-and-advanced-pro-models-ever/) |

Goal for DomusVox: €0 software, no subscription, no pro tier. The only requirements are an existing smart home hub and a tablet; a LiDAR device stays optional because the guided editor also works without a scan.

### Top 3 features per solution

The three features that shape each solution most, according to its own description and the community. Notably, almost all of them focus on light and shadow, none on a quick overview in passing.

| Solution | Feature 1 | Feature 2 | Feature 3 |
| --- | --- | --- | --- |
| NeonPlan 3D | Editor in HA with many imports (Sweet Home 3D, RoomPlan, DXF, glTF) | Live 3D for lights, blinds, climate, cameras, energy | Kiosk mode with quality level for old tablets |
| NextFloor | Time travel through the last hours | Heatmaps for temperature, humidity, CO2 | Alarms and announcements on speakers |
| Diorama | Grid editor with snapping furniture | Device widgets per room in the sidebar | Lamps light the room, the sun follows the time of day |
| ha-floorplan | Bind any SVG element to entities | Rules for colour, text, image per state | Light and fast, also as a full-screen panel |
| floor3d-card | Bind objects from Sweet Home 3D to entities | Lights, doors, blinds, colours as state | Level switcher for several floors |
| floor3d-card mod | Sunlight with shadows by sun position | Person tracking via radar sensor | New editor with tapping in the preview |
| Floor3DX | Video and images on any surface | 2D snapshot card for wall tablets | Learning schedule with simulation in the model |
| floor3dpro-card | Camera view on click | Room temperatures in the model | Mobile profile and multi-floor filter |
| Ready-Made 3D Floorplan | Light simulation per luminaire type | Lux sensors control brightness | Fully offline |
| Blender house | Model by script from building plans | Robot vacuum with live map, energy, network | Documented tablet optimisation |
| Homescape | Plan created automatically from HA areas | First-person walkthrough | People shown by motion sensors |
| HA-Floorplanner | Draw in 2D, see live in 3D | Scenes and heating rules directly in the plan | Kiosk mode for wall tablets |
| Zircon3D | Designer in the browser | Temperature heatmaps | Runs on older hardware |
| Habitat | LiDAR scan or AI floor plan recognition | Ray tracing with sunlight | AR mode and Apple TV view |

### Weaknesses from user feedback

Based on the most discussed GitHub issues (as of 2026-11-30: floor3d-card 178 issues, ha-floorplan 63, NeonPlan 3D 539, NextFloor 125, HA-Floorplanner 339, Diorama 31, Homescape 8) and the forum threads. Eight patterns repeat.

| Weakness | Evidence from feedback | What we learn from it |
| --- | --- | --- |
| Faulty geometry | NextFloor: "rooms are cut incorrectly" (23 comments), duplicate walls, windows rotated by 180°. NeonPlan: blinds on the inside, gable windows missing | Visual regression tests with several reference houses in CI |
| Slow on tablets | NextFloor: "Slow as hell", "3D view not smooth", editor sluggish since 0.26.2. floor3dpro stutters from approx. 6 lights. Floor3DX: long shader compilation | 2D as the default in the hallway, performance budget on a reference tablet as a release criterion |
| Updates break configuration | ha-floorplan 1.0.37: texts shifted (54 comments), rules break. floor3d 1.5.2: device management gone | Versioned configuration with automatic migration and tests (use case B5) |
| Assigning entities is tedious | floor3d: "Entities list incomplete" (47 comments), sensor attributes. ha-floorplan: "You need to define an entity" | Guided assignment with suggestions and immediate validation (B3) |
| Real houses are diverse | Balconies, hillside locations, spiral staircases, gable windows, open floor plans, stacked windows (HA-Floorplanner, Homescape, NeonPlan) | Do not model every detail; allow simplified representation and import details from specialist apps |
| Tied to one platform | Homescape: requests for OpenHAB and Docker. HA-Floorplanner: container without Supervisor | Adapter per smart home system, also runs as a standalone container |
| Features behind a paywall | NeonPlan: multimedia only in Pro (15 comments) | Everything open source, no pro tier |
| State is wrong | NeonPlan: garage door shown open on the phone although closed | One source of state, end-to-end tests with a simulated smart home |

Then there is maintenance: floor3d-card has been dormant since 2024, several newcomers are one-person projects. For us this means: at least two maintainers from the start and a structure that makes it easy for others to join.

### External tools and how we avoid them

Anyone who wants to reach the full target picture with today's solutions, from the address to a furnished, connected house, needs 3 to 7 additional tools depending on the solution. Even the solutions with a built-in editor do not cover the address, location and plot steps at all.

| Solution | External tools for the model | Additionally for the target picture | Total |
| --- | --- | --- | --- |
| ha-floorplan | SVG editor (Inkscape), image editor (GIMP) for backgrounds, text editor for YAML | Map service, geoportal for the parcel | 5 |
| floor3d-card, floor3d mod, floor3dpro | Sweet Home 3D with export plugin, often Blender, obj2gltf, YAML editor | Map service, geoportal, image editor for textures | 6 to 7 |
| Floor3DX, Ready-Made 3D Floorplan | Sweet Home 3D or Blender, compression tool (Draco/KTX2), YAML editor | Map service, geoportal | 4 to 5 |
| Blender house | Blender, Python script, web server | Map service, geoportal | 5 |
| NeonPlan 3D, NextFloor | None; Sweet Home 3D or scan app optional | Map service, geoportal, scan app | 2 to 3 |
| Diorama, HA-Floorplanner, Homescape | None | Map service, geoportal, scan app | 3 |
| Habitat | None (LiDAR device required) | Map service, geoportal, Home Assistant optional | 2 to 3 |

How we avoid these dependencies:

| Step in the target picture | Needed today | Our way |
| --- | --- | --- |
| Address, location, orientation, parcel | Map service and geoportal by hand | Automatically during onboarding from open data (e.g. OpenStreetMap, official geodata of the federal states where freely available) |
| Mark your own area | Image editing or drawing | Tap and name it directly on the map |
| Capture the interior | CAD (Sweet Home 3D), Blender or scan app | Simple room editor in onboarding; scans and plans are imported directly and converted in the browser |
| Convert and compress formats | obj2gltf, Draco or KTX2 tools | Conversion built into the import, no command line |
| Furnishing, colours, textures | Image editing (GIMP), furniture catalogues | Slim library and colour picker built in |
| Assign devices | YAML in a text editor | Graphical assignment with suggestions from the smart home system |

Goal: zero required tools apart from the browser and the existing smart home system. Scan apps stay optional, for anyone who wants to measure more precisely.

### Fit per use case

Mapping to the use cases from [Personas and use cases](02-personas-use-cases.md). **Must** means: we depend on it. **Can** means: usable as an import source, building block or model. **Should not** means: unsuitable or contradicts personas and scope.

| ID | Use case | Must | Can | Should not |
| --- | --- | --- | --- | --- |
| A1 | When leaving: windows, doors, lights | Smart home system as data source | 2D approach of ha-floorplan, snapshot card of Floor3DX as a model | Heavy 3D cards (floor3dpro, NextFloor): too slow for 3 seconds |
| A2 | Switch lights, shutters in the floor plan | Smart home system | Gestures from NextFloor (tap, swipe dims), widgets from Diorama | Homey Digital Twin: display only |
| A3 | "Leaving home" scene | Scenes in the smart home system | Scenes in the plan in HA-Floorplanner as a model | Our own scene engine |
| A4 | Notices that need action | Automations of the smart home system | Alarms from NextFloor as a display model | Our own alarm logic |
| A5 | Today's energy and PV | Energy data of the smart home system | Energy view of the Blender house, consumption per zone at Alfred Smart | Professional platforms (FINDIG, Alfred Smart) as a building block |
| R1 | Onboarding at her own pace | – | Start from areas (Homescape), 2D editor (HA-Floorplanner) as a model | Sweet Home 3D or Blender as a required step |
| R2 | Scan a room with the iPhone | Apple RoomPlan or a scan app (our own scanning technology is ruled out) | Polycam (glTF free) | magicplan (cloud, renovation focus), service providers such as HEXBEE |
| R3 | Large text, high contrast | – | No alternative offers a model | 3D as the only view |
| B1 | Connect to the smart home system | Home Assistant WebSocket API, Homey API | Architecture of the Blender house (own web app) | Tied to HA only as a HACS card |
| B2 | Upload or draw a floor plan | – | Editors of Diorama and HA-Floorplanner as a model, Sweet Home 3D as import | SVG by hand in Inkscape (the ha-floorplan way) |
| B3 | Assign devices to rooms | Areas interface of the smart home system | Homescape (from areas), tapping in the preview (floor3d mod) | YAML assignment like floor3d-card |
| B4 | Tablet as kiosk | – | Kiosk modes of NeonPlan and NextFloor as a model | Apple-only solutions such as Habitat |
| B5 | Update without losing configuration | – | Lessons from ha-floorplan 1.0.37 | Storing configuration only in the browser (Ready-Made 3D Floorplan) |
| B6 | Switch from 2D to 3D | – | Three.js, compression like Floor3DX, optimisation of the Blender house | Ray tracing like Habitat: too heavy for the tablet |
| B7 | Import a scan | Open formats USDZ and glTF | Polycam, RoomPlan apps, Matterport or IFC data | – |
| B8 | Take over furnishing from a planning app | – | Sweet Home 3D (OBJ, offline) | Planner 5D: export only in Professional, formats unclear |
| L1 | Child operates only permitted devices | Users and permissions of the smart home system | Visibility and read-only per entity (NextFloor issue) as a model | – |
| G1 | Guest mode | – | No alternative offers a model | Camera images as in floor3dpro or Zircon3D |
| C1 | Start the demo house with one command | – | Online demos of NeonPlan and HA-Floorplanner as a model | Real house data in the repo |
| C2 | PR with automatic checks | GitHub Actions | Test setup of ha-floorplan (Jest, Playwright) | – |
| C3 | Generate screenshots automatically | Playwright or similar | – | Manual screenshots |

Two conclusions for the concept: R3 and G1 have no model in any alternative and thus support the unique positioning. B8 should switch to Sweet Home 3D, since Planner 5D currently offers no reliable export.

### Scan and planning clients

These apps capture or plan the house but show no live states. They are suppliers, not competitors: we should import their exports instead of rebuilding scanning or planning.

| App | Captures the house by | Export | Price | Account / cloud | Role for us |
| --- | --- | --- | --- | --- | --- |
| [Polycam](https://apps.apple.com/de/app/polycam-3d-scans-grundrisse/id1532482376) | LiDAR room scan, photogrammetry, Gaussian splats | Free: glTF only; from Basic: OBJ, FBX, USDZ, DXF, SVG, PDF etc. ([pricing](https://poly.cam/pricing)) | Free with limits; Basic $150/year | Scans on Polycam servers | Import glTF: quick path to a 3D model |
| Apple [RoomPlan](https://developer.apple.com/documentation/roomplan) | LiDAR scan, recognises walls, doors, windows, furniture as components | USD/USDZ with parametric data | Framework, included in many apps | Local on the device | Preferred import: structured rooms instead of just a mesh |
| [magicplan](https://magicplan.app/) | LiDAR sketch or manually with a laser | PDF reports, share link; 3D formats not mentioned | 2 projects free, then per project | Cloud login required | Unsuitable: geared towards damage restoration |
| [Planner 5D](https://planner5d.com/de/mobile/ios) | Drawing, AI recognition of uploaded plans | Renderings; CAD export only in Professional, formats unclear ([pricing](https://planner5d.com/de/pricing)) | Free, limited; Premium from $60/year | Account and cloud required | Inspiration only: export too unclear |
| [Sweet Home 3D](https://www.sweethome3d.com/features/) | Drawing, floor plan image as a template | OBJ, PDF, SVG, images | Free, GPL v2 | Offline, no account | Preferred import for drawn plans, many HA cards already use it |
| [RoomSketcher](https://www.roomsketcher.com/features/) | Drawing in the browser or app, AI conversion of scanned or photographed plans | Images, PDF; 3D formats not mentioned | Free with limits, Pro and Team as subscription | Account and cloud required | Inspiration only: plan recognition as a model for our own onboarding, no import |

Recommendation: support two import paths, RoomPlan/USDZ for scanned rooms and Sweet Home 3D or glTF for drawn plans. Both work without a cloud account and fit the privacy goal. Polycam scans can be taken over as glTF for free but live on third-party servers; the manual should say so clearly.

### Professional digital twin platforms

None of these five solutions targets private households; none mentions prices, open source or local data storage. They do show, however, what a "real" twin includes, and thereby confirm house memory as a unique selling point in the private sector.

| Vendor | Target group | Twin includes | Model created by | Transferable to private households |
| --- | --- | --- | --- | --- |
| [HEXBEE](https://hexbee.de/3d-mapping/) | Construction, energy, infrastructure, facility management | Point clouds, meshes, CAD, IFC, thermography | Drone, LiDAR, SLAM (service) | Thermography of the envelope as a layer; professional scans as an import source (glTF, IFC) |
| [Matterport](https://matterport.com/de/learn/digital-twin) | Real estate, construction, industry | Walkable 3D for sharing | Not stated (own cameras) | Shareable view for guests or tradespeople, without live data |
| [FINDIG](https://findig-projekt.de/digitaler-zwilling-gebaeude/) | Non-residential buildings, renovation | Building services, energy values, costs, data sheets, maintenance intervals | Leica laser scan, Revit | Maintenance and data sheets at the device; basis for renovation planning |
| [Alfred Smart](https://alfredsmart.com/de/plattform/digitaler-zwilling/) | Housing industry, offices, hotels | Consumption, occupancy, access, indoor climate per zone, warnings | No scan; measurement data from KNX, Modbus, M-Bus | Consumption per room and presence, warning on unusual consumption |
| [REALITIQ](https://www.realitiq.com/funktionen/digitale-zwillinge/) | Developers, estate agents, interior design | Floor plan, furniture, textures, sockets, radiators, AR, 360° tours | Scan or import, editor | Compass and sunlight in the room, try furniture via AR |

Impact on the concept:

- **USPs:** House memory (point 2) is strengthened. Professionals link maintenance, data sheets and consumption to the room; privately this exists only in our solution. New idea: link energy per room with presence and report outliers.
- **Onboarding:** Orientation and sun position follow from the address, as with REALITIQ. Existing professional scans (Matterport, IFC from planning offices) should count as a further import source.
- **Scope:** unchanged. Building design, BIM editing, thermography analysis and services stay out; we can display their results.

### Gaps in the market

The 3D editor is no longer a differentiator: between September and November 2026 alone, five new projects with a built-in editor appeared. Other things are still open.

- **Remote control instead of twin.** All projects show the current state and switch devices. None captures knowledge about the house (wiring, fuses, maintenance, device manuals, history). Only NextFloor has a short time travel.
- **Built by tinkerers for tinkerers.** No project mentions personas or usability tests. Housemates, children and guests do not appear in any documentation. According to simon42, setup costs "one or two evenings".
- **No hallway scenario.** Kiosk modes exist (NeonPlan, NextFloor, HA-Floorplanner), but no view for a glance in passing: can I leave the house? What happened while I was away?
- **Sustainability unclear.** Most newcomers are one-person projects at version 0.x, some fully AI-generated. The original floor3d-card has been dormant since 2024. Automated tests or performance budgets are documented nowhere.
- **Privacy is not a topic.** A floor plan with cameras, locks and presence is sensitive. No project describes how this data is protected; Zircon3D even accesses the internet.
- **Documentation outdated.** Manuals consist of a README and forum threads, without current screenshots.

### Possible unique selling points

Proposal: do not compete on the 3D editor, but on everyday usefulness, house knowledge and demonstrable quality. The first three points carry the profile, the rest support it.

1. **The three-second hallway glance.** A start view for the moment at the front door: open windows, lights on, running appliances, waste collection, weather. The tablet detects approach and shows what fits when leaving and when coming home. 3D only where it helps orientation.
2. **A real memory of the house.** Besides live states, also knowledge: which fuse belongs to which room, where wiring runs, when smoke detectors or heating are serviced, manuals and invoices at the device, history over months, energy per room with a notice about outliers. Professional platforms such as FINDIG or Alfred Smart do this for commercial buildings; nobody offers it privately.
3. **Built for everyone in the household.** Developed along personas (residents, children, guests, tradespeople), usable without instruction. The goal is that no manual is needed.
4. **Privacy as a design principle.** House data stays local and never belongs in the repo; development and demo run with a fictional example house. Secret and PII scanning in CI, sensitive elements (cameras, locks) can be hidden in the hallway.
5. **Quality you can verify.** Automated UI tests, a performance budget on a reference tablet in GitHub Actions and a manual whose screenshots are regenerated on every release.
6. **Guided start from the address to the twin.** No competitor starts with the address. We fetch public data (map, building outline, orientation, parcel), let you mark your own area (house, apartment, shared garden) and then guide you through the interior, furnishing and connection to Home Assistant, Homey or other systems. Existing plans and iPhone scans are imported instead of redrawn.

Open question for the operating model: a standalone web app with adapters per smart home system (obvious, since Home Assistant and Homey are to be connected) or a card inside a single system.

### Scope: what we deliberately do not build

The twin shows, remembers and guides; capturing, planning, controlling and automating are left to existing tools. Each point below is a proposal for discussion.

| Out of scope | Why | Instead |
| --- | --- | --- |
| Our own CAD editor for construction drawings | Market is full, high effort | Guided, simple setup in onboarding plus import from scan and planning apps |
| Our own scanning technology | Specialised apps solve this better | Guidance and import for iPhone scans (RoomPlan, Polycam) |
| Photorealistic rendering, large furniture catalogue | No value in passing, costs tablet performance | Simple furnishing (furniture, colours, textures) with a slim library; detailed planning in Planner 5D or Sweet Home 3D |
| Device connectivity and automations | Duplicate logic, hard to maintain | The existing smart home system (Home Assistant, Homey etc.) stays the hub; connection via adapters per system |
| Alarm or security system | Liability, certification, availability | Display only; alerting stays in the smart home system or the alarm system |
| Video from cameras in the hallway | Privacy for guests and housemates | Status only ("camera active"), image in the smart home system's app |
| Cloud service, accounts, remote access | House data never leaves the home network | Public data (maps, parcels) is only fetched, nothing is uploaded; remote access via the smart home system |
| Phone app as the main interface | Phone operation is faster in the smart home apps | Focus on the wall tablet |
| Building design, BIM, energy consulting | Specialist software, different audience | Display data only, do not edit it |
| Managing several buildings, tenants, payment functions | One household, open source | Shared areas (garden, stairwell) are marked, not managed |

### Name ideas for the repo

The names follow the unique selling points, not the 3D aspect. Availability on GitHub checked by name search on 2026-11-30; trademarks not checked.

| Name | Idea behind it | Taken on GitHub? |
| --- | --- | --- |
| housetwin | English, internationally understandable, says what it is | Exact name free; a few small "house-twin" repos without stars |
| hauszwilling | Direct, German ("house twin") | Free (0 hits) |
| flurfunk | The hallway tablet tells what is going on in the house (German for "grapevine") | 16 repos, other topics (chat, audio) |
| hauskompass | Orientation when leaving and coming home ("house compass") | 1 repo, building renovation |
| hausbuch | Memory of the house, like a land register ("house book") | 7 small repos, mostly household budget books |
| hausgeist | Invisible helper in the house ("house spirit") | Taken, including an HA wall tablet project |

This list reflects the state of the analysis. **DomusVox** has since been decided (D32, see [Decision log](09-decision-log.md)).

### Sources

- [simon42: Diorama](https://www.simon42.com/diorama-home-assistant-3d-karte/)
- [simon42: NextFloor](https://www.simon42.com/nextfloor-home-assistant-3d-plan/)
- [simon42: Homescape](https://www.simon42.com/homescape-home-assistant-3d-puppenhaus/)
- [simon42: Homescape floor plan import](https://www.simon42.com/homescape-grundriss-import-home-assistant/)
- [simon42 forum: HA-Floorplanner](https://community.simon42.com/t/3d-floorplan-haus-zeichnen-in-3d-sehen-alles-per-klick-steuern/93733)
- [GitHub: NeonPlan 3D](https://github.com/Mastershort/neonplan3d/wiki)
- [GitHub: floor3d-card](https://github.com/adizanni/floor3d-card)
- [GitHub: ha-floorplan](https://www.github.com/ExperienceLovelace/ha-floorplan)
- [HA forum: floor3d-card mod](https://community.home-assistant.io/t/floor3d-card-mod-updated-fork-of-the-3d-floor-plan-card-three-js-0-186-lit-3-sunlight-new-editor/1026920)
- [HA forum: Floor3DX](https://community.home-assistant.io/t/floor3dx-card-the-3d-floor-plan-card-plus-two-optional-companions-a-2d-snapshot-card-and-a-learning-enabled-scheduler/1029922)
- [HA forum: floor3dpro-card](https://community.home-assistant.io/t/floor3d-pro-card-game-engine-backbone-edition/975682)
- [HA forum: Zircon3D](https://community.home-assistant.io/t/zircon3d-creating-interactive-3d-smart-home-visualizations/839679)
- [HA forum: Blender house with three.js](https://community.home-assistant.io/t/my-house-as-a-live-3d-dashboard-blender-model-three-js-driven-by-home-assistant/1026746)
- [HA forum: Ready-Made 3D Floorplan](https://community.home-assistant.io/t/ready-made-3d-floorplan-for-home-assistant-physics-based-lighting-fully-offline-no-extra-tools/1012715)
- [App Store: Habitat](https://apps.apple.com/gb/app/id6790552615)
- [Homey: Digital Twin](https://homey.app/de-at/app/eu.paulkok.digitaltwin/)

Scan and planning clients: [Polycam App Store](https://apps.apple.com/de/app/polycam-3d-scans-grundrisse/id1532482376), [Polycam pricing](https://poly.cam/pricing), [Apple RoomPlan](https://developer.apple.com/documentation/roomplan), [magicplan](https://magicplan.app/), [Planner 5D iOS](https://planner5d.com/de/mobile/ios), [Planner 5D pricing](https://planner5d.com/de/pricing), [Sweet Home 3D features](https://www.sweethome3d.com/features/).

Professional platforms: [HEXBEE](https://hexbee.de/3d-mapping/), [Matterport](https://matterport.com/de/learn/digital-twin), [FINDIG](https://findig-projekt.de/digitaler-zwilling-gebaeude/), [Alfred Smart](https://alfredsmart.com/de/plattform/digitaler-zwilling/), [REALITIQ](https://www.realitiq.com/funktionen/digitale-zwillinge/).
