import { MorningSky } from "@/components/TimedSky";
import { Typed } from "./Typed";

export const metadata = { title: "Traum tippen · Traumfänger" };

export default function Page() {
  return (
    <>
      <MorningSky />
      <Typed />
    </>
  );
}
