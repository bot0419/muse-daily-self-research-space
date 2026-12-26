// Lightweight TeX-to-React renderer for the math that actually appears in
// the research notes: Greek letters, common symbols, subscripts and
// superscripts, fractions, square roots, accents, function names, and
// \begin{cases} blocks. It is pure code over the note's own TeX text — no
// network calls, no external math service — and unknown commands degrade
// to their plain name instead of vanishing.

import type { ReactNode } from "react";

const GREEK: Record<string, string> = {
  alpha: "α", beta: "β", gamma: "γ", Gamma: "Γ", delta: "δ", Delta: "Δ",
  epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", Theta: "Θ",
  iota: "ι", kappa: "κ", lambda: "λ", Lambda: "Λ", mu: "μ", nu: "ν",
  xi: "ξ", Xi: "Ξ", pi: "π", Pi: "Π", rho: "ρ", sigma: "σ", Sigma: "Σ",
  tau: "τ", upsilon: "υ", phi: "φ", Phi: "Φ", varphi: "φ", chi: "χ",
  psi: "ψ", Psi: "Ψ", omega: "ω", Omega: "Ω",
};

const SYMBOLS: Record<string, string> = {
  times: "×", cdot: "·", cdots: "⋯", ldots: "…", dots: "…", pm: "±", mp: "∓",
  leq: "≤", le: "≤", geq: "≥", ge: "≥", neq: "≠", ne: "≠", approx: "≈",
  equiv: "≡", simeq: "≃", sim: "∼", cong: "≅", propto: "∝",
  infty: "∞", in: "∈", notin: "∉", ni: "∋", subset: "⊂", supset: "⊃",
  subseteq: "⊆", supseteq: "⊇", cup: "∪", cap: "∩", setminus: "∖",
  emptyset: "∅", varnothing: "∅",
  rightarrow: "→", leftarrow: "←", leftrightarrow: "↔", Rightarrow: "⇒",
  Leftarrow: "⇐", Leftrightarrow: "⇔", mapsto: "↦", to: "→",
  longrightarrow: "⟶", longleftarrow: "⟵",
  partial: "∂", nabla: "∇", sum: "∑", prod: "∏", int: "∫", oint: "∮",
  forall: "∀", exists: "∃", neg: "¬", land: "∧", lor: "∨",
  perp: "⊥", top: "⊤", bot: "⊥", mid: "∣", parallel: "∥", angle: "∠",
  circ: "∘", bullet: "•", ast: "∗", star: "⋆", dagger: "†",
  oplus: "⊕", otimes: "⊗", odot: "⊙", ominus: "⊖",
  langle: "⟨", rangle: "⟩", lceil: "⌈", rceil: "⌉", lfloor: "⌊", rfloor: "⌋",
  ell: "ℓ", hbar: "ℏ", Re: "ℜ", Im: "ℑ", aleph: "ℵ",
  gg: "≫", ll: "≪", prec: "≺", succ: "≻", o: "∘",
};

// Delimiter commands that \left and \right accept beyond SYMBOLS.
const DELIMITERS: Record<string, string> = {
  lbrace: "{", rbrace: "}", vert: "|", lvert: "|", rvert: "|",
  Vert: "‖", lVert: "‖", rVert: "‖",
};

const FUNCTIONS = new Set([
  "log", "ln", "sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos",
  "arctan", "sinh", "cosh", "tanh", "max", "min", "sup", "inf", "lim",
  "limsup", "liminf", "exp", "det", "dim", "ker", "arg", "deg", "gcd",
  "Pr", "tr", "Tr", "rank", "span", "diag",
]);

const ACCENTS: Record<string, string> = {
  hat: "̂", widehat: "̂", tilde: "̃", widetilde: "̃", bar: "̄",
  vec: "⃗", dot: "̇", ddot: "̈", check: "̌", acute: "́", grave: "̀",
};

class TexParser {
  private pos = 0;
  private key = 0;
  constructor(private readonly src: string) {}

  private nextKey(): number {
    return this.key++;
  }

