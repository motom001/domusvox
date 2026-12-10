import {
  refreshContacts,
  PROTECTIVE_KINDS,
  activeHome,
  cableText,
  circuitsOf,
  electricalOf,
  fits,
  localize,
  modulesOn,
  newElectricalId,
  putBoard,
  putModule,
  removeBoard,
  removeModule,
  usualWidth,
  type BoardModule,
  type DistributionBoard,
  type House,
  type ModuleKind,
  MAX_ROWS,
} from "@domusvox/core";
import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import {
  FILTER_FROM_ROWS,
  SortHeader,
  TableFilter,
  matchesFilter,
  useTableSort,
} from "../components/SortableTable.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { BoardForm } from "./BoardForm.tsx";
import { AddPicker } from "./AddPicker.tsx";
import { LitBox } from "./BoardOverview.tsx";
import { copyBeside, freeFrom, stepTarget } from "./group.ts";
import { BoardList } from "./BoardList.tsx";
import { BoardView, type Armed } from "./BoardView.tsx";
import { ModuleDetails, canHangOn, withValue } from "./ModuleDetails.tsx";
import { PartMenu, type PartAction } from "./PartMenu.tsx";
import { outageOf } from "./checks.ts";
import { CircuitsPanel, SwitchesPanel } from "./CircuitsPanel.tsx";
import { ModuleInfo, feedsText } from "./ModuleInfo.tsx";
import { Recognize } from "./Recognize.tsx";
import { Documents } from "./Documents.tsx";
import { SingleLineDiagram } from "./SingleLineDiagram.tsx";
import { Tripped } from "./Tripped.tsx";
import { Sticker } from "./Sticker.tsx";
import { WhoToCall } from "../contacts/WhoToCall.tsx";
import { loadContacts } from "../contacts/store.ts";
import { PALETTE, kindName, moduleText } from "./texts.ts";
import { useRailDrag } from "./useRailDrag.ts";
import { planHref } from "../plan-editor/plan-links.ts";

const MODE_KEY = "domusvox.fuseBox.mode";

/** Look or change, as last chosen on this device. */
function readMode(): string | null {
  try {
    return localStorage.getItem(MODE_KEY);
  } catch {
    return null;
  }
}

function writeMode(mode: "view" | "edit") {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Without storage the choice lasts for this page only.
  }
}

/**
 * The fuse box in the Workbench (#440): the board as it hangs on the wall,
 * rows of DIN rail with their module widths; modules are dragged in from the
 * palette (finger or mouse), or tapped and then placed with a tap on a free
 * place, or moved with the arrow keys.
 */
