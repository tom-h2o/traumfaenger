import { Sky } from "@/components/Sky";
import { Progress } from "./Progress";

export const metadata = { title: "Verlauf · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky />
      <Progress />
    </>
  );
}
