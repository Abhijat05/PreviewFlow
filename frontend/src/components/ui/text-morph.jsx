import React from "react";
import { TextMorph as TorphTextMorph } from "torph/react";

const SUPPORTS_WAAPI =
  typeof window !== "undefined" &&
  typeof HTMLElement !== "undefined" &&
  typeof HTMLElement.prototype.animate === "function";

/**
 * Wrapper around Torph's TextMorph that falls back to plain text rendering
 * in environments without Web Animations API (e.g., jsdom tests).
 */
export function SafeTextMorph({
  children,
  as: Component = "span",
  className,
  style,
  disabled = false,
  ...props
}) {
  if (!SUPPORTS_WAAPI || disabled) {
    return (
      <Component className={className} style={style}>
        {children}
      </Component>
    );
  }

  return (
    <TorphTextMorph as={Component} className={className} style={style} {...props}>
      {children}
    </TorphTextMorph>
  );
}
