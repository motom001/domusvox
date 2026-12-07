import {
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
} from "@domusvox/core";
import { useEffect, useMemo, useState } from "preact/hooks";
import { AppHeader } from "../components/AppHeader.tsx";
import { UpdateNotice } from "../components/UpdateNotice.tsx";
import { Workspace } from "../components/Workspace.tsx";
import { loadHomes, setPageTitle } from "../homes/store.ts";
import { createTranslator, type Language, type Translate } from "../i18n/index.ts";
import { loadOwnHouse, loadSetup, saveSetup } from "../setup/state.ts";
import { BoardForm } from "./BoardForm.tsx";
import { BoardView, type Armed } from "./BoardView.tsx";
import { ModuleDetails } from "./ModuleDetails.tsx";
import { CircuitsPanel, SwitchesPanel } from "./CircuitsPanel.tsx";
import { ModuleInfo, feedsText } from "./ModuleInfo.tsx";
import { Recognize } from "./Recognize.tsx";
import { Documents } from "./Documents.tsx";
import { Tripped } from "./Tripped.tsx";
import { Sticker } from "./Sticker.tsx";
import { PALETTE, kindName, moduleText } from "./texts.ts";
import { useRailDrag } from "./useRailDrag.ts";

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
  const [selected, setSelected] = useState<string | undefined>();
  const [armed, setArmed] = useState<Armed | undefined>();
  const [message, setMessage] = useState<string>("");
  const [undo, setUndo] = useState<House | undefined>();

  useEffect(() => {
    document.documentElement.lang = language;
    setPageTitle(t("view.fuseBox"), open?.name ?? null);
  }, [language, t, open?.name]);

  const save = (next: House) => {
    saveSetup({ ...loadSetup(), house: next }, "electrical");
    setHouse(next);
  };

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

  return (
    <>
      {header}
      <Workspace area={area} current={current} t={t}>
        <div class="fuse-box">
          <h1>{t("view.fuseBox")}</h1>
          <UpdateNotice t={t} />
          <p>{atHome ? t("fuse.introHome") : t("fuse.intro")}</p>
          {atHome && boards.length === 0 && (
            <p>
              {t("fuse.noBoardYet")} <a href="./fuse-box.html">{t("fuse.setUpInWorkbench")}</a>
            </p>
          )}

          {boards.length > 1 && !editing && (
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
                  <button
                    type="button"
                    onClick={() => {
                      window.print();
                    }}
                  >
                    {t("fuse.print")}
                  </button>
                  {!atHome && (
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

                <div class={atHome ? "fuse-box__work fuse-box__work--view" : "fuse-box__work"}>
                  {!atHome && (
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
                  )}

                  <BoardView
                    house={house}
                    board={board}
                    language={language}
                    t={t}
                    selected={selected}
                    armed={armed}
                    onSelect={(id) => {
                      setSelected(id);
                      setArmed(undefined);
                    }}
                    preview={drag.preview}
                    readOnly={atHome}
                    onDragStart={atHome ? () => undefined : drag.start}
                    onPlace={(target, what) => {
                      if (place(target, what)) setArmed(undefined);
                    }}
                  />
                </div>

                <p class="fuse-box__message" role="status" aria-live="polite">
                  {message}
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

                {atHome && <Tripped t={t} />}
                <Recognize t={t} />

                {chosen && atHome && (
                  <ModuleInfo house={house} module={chosen} language={language} t={t} />
                )}
                {chosen && !atHome && (
                  <ModuleDetails
                    house={house}
                    module={chosen}
                    language={language}
                    t={t}
                    onChange={(next) => {
                      save(putModule(house, next));
                    }}
                    onMove={() => {
                      setArmed({ type: "move", moduleId: chosen.id });
                      setMessage(
                        t("fuse.pickPlace", { what: moduleText(house, chosen, t, language) }),
                      );
                    }}
                    onRemove={() => {
                      setUndo(house);
                      save(removeModule(house, chosen.id));
                      setSelected(undefined);
                      setMessage(
                        t("fuse.removed", { what: moduleText(house, chosen, t, language) }),
                      );
                    }}
                    onClose={() => {
                      setSelected(undefined);
                    }}
                  />
                )}

                {chosen && !atHome && PROTECTIVE_KINDS.has(chosen.kind) && (
                  <CircuitsPanel
                    house={house}
                    module={chosen}
                    language={language}
                    t={t}
                    onHouse={save}
                  />
                )}

                <Legend house={house} board={board} language={language} t={t} />
                <Documents house={house} board={board} language={language} t={t} />
                <Sticker board={board} language={language} t={t} />
                {!atHome && (
                  <SwitchesPanel house={house} language={language} t={t} onHouse={save} />
                )}
              </>
            )
          )}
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
  const modules = modulesOn(house, board.id).filter((m) => m.kind !== "blank");
  if (modules.length === 0) return null;
  return (
    <section class="fuse-box__legend" aria-labelledby="fuse-legend">
      <h2 id="fuse-legend">{t("fuse.legend")}</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">{t("fuse.label")}</th>
            <th scope="col">{t("fuse.kind")}</th>
            <th scope="col">{t("fuse.rating")}</th>
            <th scope="col">{t("fuse.name")}</th>
            <th scope="col">{t("fuse.feeds")}</th>
            <th scope="col">{t("fuse.cable")}</th>
          </tr>
        </thead>
        <tbody>
          {modules.map((m) => (
            <tr key={m.id}>
              <td>{moduleText(house, m, t, language, { labelOnly: true })}</td>
              <td>{kindName(m.kind, t)}</td>
              <td>{moduleText(house, m, t, language, { ratingOnly: true })}</td>
              <td>{m.name ? localize(m.name, language) : ""}</td>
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
