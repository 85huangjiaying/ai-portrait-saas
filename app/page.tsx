import Studio from "@/components/Studio";
import { loadSkills, toSummary } from "@/lib/skills";
import { loadHeadshotStyles, toHeadshotSummary } from "@/lib/headshot/pack";

export const dynamic = "force-dynamic";

export default function Page() {
  const styles = loadSkills()
    .filter((s) => s.enabled)
    .map(toSummary);

  const headshotStyles = loadHeadshotStyles().map(toHeadshotSummary);

  return <Studio styles={styles} headshotStyles={headshotStyles} />;
}
