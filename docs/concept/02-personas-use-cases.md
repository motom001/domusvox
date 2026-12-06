# Personas and use cases

Every feature refers to a persona and a use case from this part. All personas are fictional.

## Personas

Eleven personas cover the people in the house (use), the landlord and the architect (provision) and the people behind the project (community). Two focus personas check every feature: Mara for everyday use of the tablet, Renate for getting started. Jonas and Selin additionally check every feature for accessibility: not everyone can see or hear.

![Nine personas check every feature: Mara, Renate, Lio, Greta, Jonas, Selin, Ben, Viktor and Pia (fictional, consistent illustration style; Arne, the architect, is not drawn yet)](../assets/personas/personas-overview.svg)

| Persona | Role | Language | Tech affinity | Core need | Deal breaker |
| --- | --- | --- | --- | --- | --- |
| **Mara, the resident** (focus everyday use) | lives in the house, uses the tablet daily in passing | German only | IT novice | "Is everything closed, can I go?" in 3 seconds | a single English word, jargon, long searching |
| **Renate, 68, the curious one** (focus onboarding) | retiree, owns her home, wants to map and understand her house digitally herself | German, some English | low, but eager to learn | get through onboarding calmly and without outside help, moments of success | small text, time pressure, errors with no way back |
| **Ben, the tinkerer** | runs his smart home system, sets up the twin, somewhere in Europe | English | high | map his house quickly and correctly without programming | configuration only via code |
| **Lio, the child** (10 years) | uses the tablet occasionally | German | medium, playful | light in their own room, see whether someone is home | can accidentally change important things |
| **Greta, the guest** | visitor, babysitter, house sitter | any | unknown | find light and heating without asking | sees private information of the residents |
| **Pia, the contributor** | developer from the community or co-maintainer | English | high | understand quickly, start locally, contribute safely | setup takes longer than 15 minutes |
| **Viktor, the landlord** | owns a small multi-family house with four apartments, provides the twin to his tenants as a service | German | medium | tenant changes without effort, keep an eye on building and energy, make apartments more attractive | extra work per apartment, privacy disputes, suspicion of monitoring tenants |
| **Arne, the architect** | external architect with a small office; gets a brief from a private person or a small business (often a new build or a conversion) and delivers finished plans from his standard CAD program (IFC, DWG/DXF, PDF) | German, technical jargon, some English | high in his CAD program, low in smart home | hand over his plan without redrawing it, get changes back in a format his program reads, see that the model follows the standards he knows | data lost on the way in or out, a home-made format where a standard exists, things entered by hand that official sources already provide |
| **Klaus, who needs care** (focus barrier-free conversion) | 76, has used a wheelchair since a stroke; his daughter Sabine plans the conversion of his home with him and a craftsman | German | low (Klaus), medium (Sabine) | find out what has to change so he can stay at home (wider doors, a level-access shower, a stair lift) and in which order | rules nobody explains, a plan that ignores the real house, changes that cannot be undone |
| **Jonas, who is blind** (focus accessibility) | lives in the house, blind from birth, uses smartphone and tablet with a screen reader (VoiceOver, TalkBack) and a voice assistant | German | medium, very practised with screen readers | hear the state of the house instead of seeing it: "Is everything closed, is a light on anywhere?" | operation only via image or floor plan, unlabelled buttons, information only through colour |
| **Selin, who is deaf** (focus accessibility) | lives in the house, deaf since childhood, relies on light and vibration signals | German Sign Language, written German as a second language | medium | see and feel the doorbell, smoke alarm or finished washing machine instead of hearing them | notices only as sound, long nested texts, videos without subtitles |

**What follows from this**

- **Mara:** Every UI text is translatable from the start. A German UI without English leftovers is a release criterion, checked automatically in CI.
- **Renate:** Large text and controls, high contrast, one step per screen, "Back" and "Continue later" at any time, visible progress. She is the yardstick for onboarding.
- **Ben and Pia:** Code, issues, manual and discussions in English so the international community can contribute.
- **Viktor:** The model needs levels. Building and apartment belong to the landlord and pass to the next tenant on move-out; furniture, own devices, history and documents belong to the household and are deleted or taken along on move-out. Viktor never sees his tenants' data without their consent.
- **Arne:** Standards come before our own inventions: IFC and IFCX for exchange, bSDD terms, IDS for what a handover must contain, official data instead of hand entry. Every technical term he uses has a plain word in the app and a line in the [glossary](../guides/glossary.md), later in an architect's handbook, that translates between the two ("homes speak human"). Nothing he hands over is lost silently: what DomusVox does not take over is listed.
- **Klaus:** A conversion is a branch of the house: the recorded state stays, the planned one sits next to it. A rule package (e.g. barrier-free living to DIN 18040-2) becomes a checklist with a suggestion per point, such as which side a door can be widened to or which shower fits. A hint, never a ban. Before and after can be compared and handed to the craftsman or architect.

