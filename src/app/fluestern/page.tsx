import { Sky } from "@/components/Sky";
import { Whisper } from "./Whisper";

export const metadata = { title: "Flüstern · Traumfänger" };

export default function Page() {
  return (
    <>
      <Sky mode="nacht" />
      <Whisper />
    </>
  );
}
