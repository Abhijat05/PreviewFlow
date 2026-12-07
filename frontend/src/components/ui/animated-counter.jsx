"use client";

import { useEffect, useRef } from "react";
import { useMotionValue, useReducedMotion, useSpring } from "framer-motion";

export function AnimatedCounter({ value, className }) {
  const ref = useRef(null);
  const prefersReducedMotion = useReducedMotion();
  const motionValue = useMotionValue(value);
  const springValue = useSpring(motionValue, {
    damping: 20,
    stiffness: 100,
  });

  useEffect(() => {
    if (prefersReducedMotion && ref.current) {
      ref.current.textContent = Number(value).toLocaleString();
      return;
    }
    motionValue.set(value);
  }, [motionValue, prefersReducedMotion, value]);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const unsubscribe = springValue.on("change", (latest) => {
      if (ref.current) {
        ref.current.textContent = Math.round(latest).toLocaleString();
      }
    });
    return () => unsubscribe();
  }, [springValue, prefersReducedMotion]);

  return <span ref={ref} className={className}>{value}</span>;
}