  /**
   * Parse until end of input or, inside a {group}, its closing brace. A stray
   * "}" outside any group is skipped so the text after it still renders.
   */
  parseNodes(inGroup = false): ReactNode[] {
    const nodes: ReactNode[] = [];
    let text = "";
    const flush = () => {
      if (text) {
        nodes.push(text);
        text = "";
      }
    };
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos] ?? "";
      if (ch === "}") {
        this.pos++;
        if (inGroup) break;
        continue;
      }
      if (ch === "{") {
        flush();
        this.pos++;
        const inner = this.parseNodes(true);
        nodes.push(<span key={this.nextKey()}>{inner}</span>);
        continue;
      }
      if (ch === "_" || ch === "^") {
        flush();
        const isSub = ch === "_";
        this.pos++;
        const arg = this.parseScriptArg();
        nodes.push(
          isSub ? (
            <sub key={this.nextKey()}>{arg}</sub>
          ) : (
            <sup key={this.nextKey()}>{arg}</sup>
          ),
        );
        continue;
      }
      if (ch === "\\") {
        flush();
        const node = this.parseCommand();
        if (node !== null) nodes.push(node);
        continue;
      }
      if (ch === "~") {
        text += " ";
        this.pos++;
        continue;
      }
      text += ch;
      this.pos++;
    }
    flush();
    return nodes;
  }

  /** The argument of a sub/superscript: a {group}, a \command, or one char. */
  private parseScriptArg(): ReactNode {
    const ch = this.src[this.pos] ?? "";
    if (ch === "{") {
      this.pos++;
      return <>{this.parseNodes(true)}</>;
    }
    if (ch === "\\") {
      return this.parseCommand() ?? "";
    }
    this.pos++;
    return ch;
  }

  /** A required {group} argument (for \frac etc.); a single token otherwise. */
  private parseGroupArg(): ReactNode {
    // Skip whitespace TeX would ignore.
    while (this.src[this.pos] === " ") this.pos++;
    const ch = this.src[this.pos] ?? "";
    if (ch === "{") {
      this.pos++;
      return <>{this.parseNodes(true)}</>;
    }
    if (ch === "\\") return this.parseCommand() ?? "";
    this.pos++;
    return ch;
  }

  private parseCommand(): ReactNode {
    // this.pos is at the backslash.
    this.pos++;
    const first = this.src[this.pos] ?? "";
    if (!/[a-zA-Z]/.test(first)) {
      // Single-character escape or spacing command.
      this.pos++;
      switch (first) {
        case "{":
          return "{";
        case "}":
          return "}";
        case "%":
          return "%";
        case "&":
          return "&";
        case "#":
          return "#";
        case "_":
          return "_";
        case "$":
          return "$";
        case ",":
          return " ";
        case ";":
          return " ";
        case ":":
          return " ";
        case "!":
          return "";
        case " ":
          return " ";
        case "\\":
          return " ";
        default:
          return first;
      }
    }
    let name = "";
    while (this.pos < this.src.length && /[a-zA-Z]/.test(this.src[this.pos] ?? "")) {
      name += this.src[this.pos];
      this.pos++;
    }
    const key = this.nextKey();

    if (name === "frac" || name === "dfrac" || name === "tfrac") {
      const num = this.parseGroupArg();
      const den = this.parseGroupArg();
      return (
        <span className="math-frac" key={key}>
          <span className="math-frac-num">{num}</span>
          <span className="math-frac-den">{den}</span>
        </span>
      );
    }
    if (name === "sqrt") {
      // Optional root index [n] is rare in the notes; skip it if present.
      if (this.src[this.pos] === "[") {
        const end = this.src.indexOf("]", this.pos);
        if (end >= 0) this.pos = end + 1;
      }
      const body = this.parseGroupArg();
      return (
        <span key={key}>
          √<span className="math-sqrt-body">{body}</span>
        </span>
      );
    }
    if (name === "begin") {
      return this.parseEnvironment(key);
    }
    if (name === "end") {
      // Stray \end without a handled \begin: consume its {name} and drop it.
      this.parseGroupArg();
      return null;
    }
    if (name === "left" || name === "right") {
      const bracket = this.readDelimiter();
      if (bracket === null) return null;
      return (
        <span className="math-bracket" key={key}>
          {bracket}
        </span>
      );
    }
    if (name === "text" || name === "textrm" || name === "textit" || name === "texttt") {
      const body = this.parseGroupArg();
      return (
        <span className="math-text" key={key}>
          {body}
        </span>
      );
    }
    if (name === "operatorname") {
      const body = this.parseGroupArg();
      return (
        <span className="math-func" key={key}>
          {body}
        </span>
      );
    }
    if (name === "mathbf" || name === "boldsymbol" || name === "bm") {
      const body = this.parseGroupArg();
      return <strong key={key}>{body}</strong>;
    }
    if (
      name === "mathrm" || name === "mathcal" || name === "mathbb" ||
      name === "mathfrak" || name === "mathit" || name === "mathsf" ||
      name === "mathtt" || name === "boldsymbol"
    ) {
      return <span key={key}>{this.parseGroupArg()}</span>;
    }
    if (name in ACCENTS || name === "overline" || name === "underline") {
      const body = this.parseGroupArg();
      if (name === "overline") {
        return (
          <span className="math-overline" key={key}>
            {body}
          </span>
        );
      }
      if (name === "underline") {
        return (
          <span className="math-underline" key={key}>
            {body}
          </span>
        );
      }
      return (
        <span key={key}>
          {body}
          {ACCENTS[name] ?? ""}
        </span>
      );
    }
    if (name === "quad") return " ";
    if (name === "qquad") return "  ";
    if (name === "displaystyle" || name === "textstyle" || name === "limits" ||
        name === "nolimits" || name === "colon") {
      return name === "colon" ? ":" : null;
    }
    if (name in GREEK) return GREEK[name] ?? name;
    if (name in SYMBOLS) return SYMBOLS[name] ?? name;
    if (FUNCTIONS.has(name)) {
      return (
        <span className="math-func" key={key}>
          {name}
        </span>
      );
    }
    // Unknown command: keep its name as plain letters so nothing vanishes.
    return name;
  }

  /** The delimiter after \left or \right; null for "." or end of input. */
  private readDelimiter(): string | null {
    while (this.src[this.pos] === " ") this.pos++;
    const ch = this.src[this.pos] ?? "";
    if (ch === "") return null;
    this.pos++;
    if (ch === ".") return null;
    if (ch !== "\\") return ch;
    const name = /^[a-zA-Z]+/.exec(this.src.slice(this.pos))?.[0];
    if (name === undefined) {
      const escaped = this.src[this.pos] ?? "";
      this.pos++;
      return escaped === "|" ? "‖" : escaped;
    }
    this.pos += name.length;
    return DELIMITERS[name] ?? SYMBOLS[name] ?? name;
  }

  private parseEnvironment(key: number): ReactNode {
    // Read the environment name from {cases} / {matrix} / …
    let env = "";
    if (this.src[this.pos] === "{") {
      this.pos++;
      while (this.pos < this.src.length && this.src[this.pos] !== "}") {
        env += this.src[this.pos];
        this.pos++;
      }
      this.pos++; // closing brace
    }
    const endMarker = `\\end{${env}}`;
    const endIndex = this.src.indexOf(endMarker, this.pos);
    const inner = endIndex >= 0 ? this.src.slice(this.pos, endIndex) : this.src.slice(this.pos);
    this.pos = endIndex >= 0 ? endIndex + endMarker.length : this.src.length;
    // Column specs like {cc} after \begin{array} are layout hints; drop one.
    const rows = inner
      .replace(/^\s*\{[lcr|]+\}/, "")
      .split(/\\\\/)
      .map((row) => row.trim())
      .filter((row) => row.length > 0);
    const renderCell = (cell: string, cellKey: number): ReactNode => (
      <span key={cellKey}>{new TexParser(cell).parseNodes()}</span>
    );
    if (env === "cases") {
      return (
        <span className="math-cases" key={key}>
          <span className="math-cases-brace" aria-hidden="true">
            {"{"}
          </span>
          <span className="math-cases-rows">
            {rows.map((row, rowIndex) => (
              <span className="math-cases-row" key={rowIndex}>
                {row.split("&").map((cell, cellIndex) => renderCell(cell.trim(), cellIndex))}
              </span>
            ))}
          </span>
        </span>
      );
    }
    // Matrices and arrays: rows of cells, brackets for pmatrix/bmatrix.
    const open = env === "pmatrix" ? "(" : env === "bmatrix" ? "[" : env === "vmatrix" ? "|" : "";
    const close = env === "pmatrix" ? ")" : env === "bmatrix" ? "]" : env === "vmatrix" ? "|" : "";
    return (
      <span className="math-cases" key={key}>
        {open && (
          <span className="math-cases-brace" aria-hidden="true">
            {open}
          </span>
        )}
        <span className="math-cases-rows">
          {rows.map((row, rowIndex) => (
            <span className="math-cases-row" key={rowIndex}>
              {row.split("&").map((cell, cellIndex) => renderCell(cell.trim(), cellIndex))}
            </span>
          ))}
        </span>
        {close && (
          <span className="math-cases-brace" aria-hidden="true">
            {close}
          </span>
        )}
      </span>
    );
  }
}

export function renderTex(tex: string): ReactNode[] {
  return new TexParser(tex).parseNodes();
}

export function MathView({ tex, display }: { tex: string; display: boolean }) {
  return (
    <span className={display ? "math math-display" : "math math-inline"}>
      {renderTex(tex)}
    </span>
  );
}
