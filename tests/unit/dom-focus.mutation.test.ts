// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { getVisibleFocusableElements } from "@/utils/dom";
import { getFocusableElements } from "@/utils/focus";

describe("getVisibleFocusableElements (mutation)", () => {
  it("returns an empty array when container is null", () => {
    expect(getVisibleFocusableElements(null)).toEqual([]);
  });

  it("filters interactive elements by selector, computed visibility, disabled, and aria-hidden", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <a id="link-ok" href="/home">Home</a>
      <a id="link-no-href">No Href</a>
      <button id="btn-ok">Click</button>
      <button id="btn-disabled" disabled>Disabled</button>
      <input id="input-ok" type="text" />
      <input id="input-disabled" type="text" disabled />
      <select id="select-ok"><option>A</option></select>
      <select id="select-disabled" disabled><option>A</option></select>
      <textarea id="ta-ok"></textarea>
      <textarea id="ta-disabled" disabled></textarea>
      <div id="tab-ok" tabindex="0">Focusable div</div>
      <div id="tab-neg" tabindex="-1">Skip div</div>
      <div id="tab-disabled" tabindex="0" disabled>Disabled div</div>
      <button id="btn-display-none" style="display: none">Hidden</button>
      <button id="btn-vis-hidden" style="visibility: hidden">Invisible</button>
      <button id="btn-aria-hidden" aria-hidden="true">Aria hidden</button>
      <button id="btn-aria-visible" aria-hidden="false">Aria visible</button>
    `;
    document.body.appendChild(container);

    const ids = getVisibleFocusableElements(container).map((el) => el.id);
    expect(ids).toEqual([
      "link-ok",
      "btn-ok",
      "input-ok",
      "select-ok",
      "ta-ok",
      "tab-ok",
      "btn-aria-visible",
    ]);

    container.remove();
  });
});

describe("getFocusableElements (mutation)", () => {
  it("selects visible focusable controls and filters hidden/aria-hidden self and ancestors", () => {
    const container = document.createElement("div");
    container.innerHTML = `
      <a id="f-link" href="#x">Link</a>
      <a id="f-link-nohref">No href</a>
      <button id="f-btn">Btn</button>
      <button id="f-btn-dis" disabled>Dis</button>
      <input id="f-inp" />
      <input id="f-inp-dis" disabled />
      <select id="f-sel"></select>
      <select id="f-sel-dis" disabled></select>
      <textarea id="f-ta"></textarea>
      <textarea id="f-ta-dis" disabled></textarea>
      <span id="f-tab0" tabindex="0">Tab 0</span>
      <span id="f-tabneg" tabindex="-1">Tab -1</span>
      <button id="f-hidden-self" hidden style="display: block">Hidden self</button>
      <div hidden style="display: block"><button id="f-hidden-ancestor">Hidden ancestor</button></div>
      <button id="f-aria-self" aria-hidden="true">Aria self</button>
      <div aria-hidden="true"><button id="f-aria-ancestor">Aria ancestor</button></div>
      <button id="f-aria-false" aria-hidden="false">Aria false</button>
      <button id="f-disp-self" style="display: none">Disp self</button>
      <div style="display: none"><button id="f-disp-parent">Disp parent</button></div>
      <button id="f-vis-self" style="visibility: hidden">Vis self</button>
      <div style="visibility: hidden"><button id="f-vis-parent">Vis parent</button></div>
    `;
    document.body.appendChild(container);

    const ids = getFocusableElements(container).map((el) => el.id);
    expect(ids).toEqual([
      "f-link",
      "f-btn",
      "f-inp",
      "f-sel",
      "f-ta",
      "f-tab0",
      "f-aria-false",
    ]);

    container.remove();
  });

  it("stops ancestor style traversal at container boundary and tolerates missing getComputedStyle", () => {
    const container = document.createElement("div");
    container.style.display = "none";
    container.innerHTML = `<button id="inside-hidden-container">Inside</button>`;
    document.body.appendChild(container);

    const ids = getFocusableElements(container).map((el) => el.id);
    expect(ids).toEqual(["inside-hidden-container"]);

    const origGetComputedStyle = window.getComputedStyle;
    Object.defineProperty(window, "getComputedStyle", {
      value: undefined,
      configurable: true,
      writable: true,
    });
    try {
      expect(getFocusableElements(container).map((el) => el.id)).toEqual([
        "inside-hidden-container",
      ]);
    } finally {
      Object.defineProperty(window, "getComputedStyle", {
        value: origGetComputedStyle,
        configurable: true,
        writable: true,
      });
    }

    container.remove();
  });
});
