declare module "*.css";

// react-markdown 8's bundled type sources reference the global JSX
// namespace, which React 19 moved under React.JSX. Re-export it globally
// so those types resolve.
import type { JSX as ReactJSX } from "react";

declare global {
  namespace JSX {
    type IntrinsicElements = ReactJSX.IntrinsicElements;
    type Element = ReactJSX.Element;
    type ElementType = ReactJSX.ElementType;
    type IntrinsicAttributes = ReactJSX.IntrinsicAttributes;
    type ElementChildrenAttribute = ReactJSX.ElementChildrenAttribute;
    type LibraryManagedAttributes<C, P> = ReactJSX.LibraryManagedAttributes<C, P>;
  }
}

export {};
