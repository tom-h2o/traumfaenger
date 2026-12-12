import { Sky } from "@/components/Sky";
import { Logbook } from "./Logbook";

export const metadata = { title: "Logbuch · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <Logbook />
    </>
  );
}
