"use client";

import { forwardRef, useImperativeHandle, useCallback, useEffect } from "react";
import type { AnimatedIconHandle, AnimatedIconProps } from "./types";
import { motion, useAnimate } from "motion/react";

export interface LogInIconProps extends AnimatedIconProps {}

export const LogInIcon = forwardRef<AnimatedIconHandle, LogInIconProps>(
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
      // 1. Arrow winds back left, surges into the door portal, and settles with elastic precision
      const arrowAnim = animate(
        ".login-arrow-group",
        {
          x: [0, -2.2, 2.8, -0.5, 0],
        },
        {
          duration: 0.82,
          ease: [0.22, 1, 0.36, 1],
          times: [0, 0.22, 0.56, 0.82, 1],
        },
      );

      // 2. Arrow Head flares & snaps on threshold entry
      const headAnim = animate(
        ".login-arrow-head",
        {
          scaleX: [1, 0.9, 1.15, 0.96, 1],
          scaleY: [1, 1.08, 0.92, 1.02, 1],
        },
        {
          duration: 0.82,
          ease: [0.22, 1, 0.36, 1],
          times: [0, 0.22, 0.56, 0.82, 1],
        },
      );

      // 3. Door Frame receives the arrow with a welcoming elastic flex
      const doorAnim = animate(
        ".login-door",
        {
          x: [0, -0.4, 1.25, -0.25, 0],
          scaleY: [1, 0.98, 1.04, 0.99, 1],
        },
        {
          duration: 0.82,
          delay: 0.05,
          ease: [0.22, 1, 0.36, 1],
          times: [0, 0.22, 0.56, 0.82, 1],
        },
      );

      await Promise.all([arrowAnim, headAnim, doorAnim]);
    }, [animate]);

    const stop = useCallback(() => {
      if (!scope.current) return;
      try {
       animate(
        ".login-arrow-group, .login-door",
        { x: 0, scaleY: 1 },
        { type: "spring", stiffness: 380, damping: 24 },
      );
      animate(
        ".login-arrow-head",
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
        {/* Right Portal Door Frame */}
        <motion.path
          className="login-door"
          d="M 15 3 H 19 A 2 2 0 0 1 21 5 V 19 A 2 2 0 0 1 19 21 H 15"
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          style={{
            transformBox: "view-box",
            originX: "18px", originY: "12px",
            willChange: "transform",
          }}
        />

        {/* Entering Arrow Assembly */}
        <motion.g
          className="login-arrow-group"
          style={{
            transformBox: "view-box",
            originX: "9px", originY: "12px",
            willChange: "transform",
          }}
        >
          <line
            x1="3"
            y1="12"
            x2="15"
            y2="12"
            stroke={color}
            strokeWidth={strokeWidth}
          />
          <motion.polyline
            className="login-arrow-head"
            points="10 17 15 12 10 7"
            stroke={color}
            strokeWidth={strokeWidth}
            style={{
              transformBox: "view-box",
              originX: "15px", originY: "12px",
              willChange: "transform",
            }}
          />
        </motion.g>
        </g>
      </motion.svg>
    );
  },
);

LogInIcon.displayName = "LogInIcon";
export default LogInIcon;