export function FuseBox({
  initialLanguage,
  atHome = false,
}: {
  readonly initialLanguage: Language;
  /** In Home the box is only shown: what each part is for, to find the right breaker (#440). */
  readonly atHome?: boolean;
}) {
  const area = atHome ? "home" : "workbench";
  const current = atHome ? "fuse-box-home" : "fuse-box";
  const [language, setLanguage] = useState(initialLanguage);
  const t = useMemo(() => createTranslator(language), [language]);
  const index = useMemo(loadHomes, []);
  const open = activeHome(index);
  const [house, setHouse] = useState<House | undefined>(() => {
    const own = loadOwnHouse();
    return own.kind === "mine" ? own.house : undefined;
  });
  const boards = house ? electricalOf(house).boards : [];
  // "?board=": the box a sticker on its door opens (#462).
  const [boardId, setBoardId] = useState<string | undefined>(
    () => new URLSearchParams(window.location.search).get("board") ?? boards[0]?.id,
  );
  const board = boards.find((b) => b.id === boardId) ?? boards[0];
  const [editing, setEditing] = useState<"new" | "board" | undefined>(
    boards.length === 0 && !atHome ? "new" : undefined,
  );
  // "?part=": a part chosen from elsewhere, e.g. a finding on the checks page.
  const [selected, setSelected] = useState<string | undefined>(
    () => new URLSearchParams(window.location.search).get("part") ?? undefined,
  );
  const [armed, setArmed] = useState<Armed | undefined>();
  const [message, setMessage] = useState<string>("");
  const [undo, setUndo] = useState<House | undefined>();
  // Choosing in the box what hangs on a part (#617 review): taps toggle instead of choosing.
  const [assigning, setAssigning] = useState<string | undefined>();
  /** The part whose outage is shown: what goes dark when it is off. */
  const [outage, setOutage] = useState<string | undefined>();
  // Look or change (#654): a tablet in the hallway may only look; the choice stays on this device.
  const [mode, setModeState] = useState<"view" | "edit">(() =>
    readMode() === "view" ? "view" : "edit",
  );
  const setMode = (next: "view" | "edit") => {
    setModeState(next);
    writeMode(next);
    setArmed(undefined);
    setAssigning(undefined);
    setMenu(undefined);
  };
  const viewing = atHome || mode === "view";
  // The box as it hangs, or as a plain list (#654).
  const [show, setShow] = useState<"box" | "list">("box");
  // The part picker at a "+" in the box, or undefined.
  const [adding, setAdding] = useState<{ row: number; slot: number } | undefined>();
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | undefined>();
  const closeMenu = useCallback(() => {
    setMenu(undefined);
  }, []);
  const closeAdding = useCallback(() => {
    setAdding(undefined);
  }, []);

  useEffect(() => {
    if (!assigning) return;
    const done = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAssigning(undefined);
    };
    window.addEventListener("keydown", done);
    return () => {
      window.removeEventListener("keydown", done);
    };
  }, [assigning]);

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.fuseBox"), open?.name ?? null);
  }, [language, t, open?.name]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "electrical");
    setHouse(next);
  };

  // A number changed in the contacts of another home reaches this one, too.
  useEffect(() => {
    if (!house) return;
    const next = refreshContacts(house, loadContacts());
    if (next !== house) save(next);
    // Once when the page opens.
  }, []);

  const place = (target: { row: number; slot: number }, what: Armed): boolean => {
    if (!house || !board) return false;
    if (what.type === "kind") {
      const width = usualWidth(what.kind);
      if (!fits(house, board.id, { ...target, width })) {
        setMessage(t("fuse.noRoom", { count: width }));
        return false;
      }
      const module: BoardModule = {
        id: newElectricalId(house, "module"),
        boardId: board.id,
        row: target.row,
        slot: target.slot,
        width,
        kind: what.kind,
      };
      save(putModule(house, module));
      setSelected(module.id);
      setMessage(t("fuse.placed", { what: kindName(what.kind, t), row: target.row + 1 }));
      return true;
    }
    const module = electricalOf(house).modules.find((m) => m.id === what.moduleId);
    if (!module) return false;
    if (!fits(house, board.id, { ...target, width: module.width }, module.id)) {
      setMessage(t("fuse.noRoom", { count: module.width }));
      return false;
    }
    save(putModule(house, { ...module, ...target }));
    setSelected(module.id);
    setMessage(t("fuse.moved", { row: target.row + 1, slot: target.slot + 1 }));
    return true;
  };

  const drag = useRailDrag(house, board?.id, (target, what) => {
    if (place(target, what)) setArmed(undefined);
  });

  const header = (
    <AppHeader
      area={area}
      t={t}
      language={language}
      onLanguage={setLanguage}
      homeName={open?.name ?? null}
    />
  );

  if (!house) {
    return (
      <>
        {header}
        <Workspace area={area} current={current} t={t}>
          <div class="fuse-box">
            <h1>{t("view.fuseBox")}</h1>
            <p>
              {t("fuse.noHome")} <a href="./setup.html">{t("view.setup")}</a>
            </p>
          </div>
        </Workspace>
      </>
    );
  }

  const modules = board ? modulesOn(house, board.id) : [];
  const chosen = modules.find((m) => m.id === selected);
  // What hangs on the chosen part, and what it hangs on: outlined in the box.
  // While an outage is shown: everything that goes dark with the chosen part.
  const dark = outage === chosen?.id && chosen ? outageOf(house, chosen.id) : undefined;
  const related = new Set(
    dark
      ? dark.modules.map((m) => m.id)
      : chosen
        ? modules.filter((m) => m.fedBy === chosen.id || m.id === chosen.fedBy).map((m) => m.id)
        : [],
  );
  const remove = (module: BoardModule) => {
    setUndo(house);
    save(removeModule(house, module.id));
    setSelected(undefined);
    setAssigning(undefined);
    setMessage(t("fuse.removed", { what: moduleText(house, module, t, language) }));
  };
  /** In the box, a tap on a part hangs it on the part being assigned, or takes it off again. */
  const toggleHanging = (id: string) => {
    const holder = modules.find((m) => m.id === assigning);
    const part = modules.find((m) => m.id === id);
    if (!holder || !part || part.id === holder.id) {
      setAssigning(undefined);
      return;
    }
    const holderText = moduleText(house, holder, t, language);
    const partText = moduleText(house, part, t, language);
    if (part.fedBy === holder.id) {
      save(putModule(house, withValue(part, "fedBy", undefined)));
      setMessage(t("fuse.assignOff", { part: partText, holder: holderText }));
    } else if (canHangOn(part.kind, holder.kind) && holder.fedBy !== part.id) {
      save(putModule(house, { ...part, fedBy: holder.id }));
      setMessage(t("fuse.assignOn", { part: partText, holder: holderText }));
    } else {
      setMessage(t("fuse.assignNo", { part: partText, holder: holderText }));
    }
  };
  const act = (id: string, action: PartAction) => {
    const module = modules.find((m) => m.id === id);
    setMenu(undefined);
    if (!module || !board) return;
    if (action === "edit") choose(id);
    else if (action === "move") {
      setSelected(id);
      setArmed({ type: "move", moduleId: id });
      setMessage(t("fuse.pickPlace", { what: moduleText(house, module, t, language) }));
    } else if (action === "duplicate") {
      const copy = copyBeside(house, board, module, newElectricalId(house, "module"));
      if (!copy) {
        setMessage(t("fuse.noRoom", { count: module.width }));
        return;
      }
      save(putModule(house, copy));
      choose(copy.id);
      setMessage(
        t("fuse.copied", {
          what: moduleText(house, module, t, language),
          row: copy.row + 1,
          slot: copy.slot + 1,
        }),
      );
    } else if (action === "assign") {
      setSelected(id);
      setArmed(undefined);
      setAssigning(id);
      setMessage(t("fuse.assignStart", { holder: moduleText(house, module, t, language) }));
    } else if (action === "outage") {
      setSelected(id);
      setArmed(undefined);
      setOutage(id);
      const { circuits } = outageOf(house, id);
      const what = moduleText(house, module, t, language);
      setMessage(
        circuits.length === 0
          ? t("fuse.outageNone", { part: what })
          : t("fuse.outage", {
              part: what,
              circuits: circuits.map((c) => localize(c.name, language)).join(", "),
            }),
      );
    } else remove(module);
  };
  const choose = (id: string | undefined) => {
    if (assigning && id) {
      toggleHanging(id);
      return;
    }
    setSelected(id);
    setArmed(undefined);
    setOutage(undefined);
    // The answer to a tap shows next to the box; under it on a narrow screen, so bring it into view.
    if (id)
      requestAnimationFrame(() => {
        document.querySelector(".fuse-box__side")?.scrollIntoView({ block: "nearest" });
      });
  };

  return (
    <>
      {header}
      <Workspace area={area} current={current} t={t}>
        <div class="fuse-box">
          <h1>{t("view.fuseBox")}</h1>
          <UpdateNotice t={t} />
          <p>{atHome ? t("fuse.introHome") : t("fuse.intro")}</p>
          {/* Scanned at the box: who to call comes first. */}
          {atHome && <WhoToCall house={house} editable={false} t={t} onHouse={save} />}
          {atHome && boards.length === 0 && (
            <p>
              {t("fuse.noBoardYet")} <a href="./fuse-box.html">{t("fuse.setUpInWorkbench")}</a>
            </p>
          )}

          {viewing && boards.length > 1 && !editing && (
            <div class="fuse-box__boards" role="group" aria-label={t("fuse.boards")}>
              {boards.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-pressed={b.id === board?.id}
                  onClick={() => {
                    setBoardId(b.id);
                    setSelected(undefined);
                    setArmed(undefined);
                  }}
                >
                  {localize(b.name, language)}
                </button>
              ))}
            </div>
          )}

          {editing ? (
            <BoardForm
              house={house}
              board={editing === "board" ? board : undefined}
              language={language}
              t={t}
              onSave={(next: DistributionBoard, rowMap) => {
                save(putBoard(house, next, rowMap));
                setBoardId(next.id);
                setEditing(undefined);
              }}
              onRemove={
                editing === "board" && board
                  ? () => {
                      setUndo(house);
                      save(removeBoard(house, board.id));
                      setBoardId(undefined);
                      setEditing(boards.length > 1 ? undefined : "new");
                      setMessage(t("fuse.boardRemoved"));
                    }
                  : undefined
              }
              onCancel={
                boards.length > 0
                  ? () => {
                      setEditing(undefined);
                    }
                  : undefined
              }
            />
          ) : (
            board && (
              <>
                <div class="fuse-box__bar">
                  <h2>{localize(board.name, language)}</h2>
                  {!atHome && (
                    <div class="fuse-box__mode" role="group" aria-label={t("fuse.mode")}>
                      {(["view", "edit"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          aria-pressed={mode === m}
                          onClick={() => {
                            setMode(m);
                          }}
                        >
                          {t(`fuse.mode.${m}`)}
                        </button>
                      ))}
                    </div>
                  )}
                  <div class="fuse-box__show" role="group" aria-label={t("fuse.show")}>
                    {(["box", "list"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={show === v}
                        onClick={() => {
                          setShow(v);
                        }}
                      >
                        {t(`fuse.show.${v}`)}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      window.print();
                    }}
                  >
                    {t("fuse.print")}
                  </button>
                  {!atHome && board.attachedTo && (
                    <a class="secondary" href={planHref(board.attachedTo)}>
                      {t("equipment.showInPlan")}
                    </a>
                  )}
                  {!viewing && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing("board");
                        }}
                      >
                        {t("fuse.changeBoard")}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditing("new");
                        }}
                      >
                        {t("fuse.addBoard")}
                      </button>
                    </>
                  )}
                </div>

                <div class={viewing ? "fuse-box__work fuse-box__work--view" : "fuse-box__work"}>
                  {!viewing && (
                    <div class="fuse-box__tools">
                      {boards.length > 1 && (
                        <nav class="fuse-box__list" aria-labelledby="fuse-boards">
                          <h2 id="fuse-boards">{t("fuse.boards")}</h2>
                          {boards.map((b) => {
                            const room = house.apartment.rooms.find((r) => r.id === b.roomId);
                            return (
                              <button
                                key={b.id}
                                type="button"
                                aria-current={b.id === board.id ? "true" : undefined}
                                onClick={() => {
                                  setBoardId(b.id);
                                  setSelected(undefined);
                                  setArmed(undefined);
                                }}
                              >
                                {localize(b.name, language)}
                                {room && <small>{localize(room.name, language)}</small>}
                              </button>
                            );
                          })}
                        </nav>
                      )}
                      <div class="fuse-box__palette" role="group" aria-label={t("fuse.palette")}>
                        <p class="note">{t("fuse.paletteHint")}</p>
                        {PALETTE.map((kind: ModuleKind) => (
                          <button
                            key={kind}
                            type="button"
                            class="fuse-box__pick"
                            data-kind={kind}
                            aria-pressed={armed?.type === "kind" && armed.kind === kind}
                            onClick={() => {
                              setArmed(
                                armed?.type === "kind" && armed.kind === kind
                                  ? undefined
                                  : { type: "kind", kind },
                              );
                              setMessage(t("fuse.pickPlace", { what: kindName(kind, t) }));
                            }}
                            onPointerDown={(event) => {
                              drag.start(event, { type: "kind", kind }, usualWidth(kind));
                            }}
                          >
                            <span class="fuse-box__pick-symbol" aria-hidden="true">
                              {t(`fuse.short.${kind}`)}
                            </span>
                            {kindName(kind, t)}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div class="fuse-box__main">
                    <LitBox
                      house={house}
                      board={board}
                      language={language}
                      t={t}
                      chosen={chosen?.id}
                      quiet={Boolean(armed ?? assigning ?? dark)}
                      readOnly={viewing}
                    >
                      {(lit, onHover, picked) =>
                        show === "list" ? (
                          <BoardList
                            house={house}
                            board={board}
                            language={language}
                            t={t}
                            selected={selected}
                            picked={picked}
                            readOnly={viewing}
                            onSelect={choose}
                          />
                        ) : (
                          <BoardView
                            house={house}
                            board={board}
                            language={language}
                            t={t}
                            selected={selected}
                            related={related}
                            lit={lit}
                            onHover={onHover}
                            armed={armed}
                            onSelect={choose}
                            {...(!viewing && {
                              onMenu: (id: string, at: { x: number; y: number }) => {
                                setMenu({ id, ...at });
                              },
                            })}
                            preview={drag.preview}
                            readOnly={viewing}
                            onDragStart={viewing ? () => undefined : drag.start}
                            onPlace={(target, what) => {
                              if (place(target, what)) setArmed(undefined);
                            }}
                            {...(!viewing && {
                              onAdd: (target: { row: number; slot: number }) => {
                                setAdding(target);
                              },
                              onAddRow: (field: number) => {
                                const last = [...board.rows]
                                  .reverse()
                                  .find((r) => (r.field ?? 0) === field);
                                if (!last || board.rows.length >= MAX_ROWS) return;
                                save(
                                  putBoard(house, { ...board, rows: [...board.rows, { ...last }] }),
                                );
                                setMessage(t("fuse.rowAdded", { count: last.modules }));
                              },
                            })}
                          />
                        )
                      }
                    </LitBox>
                    <p class="fuse-box__message" role="status" aria-live="polite">
                      {message}
                      {assigning && (
                        <>
                          {" "}
                          <button
                            type="button"
                            class="primary"
                            onClick={() => {
                              setAssigning(undefined);
                              setMessage("");
                            }}
                          >
                            {t("fuse.assignDone")}
                          </button>
                        </>
                      )}
                      {undo && (
                        <>
                          {" "}
                          <button
                            type="button"
                            onClick={() => {
                              save(undo);
                              setUndo(undefined);
                              setMessage(t("fuse.undone"));
                            }}
                          >
                            {t("fuse.undo")}
                          </button>
                        </>
                      )}
                    </p>
                  </div>

                  <aside class="fuse-box__side" aria-label={t("fuse.chosenPart")}>
                    {!chosen && !viewing && <p class="fuse-box__side-hint">{t("fuse.sideHint")}</p>}
                    {chosen && viewing && (
                      <ModuleInfo
                        house={house}
                        module={chosen}
                        language={language}
                        t={t}
                        onSelect={choose}
                      />
                    )}
                    {chosen && !viewing && (
                      <ModuleDetails
                        house={house}
                        module={chosen}
                        language={language}
                        t={t}
                        onChange={(next) => {
                          save(putModule(house, next));
                        }}
                        onBoard={(next) => {
                          save(putBoard(house, next));
                        }}
                        onMove={() => {
                          setArmed({ type: "move", moduleId: chosen.id });
                          setMessage(
                            t("fuse.pickPlace", { what: moduleText(house, chosen, t, language) }),
                          );
                        }}
                        onRemove={() => {
                          remove(chosen);
                        }}
                        assigning={assigning === chosen.id}
                        onAssign={() => {
                          act(chosen.id, "assign");
                        }}
                        onOutage={() => {
                          act(chosen.id, "outage");
                        }}
                        onStep={(dRow, dSlot) => {
                          const target = stepTarget(house, board, chosen, dRow, dSlot);
                          if (target) place(target, { type: "move", moduleId: chosen.id });
                          else setMessage(t("fuse.noRoom", { count: chosen.width }));
                        }}
                        onBlankRight={() => {
                          place(
                            { row: chosen.row, slot: chosen.slot + chosen.width },
                            { type: "kind", kind: "blank" },
                          );
                          setSelected(chosen.id);
                        }}
                        onDuplicate={() => {
                          act(chosen.id, "duplicate");
                        }}
                        onAddRight={() => {
                          const slot = chosen.slot + chosen.width;
                          if (freeFrom(house, board, chosen.row, slot) > 0)
                            setAdding({ row: chosen.row, slot });
                          else setMessage(t("fuse.noRoom", { count: 1 }));
                        }}
                        onSelect={choose}
                        onClose={() => {
                          setSelected(undefined);
                        }}
                      />
                    )}

                    {chosen && !viewing && PROTECTIVE_KINDS.has(chosen.kind) && (
                      <CircuitsPanel
                        house={house}
                        module={chosen}
                        language={language}
                        t={t}
                        onHouse={save}
                      />
                    )}
                  </aside>
                </div>

                {atHome && <Tripped t={t} />}
                <Recognize t={t} language={language} />

                <Legend house={house} board={board} language={language} t={t} />
                <SingleLineDiagram
                  house={house}
                  board={board}
                  language={language}
                  t={t}
                  {...(!atHome && { onHouse: save })}
                />
                <Documents house={house} board={board} language={language} t={t} />
                <Sticker board={board} language={language} t={t} />
                {!atHome && <WhoToCall house={house} editable={!viewing} t={t} onHouse={save} />}
                {!viewing && (
                  <SwitchesPanel house={house} language={language} t={t} onHouse={save} />
                )}
              </>
            )
          )}
          {adding && board && (
            <AddPicker
              row={adding.row + 1}
              free={freeFrom(house, board, adding.row, adding.slot)}
              t={t}
              onPick={(kind) => {
                const target = { row: adding.row, slot: adding.slot };
                setAdding(undefined);
                place(target, { type: "kind", kind });
              }}
              onClose={closeAdding}
            />
          )}
          {menu &&
            (() => {
              const part = modules.find((m) => m.id === menu.id);
              if (!part) return null;
              const actions: PartAction[] = ["edit", "move", "duplicate"];
              if (modules.some((m) => m.id !== part.id && canHangOn(m.kind, part.kind)))
                actions.push("assign");
              if (
                outageOf(house, part.id).modules.length > 1 ||
                circuitsOf(house, part.id).length > 0
              )
                actions.push("outage");
              actions.push("remove");
              return (
                <PartMenu
                  at={menu}
                  title={moduleText(house, part, t, language)}
                  actions={actions}
                  t={t}
                  onAction={(action) => {
                    act(part.id, action);
                  }}
                  onClose={closeMenu}
                />
              );
            })()}
          <p class="note">{t("fuse.safety")}</p>
        </div>
      </Workspace>
    </>
  );
}

