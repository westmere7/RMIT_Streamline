import { describe, expect, it } from "vitest";
import { wantsNativeMenu } from "@/components/shared/native-context-menu-guard";

describe("the browser's own right-click menu", () => {
  const el = (html: string) => {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    return host;
  };
  const none = { isCollapsed: true, toString: () => "" } as unknown as Selection;
  const picked = { isCollapsed: false, toString: () => "copy me" } as unknown as Selection;

  it("stays on fields, links, pictures and video, and anything that asks for it", () => {
    const host = el('<input id="i"><textarea id="t"></textarea><div contenteditable="true"><span id="c">x</span></div><a href="/x"><span id="a">link</span></a><img id="m"><video id="v"></video><div data-native-menu><b id="n">x</b></div>');
    for (const id of ["i", "t", "c", "a", "m", "v", "n"]) expect(wantsNativeMenu(host.querySelector(`#${id}`), none)).toBe(true);
  });

  it("stays on selected text, wherever it is", () => {
    const host = el('<p id="p">Some words</p>');
    expect(wantsNativeMenu(host.querySelector("#p"), picked)).toBe(true);
  });

  it("is off everywhere else: plain text, buttons, a link with no address", () => {
    const host = el('<p id="p">Some words</p><button id="b">Go</button><a id="x">no href</a><div id="d"></div>');
    for (const id of ["p", "b", "x", "d"]) expect(wantsNativeMenu(host.querySelector(`#${id}`), none)).toBe(false);
    expect(wantsNativeMenu(null, none)).toBe(false);
  });
});
