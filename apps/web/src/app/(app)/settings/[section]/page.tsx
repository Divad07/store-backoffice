import { notFound } from "next/navigation";
import { SECTIONS } from "./sections";
import { SettingsSection } from "./settings-section";

/** Settings screens that explain how something works in this store, with nothing to fill in. */
export default async function SettingsSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!Object.hasOwn(SECTIONS, section)) notFound();
  return <SettingsSection section={section} />;
}
