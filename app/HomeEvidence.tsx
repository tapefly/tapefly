"use client";
import { homeEvidence } from "./home-evidence-content";
import BrainCount from "./BrainCount";

export default function HomeEvidence() {
  return <>
    <div dangerouslySetInnerHTML={{ __html: homeEvidence }} />
    <BrainCount />
  </>;
}
