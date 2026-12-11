import { Sky } from "@/components/Sky";
import { NightPractice } from "./NightPractice";

export const metadata = { title: "Nachtübung · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky mode="nacht" />
      <NightPractice />
    </>
  );
}
