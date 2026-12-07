import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "../../lib/utils.js";

/**
 * Design-tool selection bounding box with diagonal hatch fill and 4 corner handles.
 */
export function SelectionHighlight({ children, className }) {
  const prefersReducedMotion = useReducedMotion();

  return (
    <span
      className={cn(
        "relative inline-block px-2.5 py-0.5 mx-0.5 text-neutral-950 select-none align-baseline",
        className
      )}
    >
      {/* Selection box border + diagonal hatch */}
      <motion.span
        aria-hidden="true"
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, transform: "scale(0.97)" }}
        animate={{ opacity: 1, transform: "scale(1)" }}
        transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1], delay: prefersReducedMotion ? 0 : 0.1 }}
        className="pointer-events-none absolute inset-0 border-[1.5px] border-[#3b82f6]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(-45deg, rgba(59, 130, 246, 0.14) 0px, rgba(59, 130, 246, 0.14) 1.5px, transparent 1.5px, transparent 7px)",
        }}
      >
        {/* 4 corner resize handles */}
        <span className="absolute -top-[4.5px] -left-[4.5px] w-2 h-2 bg-white border-[1.5px] border-[#3b82f6]" />
        <span className="absolute -top-[4.5px] -right-[4.5px] w-2 h-2 bg-white border-[1.5px] border-[#3b82f6]" />
        <span className="absolute -bottom-[4.5px] -left-[4.5px] w-2 h-2 bg-white border-[1.5px] border-[#3b82f6]" />
        <span className="absolute -bottom-[4.5px] -right-[4.5px] w-2 h-2 bg-white border-[1.5px] border-[#3b82f6]" />
      </motion.span>

      <span className="relative z-10">{children}</span>
    </span>
  );
}
