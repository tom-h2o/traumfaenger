import { Splash } from "@/components/Splash";
import { TimedSky } from "@/components/TimedSky";
import { Home } from "./Home";

export default function Page() {
  return (
    <>
      <TimedSky />
      <Splash />
      <Home />
    </>
  );
}
