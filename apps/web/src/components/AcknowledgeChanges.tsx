"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Prefetch never mounts this component, so only a real page visit acknowledges changes. */
export function AcknowledgeChanges() {
  const router = useRouter();
  useEffect(() => {
    void fetch("/api/changes/seen", { method: "POST" }).then((response) => {
      if (response.ok) router.refresh();
    });
  }, [router]);
  return null;
}
