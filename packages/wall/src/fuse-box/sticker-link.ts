/** The address of a board at Home, relative to this DomusVox: only the page and the board. */
export function stickerLink(boardId: string, page: URL = new URL(window.location.href)): string {
  return new URL(`./fuse-box.html?home&board=${encodeURIComponent(boardId)}`, page).href;
}

/** An address a phone in the house cannot reach: this computer itself. */
export function isOwnComputer(page: URL = new URL(window.location.href)): boolean {
  const host = page.hostname.replace(/^\[|\]$/gu, "");
  return host === "localhost" || host === "::1" || host.startsWith("127.");
}
