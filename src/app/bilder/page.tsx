import { Sky } from "@/components/Sky";
import { Gallery } from "./Gallery";

export const metadata = { title: "Traumbilder · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <Gallery />
    </>
  );
}
