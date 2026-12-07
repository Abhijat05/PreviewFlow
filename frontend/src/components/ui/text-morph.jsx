import React from "react";
import { useReducedMotion } from "framer-motion";
import { TextMorph as TorphTextMorph } from "torph/react";

const SUPPORTS_WAAPI =
  typeof window !== "undefined" &&
  typeof HTMLElement !== "undefined" &&
  typeof HTMLElement.prototype.animate === "function";

/**
 * Wrapper around Torph's TextMorph that falls back to plain text rendering
 * in environments without Web Animations API (e.g., jsdom tests) or reduced motion.
 */
export function SafeTextMorph({
  children,
  as: Component = "span",
  className,
  style,
  disabled = false,
  ...props
}) {
  const prefersReducedMotion = useReducedMotion();

  if (!SUPPORTS_WAAPI || disabled || prefersReducedMotion) {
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
