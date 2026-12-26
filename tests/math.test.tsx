import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MathView } from "../space/client/src/Math";

const text = (tex: string) =>
  renderToStaticMarkup(<MathView tex={tex} display={false} />).replace(/<[^>]*>/g, "");

test("escaped braces work as \\left and \\right delimiters", () => {
  expect(text(String.raw`\left\{ a \right\} b`)).toBe("{ a } b");
});

test("text after an empty \\left. delimiter is kept", () => {
  expect(text(String.raw`\left. x \right\} tail`)).toBe(" x } tail");
});

test("a stray closing brace drops nothing after it", () => {
  expect(text("a } b")).toBe("a  b");
});

test("named delimiters render as their symbols", () => {
  expect(text(String.raw`\left\langle x \right\rangle`)).toBe("⟨ x ⟩");
  expect(text(String.raw`\left\lVert x \right\| y`)).toBe("‖ x ‖ y");
});

test("fractions, scripts and cases still nest correctly", () => {
  expect(text(String.raw`\left( \frac{1}{2} \right)`)).toBe("( 12 )");
  expect(renderToStaticMarkup(<MathView tex="x_{i}^{2}" display={false} />)).toContain(
    "x<sub>i</sub><sup>2</sup>",
  );
  expect(text(String.raw`\begin{cases} a & b \\ c & d \end{cases}`)).toBe("{abcd");
});
