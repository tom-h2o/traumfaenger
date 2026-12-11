import { Sky } from "@/components/Sky";
import { Admin } from "./Admin";

export const metadata = { title: "Admin-Bereich · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <Admin />
    </>
  );
}
