# Topics

Electrical, water, heating, gas, network and the workshop are **topics**. A topic appears only when someone switches it on, so a home is never cluttered with services nobody there looks after. Guiding question: Mara never sees a fuse box she did not ask for, and Ben says "I am working on the electrics now" with one tap.

The word is "topic" ("Thema" in German). "Perspective" stays reserved for the review perspectives in the [guidelines](07-guidelines.md).

## Two questions, two places

| | Which topics does this home have? | What am I working on right now? |
| --- | --- | --- |
| Where | Workbench → "Customise the Workbench" (a link below the line in the views column) | The "Topic" menu in the floor plan editor's bar, next to floor and 2D/3D |
| Element | Checkboxes "for everyone" and "only for me", save bar (as in Ablago #281) | Menu with ticked rows (like "Display") |
| Kept | In the house for everyone (`House.topics`); "only for me" on the device | On the device, until changed |
| Without a choice | No topic; the menu is not there | "Everything" |
| Acts on | The groups in the views column, the choices of the menu | Layers, catalogue, line tool and check in the floor plan |

Hiding a topic switches nothing off: what was entered stays, and links and the search still lead there. A hidden topic with something entered (a fuse box, a network device) is marked "set up, but hidden".

## What a topic brings

A topic is a short description in the core (`packages/core/src/topics.ts`), not a screen of its own. Packages from the registry can bring topics of their own or add to a built-in one (more views, categories or bar controls). They name them in their manifest under `topics`; the Garden topic (plants, beds, watering, rain) comes this way with the `garden` package, so the built-in list stays at seven.

| Topic | Line kinds | Catalogue categories | Views | Trades (D63) |
| --- | --- | --- | --- | --- |
| Electrical | electrical, conduit | electrical, lighting | fuse box | electrical |
| Water | water | plumbing, bathroom | – | water |
| Heating | heating | heating | – | heating |
| Gas | gas | gas | – | gas |
| Network | network, conduit | network | – | network |
| Workshop | compressed air | workshop | – | other |

At most seven topics stand in the list at once (Ablago C2).

## Choosing a topic in the floor plan

1. **Layers:** the topic's service lines are on, all other kinds off. Furniture stays visible but faint, walls and rooms stay as they are. Every layer can still be switched on its own.
2. **Catalogue:** it opens with the topic's categories, marked with the label "Topic Electrical" and a button "All categories"; nothing is hidden.
3. **Tools:** the line tool starts with the topic's first line kind; the check lists the topic's findings first.
4. **Back:** "Everything" in the same menu brings the layers back as they were.

The status line says what changed in words ("Topic Electrical: electrical lines and conduits on, 3 other kinds off"). Opening a view of a topic (the fuse box) chooses that topic.

## Home stays calm

Home has no topic menu. Its views of a topic (the fuse box at home) appear only while the topic is shown; "More information" offers a topic's layers only then. The help for "a breaker tripped" stays reachable through the search for everyone.

## Elements

Nothing new: checkboxes in a field group with the save bar, a menu with ticked rows, labels without a frame, the package chip for topics from packages, a link to "Customise the Workbench" ([Interaction elements](10-interaction.md)). Colours stay reserved for states; only the service lines keep their colour per kind.
