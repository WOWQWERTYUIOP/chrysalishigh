import { useState } from "react";

export function ChrysalisLogo({ className = "" }: { className?: string }) {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <svg
        viewBox="0 0 48 48"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Chrysalis High"
        className={`h-12 w-12 shrink-0 drop-shadow-sm ${className}`}
      >
        <rect width="48" height="48" rx="14" fill="url(#chv-grad)" />
        <path
          d="M24 12C18.5 12 14 16 14 21.5C14 25.5 16.5 28.8 20.2 30.2L17 36H22.2L24 31.5L25.8 36H31L27.8 30.2C31.5 28.8 34 25.5 34 21.5C34 16 29.5 12 24 12Z"
          fill="white"
          fillOpacity="0.95"
        />
        <circle cx="24" cy="20.5" r="3" fill="#2F5FE3" />
        <defs>
          <linearGradient
            id="chv-grad"
            x1="0"
            y1="0"
            x2="48"
            y2="48"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#2F5FE3" />
            <stop offset="1" stopColor="#7C5CFC" />
          </linearGradient>
        </defs>
      </svg>
    );
  }

  return (
    <img
      src="/favicon.ico"
      alt="Chrysalis High"
      onError={() => setFailed(true)}
      className={`h-12 w-auto object-contain drop-shadow-sm dark:brightness-110 ${className}`}
    />
  );
}
