"use client";

import { forwardRef, useImperativeHandle, useCallback, useEffect } from "react";
import type { AnimatedIconHandle, AnimatedIconProps } from "./types";
import { motion, useAnimate } from "motion/react";

export interface MenuIconProps extends AnimatedIconProps {}

export const MenuIcon = forwardRef<AnimatedIconHandle, MenuIconProps>(
  (
    {
      size = 24,
      color = "currentColor",
      strokeWidth = 1.25,
      className = "",
      trigger = "hover",
      filled: filledProp = false,
      originalColor = false,
      onClick,
      cutoutColor: _cutoutColor,
      ...props
    },
    ref,
  ) => {
    // Light is the solid artwork in one soft tone, with no outline.
    const isLightTone = filledProp === "light";
    const filled = (isLightTone ? "dark" : filledProp) as typeof filledProp;
    const [scope, animate] = useAnimate();

    const start = useCallback(async () => {
      if (!scope.current) return;
      // Top line moves down & rotates 45deg
      animate(".menu-line-top", { y: 6, rotate: 45 }, { duration: 0.3, ease: "easeInOut" });
      // Middle line fades out
      animate(".menu-line-mid", { opacity: 0, x: -6 }, { duration: 0.2, ease: "easeOut" });
      // Bottom line moves up & rotates -45deg
      animate(".menu-line-bot", { y: -6, rotate: -45 }, { duration: 0.3, ease: "easeInOut" });
    }, [animate]);

    const stop = useCallback(async () => {
      if (!scope.current) return;
      try {
       animate(".menu-line-top", { y: 0, rotate: 0 }, { duration: 0.25, ease: "easeInOut" });
      animate(".menu-line-mid", { opacity: 1, x: 0 }, { duration: 0.25, ease: "easeIn" });
      animate(".menu-line-bot", { y: 0, rotate: 0 }, { duration: 0.25, ease: "easeInOut" });
      } catch {}
    }, [animate]);

    useImperativeHandle(ref, () => ({
      startAnimation: start,
      stopAnimation: stop,
    }));

    // trigger="loop": replay continuously until unmounted or trigger changes
    useEffect(() => {
      if (trigger !== "loop") return;
      start();
      const id = setInterval(() => start(), 1800);
      return () => {
        clearInterval(id);
        stop();
      };
    }, [trigger, start, stop]);

    return (
      <motion.svg
        ref={scope}
        xmlns="http://www.w3.org/2000/svg"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        className={`inline-block select-none ${className}`}
        onHoverStart={trigger === "hover" ? start : undefined}
        onHoverEnd={trigger === "hover" ? stop : undefined}
        onClick={(e: React.MouseEvent<SVGSVGElement>) => {
          if (trigger === "click") start();
          onClick?.(e);
        }}
        style={{ overflow: "visible" }}
        {...props}
      >
        <g opacity={isLightTone ? 0.28 : undefined}>
        <motion.line
          className="menu-line-top"
          x1="4"
          x2="20"
          y1="6"
          y2="6"
          style={{ transformBox: "view-box", originX: "12px", originY: "6px" }}
        />
        <motion.line
          className="menu-line-mid"
          x1="4"
          x2="20"
          y1="12"
          y2="12"
        />
        <motion.line
          className="menu-line-bot"
          x1="4"
          x2="20"
          y1="18"
          y2="18"
          style={{ transformBox: "view-box", originX: "12px", originY: "18px" }}
        />
        </g>
      </motion.svg>
    );
  },
);

MenuIcon.displayName = "MenuIcon";
export default MenuIcon;
