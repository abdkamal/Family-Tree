"use client";

import { User } from "lucide-react";
import { cn } from "@/lib/cn";

interface Props {
  photoId?: string | null;
  name: string;
  gender: "MALE" | "FEMALE";
  size?: number;
  className?: string;
}

export function Avatar({ photoId, name, gender, size = 56, className }: Props) {
  const style = { width: size, height: size };
  if (photoId) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/v1/photos/${photoId}?thumb=1`}
        alt={name}
        loading="lazy"
        decoding="async"
        style={style}
        className={cn("rounded-full object-cover", className)}
      />
    );
  }
  return (
    <div
      style={style}
      className={cn(
        "flex items-center justify-center rounded-full",
        gender === "MALE"
          ? "bg-brand-100 text-brand-700"
          : "bg-rose-100 text-rose-700",
        className,
      )}
      aria-hidden
    >
      <User style={{ width: size * 0.5, height: size * 0.5 }} />
    </div>
  );
}
