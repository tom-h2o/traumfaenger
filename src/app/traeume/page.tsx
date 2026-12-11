import { Sky } from "@/components/Sky";
import { Overview } from "./Overview";

export const metadata = { title: "Übersicht · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <Overview />
    </>
  );
}
