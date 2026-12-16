"use client";
import { homeEvidence } from "./home-evidence-content";

export default function HomeEvidence() {
  return <div dangerouslySetInnerHTML={{ __html: homeEvidence }} />;
}