## Use cases

**Format.** We write every use case, and every issue, from the point of view of a persona, in one of two forms:

- **As** <persona>, **I want** <...>, **so that I** <...>.
- **As** <persona>, **I have** <need or problem>, **so that I** <...>, **and what matters to me is** <...>.

The table below is the short form; the issue templates ask for the full sentence (D33).

Prioritised by release: **P1** = first release, **P2** = shortly after, **P3** = later. Each row is a candidate for a GitHub issue. The Layer column refers to the [architecture](05-architecture.md).

| ID | Persona | Use case | Layer | Prio |
| --- | --- | --- | --- | --- |
| A1 | Mara | When leaving, see whether windows/doors are open and lights are on | Presentation | P1 |
| A2 | Mara | Switch a room's light or shutter by tapping it in the floor plan | Presentation | P1 |
| A3 | Mara | Trigger the "Leaving home" scene, with a list of what is still open | Presentation | P2 |
| A4 | Mara | Get a notice that needs action (rain + window open, washing machine done) | Integrations | P2 |
| A5 | Mara | Today's energy consumption and PV yield at a glance | Integrations | P2 |
| R1 | Renate | Onboarding at her own pace: interrupt, continue later, undo any step | Data foundation | P1 |
| R2 | Renate | Scan a room with the iPhone, guided step by step with pictures and text | Data foundation | P2 |
| R3 | Renate | Large text and high contrast without having to search the settings | Presentation | P1 |
| B1 | Ben | Connect the twin to the smart home system (Homey first, then Home Assistant, MQTT and others) | Integrations | P1 |
| B2 | Ben | Upload or draw a floor plan and define rooms | Data foundation | P1 |
| B3 | Ben | Assign devices to rooms by drag and drop, with suggestions from the smart home system's areas | Integrations | P1 |
| B4 | Ben | Set up the tablet as a kiosk (full screen, screen off when nobody is around) | Presentation | P2 |
| B5 | Ben | Install an update without losing his configuration | Operations | P2 |
| B6 | Ben | Switch from 2D floor plan to 3D model | Presentation | P3 |
| B7 | Ben, Renate | Import an existing scan from a scan app such as Polycam (e.g. USDZ, glTF, OBJ, floor plan as image/DXF) | Data foundation | P2 |
| B8 | Ben, Renate | Take over furnishing from a planning app such as Sweet Home 3D instead of re-creating it (according to the [market analysis](06-market-analysis.md), Planner 5D has no reliable export) | Data foundation | P3 |
| L1 | Lio | Operate only permitted devices (own room), only view the rest | Presentation | P2 |
| G1 | Greta | Guest mode: basic functions without history, presence or cameras | Presentation | P2 |
| C1 | Pia | Clone the repo and start it locally with the demo house in one command | Operations | P1 |
| C2 | Pia | Open a pull request that is automatically checked for tests, lint, secrets and PII | Operations | P1 |
| C3 | Pia | Manual screenshots (English and German) are regenerated automatically on every release | Operations | P2 |
| G2 | Greta, Ben | Guest access via QR code or link, time-limited and revocable at any time | Presentation | P2 |
| B9 | Ben | Manage access: pair devices, assign roles, create and revoke narrowly scoped API keys | Integrations | P1 |
| A6 | Mara, Renate | Ask by voice "Is the house ready?" (Siri, Alexa, Google) and get an answer | Presentation | P2 |
| A7 | Mara | See due deadlines from Ablago in the status line ("Heating maintenance in 2 weeks") | Integrations | P2 |
| R4 | Renate | Tap a device in the floor plan and open its manual, warranty and invoice from Ablago | Presentation | P2 |
| B10 | Ben | Link devices and rooms to Ablago folders, with suggestions based on names | Integrations | P2 |
| B11 | Ben, Renate | Document a renovation: mark affected rooms, floor plan before/after, records from the Ablago renovation folder in the house chronicle | Data foundation | P3 |
| G3 | Greta | See shared operating manuals (e.g. heating, washing machine) but no private documents | Presentation | P3 |
| U1 | Ben, Renate | A new device appears in the smart home system: the twin asks "Where is it?" and you place it in the room with one tap | Integrations | P1 |
| U2 | Ben | A device disappears or does not respond for a long time: notice "removed or broken?" instead of a wrong state in the floor plan | Integrations | P2 |
| U3 | Renate | Add or move furniture: rescan a single room or place furniture by dragging, the rest of the model stays | Data foundation | P3 |
| U4 | Ben, Viktor | Renovation as a new model version: the floor plan before stays in the house chronicle, the one after becomes active (extends B11) | Data foundation | P3 |
| V1 | Viktor | Create the building and apartment model (walls, windows, heating, meters, fixtures) once and hand it to tenants as a package per apartment | Data foundation | P3 |
| V2 | Mara, Viktor | On move-out: a handover assistant deletes everything personal (furniture, own devices, history, roles, document links) and hands the building and apartment levels to the next tenant | Data foundation | P3 |
| V3 | Viktor | See building values (shared meters, heating system, stairwell); consumption of individual apartments only with the tenants' consent | Integrations | P3 |
| E1 | Mara, Viktor | See heat, electricity and water consumption per day, room or apartment, compared with the previous month | Integrations | P2 |
| E2 | Mara, Renate | Ventilation advice: "Air the bathroom for 10 minutes now", calculated from temperature, humidity and dew point (mould risk) | Presentation | P2 |
| E3 | Viktor, Ben | Describe building components: wall structure and insulation, window type and glazing, e.g. from the energy certificate or building records | Data foundation | P3 |
| E4 | Viktor, Ben | See weak spots: locate thermography images or thermal bridge reports on the component in the model; mark cold corners from sensor data | Data foundation | P3 |
| Z1 | Jonas | Read the house state with a screen reader: status line and every room as a labelled list in a sensible order; the floor plan always has a text alternative | Presentation | P1 |
| Z2 | Renate, Jonas, Lio | Operate without fine motor skills and without time pressure: large touch targets, no swipe gestures required, no time limits, everything also via keyboard or switch control | Presentation | P1 |
| Z3 | Jonas, Mara | Spoken status on tap or via voice assistant ("All windows closed, bathroom light on"), speech output locally on the tablet | Presentation | P2 |
| Z4 | Selin | Make sounds visible: doorbell, smoke alarm, water alarm or finished washing machine as flashing on the tablet, a light signal in the house and vibration on the phone | Integrations | P2 |
| Z5 | Selin, Renate, Lio | Easy Language and symbols, switchable on request; short sentences, one idea per notice | Presentation | P2 |
| Z6 | Jonas | Onboarding fully with a screen reader: enter the address, choose the apartment from a list instead of drawing on the map, create rooms by name and size | Data foundation | P2 |
| AR1 | Arne, Renate | Take over a plan from the architect's CAD program (IFC now, IFCX later); DomusVox lists what it took over and what not | Data foundation | P3 |
| AR2 | Arne | Get the changed house back as IFC with the same element IDs, so the next plan revision builds on it | Data foundation | P3 |
| AR3 | Arne, Ben | Find his technical terms in an architect's handbook: which plain word DomusVox uses for which term, and which standard sits behind it | Operations | P2 |
| AR4 | Arne, Viktor | Check a handover against a requirement list (IDS) before it is sent, and see in plain words what is still missing | Data foundation | P3 |
| K1 | Klaus | Start a barrier-free conversion as a branch of the recorded house and work through a checklist from a rule package (door widths, movement areas, thresholds), each point with a suggestion | Data foundation | P3 |
| K2 | Klaus, Renate | Swap objects for barrier-free ones (shower tray for a level-access shower, grab bars, raised toilet) and see whether the space is enough | Data foundation | P3 |
| K3 | Renate, Klaus | Hand a stair-lift company just the excerpt it needs: the staircase with number of steps, rise and going, width, turns, the floors it connects and the free space at the top and bottom, as a standard file (IFC, later IFCX) without anything else from the house | Data foundation | P3 |

![Four hallway scenes for the use cases A1, Z3, Z4 and R1](../assets/scenes/scenes-a1-z3-z4-r1.svg)

The scenes show use cases the way personas experience them. In the repo, personas and scenes are SVG files under `docs/assets/`, in the same plain style, without photos and without real people. More scenes are added with each new use case *(assumption)*.

**Proposal for release 0.1:** A1, A2, R1, R3, B1, B2, B3, B9, C1, C2, U1, Z1, Z2. This delivers a 2D floor plan with live states and switching, connected to Home Assistant, plus safe ways to contribute from day one.

*(Question)* Is 2D first and 3D later fine for you?
