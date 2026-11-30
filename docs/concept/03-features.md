# Features

Which features are needed so that the use cases from [Personas and use cases](02-personas-use-cases.md) are fulfilled? Each feature names the use cases it supports, whether it belongs in the core or in a package (see [Architecture](05-architecture.md)) and in which release it arrives.

**Rule:** Every use case has at least one feature, and we build no feature without a use case. A new feature therefore starts with a row in this table.

**Release:** 0.1 delivers all use cases with priority P1, 0.2 those with P2, "later" those with P3. The column is an order of priority, not a version roadmap: versions count up automatically, and the work is planned in goal-based milestones (see [Operations and roadmap](08-operations-roadmap.md#milestones), D39).

## Data foundation

| ID | Feature | Use cases | Core or package | Release |
| --- | --- | --- | --- | --- |
| F1 | House model with the levels building, apartment and household; rooms, windows, doors, device locations | B2, R1, V1, V2, E3 | Core | 0.1 (levels later) |
| F2 | Setup assistant: step by step, interruptible, every step reversible, usable with a screen reader | R1, Z6, B2 | Core | 0.1 |
| F3 | Building from public data: address, outline, orientation, parcel | R1, B2 | Package per data source or state | 0.2 |
| F4 | Simple floor plan: upload an image, create rooms as rectangles or by name and size | B2, Z6 | Core | 0.1 |
| F5 | Import from scan and planning apps: RoomPlan, USDZ, glTF, OBJ, DXF, Sweet Home 3D | R2, B7, B8, U3 | Package per format | 0.2 (B8, U3 later) |
| F6 | Building components and reports: wall structure, insulation, windows; locate thermography and reports in the model | E3, E4 | Fields in the core, import as package | later |
| F7 | Model versions and house chronicle: renovation as a new version, before and after comparable | U3, U4, B11 | Core | later |
| F8 | Handover: export building and apartment as a file, delete the household level | V1, V2 | Core | later |

## Integrations

| ID | Feature | Use cases | Core or package | Release |
| --- | --- | --- | --- | --- |
| F9 | Connection to smart home systems: read states, switch, trigger scenes | B1, A1, A2, A3 | Interface in the core, one package per system | My home: Homey, then Home Assistant; MQTT after evaluation, Matter later (D43) |
| F10 | Devices in the room: assignment with suggestions, detect new devices, report missing ones | B3, U1, U2 | Core | 0.1 (U2 in 0.2) |
| F11 | Notices that call for action: rain and window open, laundry done, airing, due deadline | A4, A7, E2 | Core; weather and indoor climate as packages | 0.2 |
| F12 | Signals on several channels: screen, sound, light signal in the house, vibration on the phone | Z4, A4 | Core; light and phone via the platform package | 0.2 |
| F13 | Consumption and energy: electricity, heat, water and PV per day, room or apartment | A5, E1, V3 | Package | 0.2 (V3 later) |
| F14 | Ablago connection: folders, deadlines and documents, read-only | A7, R4, B10, B11, G3 | Package | 0.2 |
| F15 | Voice assistants: Matter package with virtual sensors, Siri Shortcuts | A6, Z3 | Package | 0.2 |
| F16 | Access and roles: pair devices via QR code, roles, guest access, API keys | B9, L1, G1, G2, G3, V3 | Core | 0.1 (roles, pairing), 0.2 (guest) |

## Presentation

| ID | Feature | Use cases | Core or package | Release |
| --- | --- | --- | --- | --- |
| F17 | Hallway View: status line and 2D floor plan with live states, switching by tap, scenes | A1, A2, A3 | Core | 0.1 |
| F18 | Accessible view: equivalent list, screen reader, large text and high contrast, keyboard and switch control | Z1, Z2, R3 | Core | 0.1 |
| F19 | Easy Language as a switchable text variant | Z5 | Core | 0.2 |
| F20 | Speech output of the status, locally on the tablet | Z3 | Core | 0.2 |
| F21 | Device profile: tap a device, see state, history and documents | R4, G3 | Core; documents via F14 | 0.2 |
| F22 | Kiosk mode: full screen, screen off when nobody is around | B4 | Core | 0.2 |
| F23 | 3D view | B6 | Package | early preview page 0.4, full view later |
| F24 | Multilingual: English and German complete, more languages from the community | all | Core | 0.1 |

## Operations

| ID | Feature | Use cases | Core or package | Release |
| --- | --- | --- | --- | --- |
| F25 | Demo house and start with one command | C1 | Repo | 0.1 |
| F26 | Checks in CI: tests, lint, secret and PII scan, accessibility and translation check | C2, Z1 | Repo (GitHub Actions) | 0.1 |
| F27 | Documentation website with automatic screenshots in English and German | C3 | Repo (GitHub Actions, GitHub Pages) | 0.2 |
| F28 | Updates without losing configuration: backup and migration | B5 | Core | 0.2 |

## Coverage

All 46 use cases are assigned to at least one feature. **Release 0.1** includes eleven features: F1, F2, F4, F9, F10, F16, F17, F18, F24, F25 and F26. This fulfils all P1 use cases: A1, A2, R1, R3, B1, B2, B3, B9, C1, C2, U1, Z1 and Z2.

Each feature has a GitHub label (`feature:F17` etc.) so issues and pull requests can refer to it (D38).
