import { Sky } from "@/components/Sky";
import { Evening } from "./Evening";

export const metadata = { title: "Abend · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky mode="abend" />
      <Evening />
    </>
  );
}
