import { MorningSky } from "@/components/TimedSky";
import { Morning } from "./Morning";

export const metadata = { title: "Morgen · Traumfänger" };

export default function Page() {
  return (
    <>
      <MorningSky />
      <Morning />
    </>
  );
}
