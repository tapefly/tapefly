"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export default function BrainCount() {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    fetch("/api/v1/brains", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (live) setN(Array.isArray(d.brains) ? d.brains.length : 0); })
      .catch(() => { if (live) setN(0); });
    return () => { live = false; };
  }, []);
  return (
    <p style={{ margin: "10px 0 0", fontSize: 13 }}>
      <Link href="/brains">{n === null ? "玩家流片的大脑" : `${n} 个玩家大脑已流片`} →</Link>
    </p>
  );
}
