import { Sky } from "@/components/Sky";
import { SettingsPage } from "./SettingsPage";

export const metadata = { title: "Einstellungen · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <SettingsPage />
    </>
  );
}
