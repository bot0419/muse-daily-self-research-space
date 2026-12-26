// Loaded before every bun test file: a DOM for React, and the module alias
// that the Muse build normally generates.
import { plugin } from "bun";
import { Window } from "happy-dom";
import "./library";

const window = new Window({ url: "http://localhost/" });
Object.assign(globalThis, {
  window,
  document: window.document,
  navigator: window.navigator,
  HTMLElement: window.HTMLElement,
  IS_REACT_ACT_ENVIRONMENT: true,
});
window.scrollTo = (() => undefined) as typeof window.scrollTo;

plugin({
  name: "space-privileged-alias",
  setup(build) {
    build.module("@space/privileged", async () => ({
      exports: await import("../space/server/src/privileged"),
      loader: "object",
    }));
  },
});
