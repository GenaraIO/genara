"use client";

// Sits below this segment's layout.tsx, so a crashing project page keeps the sidebar instead of falling through to app/error.tsx.
export { default } from "@/app/error";