/** All modules in order, as on the sticker: the board in words, also for screen readers. */
function Legend({
  house,
  board,
  language,
  t,
}: {
  readonly house: House;
  readonly board: DistributionBoard;
  readonly language: Language;
  readonly t: Translate;
}) {
  const label = (m: BoardModule) => moduleText(house, m, t, language, { labelOnly: true });
  const name = (m: BoardModule) => (m.name ? localize(m.name, language) : "");
  const sort = useTableSort<BoardModule>({
    label,
    kind: (m) => kindName(m.kind, t),
    rating: (m) => m.ratedCurrent,
    name,
    feeds: (m) => feedsText(house, m.id, language, t),
  });
  const [filter, setFilter] = useState("");
  const all = modulesOn(house, board.id).filter((m) => m.kind !== "blank");
  if (all.length === 0) return null;
  const modules = sort.apply(
    all.filter((m) =>
      matchesFilter(
        `${label(m)} ${kindName(m.kind, t)} ${name(m)} ${feedsText(house, m.id, language, t)}`,
        filter,
      ),
    ),
  );
  return (
    <section class="fuse-box__legend" aria-labelledby="fuse-legend">
      <h2 id="fuse-legend">{t("fuse.legend")}</h2>
      {all.length >= FILTER_FROM_ROWS && (
        <TableFilter
          value={filter}
          onInput={setFilter}
          shown={modules.length}
          total={all.length}
          t={t}
        />
      )}
      <table>
        <thead>
          <tr>
            <SortHeader sort={sort} column="label" t={t}>
              {t("fuse.label")}
            </SortHeader>
            <SortHeader sort={sort} column="kind" t={t}>
              {t("fuse.kind")}
            </SortHeader>
            <SortHeader sort={sort} column="rating" t={t}>
              {t("fuse.rating")}
            </SortHeader>
            <SortHeader sort={sort} column="name" t={t}>
              {t("fuse.name")}
            </SortHeader>
            <SortHeader sort={sort} column="feeds" t={t}>
              {t("fuse.feeds")}
            </SortHeader>
            <th scope="col">{t("fuse.cable")}</th>
          </tr>
        </thead>
        <tbody>
          {modules.map((m) => (
            <tr key={m.id}>
              <td>{label(m) || "–"}</td>
              <td>{kindName(m.kind, t)}</td>
              <td>{moduleText(house, m, t, language, { ratingOnly: true })}</td>
              <td>{name(m)}</td>
              <td>{feedsText(house, m.id, language, t)}</td>
              <td>
                {circuitsOf(house, m.id)
                  .flatMap((c) => (c.cable ? [cableText(c.cable, language)] : []))
                  .join(", ")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
