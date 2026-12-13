"use client";

import { forwardRef, useImperativeHandle, useCallback, useEffect } from "react";
import type { AnimatedIconHandle, AnimatedIconProps } from "./types";
import { motion, useAnimate } from "motion/react";

export interface LogOutIconProps extends AnimatedIconProps {}

export const LogOutIcon = forwardRef<AnimatedIconHandle, LogOutIconProps>(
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
      // 1. Exiting Arrow pulls back slightly into the doorway then launches outward right
      const arrowAnim = animate(
        ".logout-arrow-group",
        {
          x: [0, -1.8, 3.2, -0.5, 0],
        },
        {
          duration: 0.82,
          ease: [0.22, 1, 0.36, 1],
          times: [0, 0.2, 0.54, 0.82, 1],
        },
      );

      // 2. Arrow Head kinetic stretch at peak exit velocity
      const headAnim = animate(
        ".logout-arrow-head",
        {
          scaleX: [1, 0.9, 1.16, 0.96, 1],
          scaleY: [1, 1.08, 0.92, 1.02, 1],
        },
        {
          duration: 0.82,
          ease: [0.22, 1, 0.36, 1],
          times: [0, 0.2, 0.54, 0.82, 1],
        },
      );

      // 3. Left Door Frame recoils opposite to the arrow's launch
      const doorAnim = animate(
        ".logout-door",
        {
          x: [0, 0.4, -1.15, 0.25, 0],
          scaleY: [1, 0.98, 1.04, 0.99, 1],
        },
        {
          duration: 0.82,
          ease: [0.22, 1, 0.36, 1],
          times: [0, 0.2, 0.54, 0.82, 1],
        },
      );

      await Promise.all([arrowAnim, headAnim, doorAnim]);
    }, [animate]);

    const stop = useCallback(() => {
      if (!scope.current) return;
      try {
       animate(
        ".logout-arrow-group, .logout-door",
        { x: 0, scaleY: 1 },
        { type: "spring", stiffness: 380, damping: 24 },
      );
      animate(
        ".logout-arrow-head",
        { scaleX: 1, scaleY: 1 },
        { type: "spring", stiffness: 380, damping: 24 },
      );
      } catch {}
    }, [animate]);

    useImperativeHandle(ref, () => ({
      startAnimation: start,
      stopAnimation: stop,
    }));

    useEffect(() => {
      if (trigger !== "loop") return;
      start();
      const id = setInterval(() => start(), 1950);
      return () => {
        clearInterval(id);
        stop();
      };
    }, [trigger, start, stop]);

    const handleClick = (e: React.MouseEvent<SVGSVGElement>) => {
      if (trigger === "click") {
        start();
      }
      onClick?.(e);
    };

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
        className={`inline-block select-none cursor-pointer ${className}`}
        onHoverStart={trigger === "hover" ? start : undefined}
        onHoverEnd={trigger === "hover" ? stop : undefined}
        onClick={handleClick}
        style={{ overflow: "visible" }}
        {...props}
      >
        <g opacity={isLightTone ? 0.28 : undefined}>
        {/* Left Exit Door Frame */}
        <motion.path
          className="logout-door"
          d="M 9 21 H 5 A 2 2 0 0 1 3 19 V 5 A 2 2 0 0 1 5 3 H 9"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          style={{
            transformBox: "view-box",
            originX: "6px", originY: "12px",
            willChange: "transform",
          }}
        />

        {/* Exiting Arrow Assembly */}
        <motion.g
          className="logout-arrow-group"
          style={{
            transformBox: "view-box",
            originX: "15px", originY: "12px",
            willChange: "transform",
          }}
        >
          <line
            x1="9"
            y1="12"
            x2="21"
            y2="12"
            stroke={color}
            strokeWidth={strokeWidth}
          />
          <motion.polyline
            className="logout-arrow-head"
            points="16 17 21 12 16 7"
            stroke={color}
            strokeWidth={strokeWidth}
            style={{
              transformBox: "view-box",
              originX: "21px", originY: "12px",
              willChange: "transform",
            }}
          />
        </motion.g>
        </g>
      </motion.svg>
    );
  },
);

LogOutIcon.displayName = "LogOutIcon";
export default LogOutIcon;